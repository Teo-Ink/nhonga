# Runbook — Tarefas agendadas (ARC-02)

O trabalho periódico da aplicação corre numa **tarefa própria**, lançada por
um horário, e não em temporizadores dentro de cada tarefa da API. Assim cada
tarefa corre uma vez, haja uma ou oito tarefas da API a servir, e um deploy
não mexe nos relógios.

| Tarefa           | O que faz                                                                            | Horário         |
| ---------------- | ------------------------------------------------------------------------------------ | --------------- |
| `checkout-sweep` | Pergunta ao gateway pelos pagamentos pendentes há mais de 1 minuto e fecha-os        | 5 em 5 min      |
| `listing-expiry` | Arquiva anúncios parados há `LISTING_TTL_DAYS` dias (0 = desligado)                  | de hora a hora  |
| `pro-reminders`  | Avisa as lojas 3 dias antes de o plano terminar e quando terminou                    | de hora a hora  |
| `alerts`         | Verifica as pesquisas guardadas e envia os alertas (`ALERTS_SWEEP_MINUTES` > 0 liga) | de hora a hora  |
| `retention`      | Apaga o que a política de privacidade já não guarda (`RETAIN_*_DAYS`; 0 = guardar)   | uma vez por dia |

Como funciona:

- Três regras do EventBridge (`nhonga-<amb>-jobs-payments`,
  `nhonga-<amb>-jobs-hourly` e `nhonga-<amb>-jobs-daily`) lançam uma tarefa Fargate com a imagem da API e
  o comando `node dist/jobs.js <tarefas>`. Mesma configuração e segredos da
  API, sem servidor HTTP; sai quando acaba (código 0, ou 1 se alguma tarefa
  falhou).
- A task definition é indicada pela família, sem revisão: cada execução usa a
  revisão que o último deploy registou.
- Cada tarefa reserva o seu trabalho na base de dados (um `UPDATE` que só uma
  execução ganha), por isso duas execuções ao mesmo tempo não cobram, avisam
  nem enviam duas vezes.
- O pagamento normal não depende disto: o gateway avisa por webhook e a
  página de pagamento pergunta pelo estado. O `checkout-sweep` é a rede de
  segurança para quando o aviso não chega e a pessoa fechou a página; nesse
  caso o crédito aparece em até 6 minutos.

## Ver se está a correr

Nos logs da API (`/ecs/nhonga-<amb>-api`), cada execução deixa uma linha por
tarefa e uma no fim:

```
job_done job=checkout-sweep ms=412 checked=3
jobs_done ran=1 failed=0
```

```bash
aws logs filter-log-events --log-group-name /ecs/nhonga-$ENV-api \
  --filter-pattern '"jobs_done"' --start-time $(( ($(date +%s) - 3600) * 1000 )) \
  --query 'events[].message' --output text
```

## Alarmes

| Alarme                          | Significa                               | O que fazer                       |
| ------------------------------- | --------------------------------------- | --------------------------------- |
| `nhonga-<amb>-jobs-not-running` | nenhuma execução terminou em 30 minutos | "Não está a correr", abaixo       |
| `nhonga-<amb>-job-failed`       | uma tarefa falhou 3 vezes em 15 minutos | ler a linha `job_failed` nos logs |

### Não está a correr

1. As regras estão activas?
   `aws events list-rules --name-prefix nhonga-$ENV-jobs --query 'Rules[].[Name,State]'`
2. As execuções arrancam?
   `aws ecs list-tasks --cluster nhonga-$ENV --family nhonga-$ENV-api --desired-status STOPPED`
   e, para uma delas, `aws ecs describe-tasks … --query 'tasks[0].[stoppedReason,containers[0].exitCode]'`.
   - `Cannot find module …/dist/jobs.js`: a imagem é anterior a esta
     mudança; fazer deploy.
   - erro de segredos ou de rede: o mesmo que impediria a API de arrancar
     (`segredos.md`).
3. Enquanto se corrige, correr à mão (o mesmo comando do horário):

   ```bash
   aws ecs run-task --cluster nhonga-$ENV --launch-type FARGATE \
     --task-definition nhonga-$ENV-api \
     --network-configuration "$(aws ecs describe-services --cluster nhonga-$ENV --services api \
        --query '{awsvpcConfiguration: services[0].networkConfiguration.awsvpcConfiguration}' --output json)" \
     --overrides '{"containerOverrides":[{"name":"api","command":["node","dist/jobs.js"]}]}'
   ```

   Ou, como último recurso, voltar a ligar os temporizadores da API: retirar
   `JOBS_IN_API=false` das variáveis do serviço e fazer deploy.

## Temporizadores dentro da API

Continuam no código, atrás de `JOBS_IN_API`, como último recurso:

- `JOBS_IN_API=false` (staging e produção, definido no Terraform nas
  `environment_vars` do módulo `api`): só a tarefa agendada corre as tarefas.
- sem a variável (ou `true`): a API corre-as nos seus temporizadores, como
  antes de ARC-02. As duas formas podem correr ao mesmo tempo sem duplicar
  trabalho.

No staging o horário foi visto a funcionar a 7 de Dezembro de 2026 antes de
os temporizadores serem desligados (`registo-ensaios.md`).

## Prazos de conservação (PRIV-01)

A tarefa `retention` apaga, uma vez por dia e em lotes de 5000 linhas:

| Variável               | O que apaga                                                       | Staging e produção |
| ---------------------- | ----------------------------------------------------------------- | ------------------ |
| `RETAIN_OTP_DAYS`      | códigos de acesso (número, código cifrado, IP) com mais de N dias | 30                 |
| `RETAIN_SESSION_DAYS`  | sessões cuja validade terminou há mais de N dias                  | 30                 |
| `RETAIN_MESSAGES_DAYS` | conversas sem mensagens há mais de N dias, com as suas mensagens  | por definir        |

- 0, ou a variável por definir, significa guardar sempre.
- Os valores vivem no Terraform (`environment_vars` do módulo `api`) e têm de
  ser iguais ou inferiores aos que a política de privacidade publica
  (secção 6). O prazo das mensagens fica por definir até a política o fixar
  com o advogado.
- Nunca toca em contas, anúncios, pagamentos, reclamações nem no registo da
  equipa: esses prazos vêm da lei ou da vida da própria conta.
- Os códigos de acesso nunca são apagados com menos de 2 dias, porque os
  limites de envio olham para as últimas 24 horas.

## Terraform e a imagem das tarefas agendadas

As tarefas agendadas usam sempre a **última revisão** da task definition da
API. Quando o Terraform muda essa task definition (uma variável ou um segredo
novo), a revisão que regista passa a ser a última.

Com `image_from_running_service = true` no módulo `api` (staging; em produção
depois do primeiro deploy, variável `api_image_from_running_service`), o
Terraform regista essa revisão com **a imagem que o serviço está a correr**.
As tarefas agendadas continuam a arrancar, já com as variáveis novas; a API
só as recebe no deploy seguinte, como sempre.

Sem essa opção, a revisão do Terraform aponta para a etiqueta `:latest`, que
nunca é publicada: as execuções falham com `CannotPullContainerError` até ao
deploy seguinte. Foi o que aconteceu a 7 de Dezembro de 2026 no staging
(`registo-ensaios.md`) e é o estado da produção até ao seu primeiro deploy.

Efeito lateral, sem importância: cada `terraform apply` feito depois de um
deploy regista uma revisão nova (a imagem mudou desde o apply anterior), e o
plano mostra a task definition como "must be replaced".

## Acrescentar uma tarefa

1. Escrever o trabalho num serviço, de forma que duas execuções ao mesmo
   tempo não o façam duas vezes (reservar com `UPDATE … RETURNING`).
2. Acrescentar o nome a `JOB_NAMES` e o caso a `runOne` em
   `apps/api/src/jobs/runner.ts`, com teste.
3. Pôr o nome num dos horários em `infra/terraform/envs/*/main.tf`
   (`module "scheduled_jobs"`), ou criar um horário novo.
