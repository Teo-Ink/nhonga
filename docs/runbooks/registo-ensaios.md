# Registo de ensaios

Cada ensaio de recuperação fica aqui, com data, quem o fez, o que foi medido
e o que ficou por corrigir. Os procedimentos estão em `backups-restauro.md`,
`estado-terraform.md` e `incidentes.md`.

## 2026-12-06 — Restauro da base de dados do staging (DR-01)

Feito com os passos de `infra/scripts/restore-drill.sh`, a partir do posto de
trabalho do responsável (AWS CLI). A base de origem não foi alterada.

| Medida                                          | Valor                               |
| ----------------------------------------------- | ----------------------------------- |
| Pedido de restauro                              | 19:19:35 UTC                        |
| Último instante restaurável nesse momento       | 19:13:27 UTC (6 min antes)          |
| Instância `nhonga-staging-restore-20261206`     | `available` às 20:00:07 UTC         |
| **Tempo até a instância estar disponível**      | **40 min 32 s**                     |
| Leitura dos dados por uma tarefa da API, na VPC | 65 s, código de saída 0             |
| Dados lidos                                     | 71 anúncios, 7 contas, 5 pagamentos |
| Instância temporária                            | apagada no fim, sem snapshot final  |

Conclusões:

- O restauro para um instante funciona e os dados restaurados lêem-se com as
  credenciais da aplicação.
- **RPO observado: 6 minutos** (objectivo proposto: 15 min). Cumpre.
- **RTO**: 41 minutos só para a base, com 100 GB alocados e quase vazia. Com
  a troca do `DATABASE_URL` e o reinício da API, contar com cerca de 1 hora.
  O objectivo proposto de 4 h cumpre-se com margem; o tempo deve ser medido
  de novo quando a base tiver dados reais.
- O staging tem pouca actividade (o registo mais recente era de 00:56 UTC),
  por isso a idade dos dados não mede o RPO; usou-se o instante restaurável.

Por corrigir:

- O `aws rds wait` desiste aos 30 minutos; o script repete a espera.
- Ensaiar também a troca do `DATABASE_URL` para a instância restaurada (o
  passo 4 do restauro em produção) num próximo ensaio.

## 2026-12-06 — Rollback no staging (OPS-02)

Feito com `aws ecs` a partir do posto de trabalho do responsável. O serviço
`api` do staging corre uma tarefa.

**1. Imagem que não arranca.** Registou-se uma revisão da task definition
cujo contentor sai logo com erro e fez-se deploy dela.

| Momento                                        | Hora (local) |
| ---------------------------------------------- | ------------ |
| Deploy da revisão má (45)                      | 23:11:05     |
| Terceira tarefa falhada; o ECS inicia rollback | 23:17:22     |
| Serviço estável de novo na revisão 44          | 23:18:42     |

- **Rollback automático em 7 min 37 s**, sem intervenção.
- `/v1/health/ready` respondeu 200 em todas as 11 verificações (uma a cada
  ~40 s): a tarefa antiga continuou a servir enquanto a nova falhava.
- A revisão má foi desregistada logo após o deploy, para o pipeline não a
  usar como base do deploy seguinte.

**2. Voltar à imagem anterior à mão.**
`aws ecs update-service --task-definition nhonga-staging-api:43`.

| Momento                         | Hora (local) |
| ------------------------------- | ------------ |
| Pedido                          | 23:19:07     |
| Revisão 43 a servir, health 200 | 23:22:32     |
| Regresso à revisão 44 pedido    | 23:22:35     |

- **Redeploy manual da imagem anterior em 3 min 25 s.**

Conclusões:

- O circuit breaker funciona como configurado (3 tarefas falhadas com uma
  tarefa desejada). Um deploy mau não derruba o serviço.
- O rollback só repõe o **código**. Se o deploy mau tiver corrido uma
  migração, o esquema fica como a migração o deixou: é por isso que as
  migrações seguem a regra expandir → contrair (`migracoes.md`).

Por corrigir:

- O ensaio usou uma imagem que falha ao arrancar. Falta ensaiar uma imagem
  que arranca mas responde mal (o health check do ALB é que a trava).

## 2026-12-07 — Tarefas agendadas no staging (ARC-02)

Depois do `terraform apply` e do deploy, lidas dos logs e do ECS:

| Hora (local) | Regra      | Revisão | Resultado                                               |
| ------------ | ---------- | ------- | ------------------------------------------------------- |
| 07:00        | `payments` | 48      | código 1: imagem anterior à mudança, sem `dist/jobs.js` |
| 07:00        | `hourly`   | 48      | código 1, pelo mesmo motivo                             |
| 07:05        | `payments` | 49      | `job_done job=checkout-sweep`, código 0                 |
| 07:10        | `payments` | 49      | idem                                                    |
| 07:15        | `payments` | 49      | idem                                                    |

- Do lançamento da tarefa à linha `jobs_done` passam cerca de 38 segundos.
- As duas primeiras execuções falharam porque o horário foi criado minutos
  antes de a imagem nova estar no ar; é o comportamento esperado na primeira
  vez e não se repete.
- Alarmes `jobs-not-running` e `job-failed`: OK.

Mais tarde no mesmo dia (PR #105, temporizadores da API desligados):

| Hora (local) | Regra      | Revisão | Resultado                                                               |
| ------------ | ---------- | ------- | ----------------------------------------------------------------------- |
| 08:00        | `hourly`   | 49      | `pro-reminders` feito, `listing-expiry` e `alerts` desligados; código 0 |
| 08:08        | `daily`    | 50      | `CannotPullContainerError`: revisão do Terraform com a imagem `:latest` |
| 08:10        | `payments` | 50      | idem                                                                    |
| 08:15        | `payments` | 51      | código 0: revisão do deploy, com `JOBS_IN_API=false`                    |
| 08:20        | à mão      | 51      | `job_done job=retention otp=0 sessions=0 conversations=0`, código 0     |

- Em doze execuções de `payments` entre as 07:05 e as 08:05, todas com
  código 0.
- As duas falhas das 08:08 e 08:10 tiveram a mesma causa: o Terraform
  registou uma revisão com uma imagem que não existe, e durante sete minutos
  essa foi a última revisão. Corrigido a seguir: o Terraform passa a registar
  a imagem que está a correr (`tarefas-agendadas.md`).
- A primeira execução agendada de `retention` é a 8 de Dezembro, às 08:08.

Depois da correcção (PR #106, aplicado às 09:09):

| Hora (local) | Regra      | Revisão | Resultado                                           |
| ------------ | ---------- | ------- | --------------------------------------------------- |
| 09:10        | `payments` | 52      | código 0: revisão do Terraform, com a imagem em uso |
| 09:15        | `payments` | 53      | código 0: revisão do deploy seguinte                |
| 09:20, 09:25 | `payments` | 54      | código 0                                            |

- A revisão 52 foi registada pelo Terraform e correu: o caso que falhava às
  08:08 já não falha. Alarmes `jobs-not-running` e `job-failed`: OK.

## Testes no CI (CI-02), 7 de Dezembro de 2026

Primeiras execuções dos testes de base de dados, de ponta a ponta, da app
móvel e da análise da imagem no CI (PR #107). O que cada verificação nova
apanhou no primeiro dia:

| Verificação              | O que apanhou                                                            | Correcção |
| ------------------------ | ------------------------------------------------------------------------ | --------- |
| App móvel: lint          | Não havia ESLint instalado; `expo lint` nunca tinha corrido              | PR #108   |
| App móvel: auditoria     | Um aviso crítico e um baixo nas dependências                             | PR #108   |
| Ponta a ponta no Firefox | A sonda de `eval` do zod violava a CSP em páginas com formulários        | PR #108   |
| App móvel: Expo doctor   | Oito pacotes atrás das versões que o SDK 58 espera                       | PR #109   |
| Testes de base de dados  | Um teste de paginação falhou uma vez no `main` (corrida entre ficheiros) | PR #112   |
| Análise da imagem da API | 6 avisos altos no Debian da imagem base e 20 no `tar` dentro do npm      | este PR   |

- Resultado no PR #107: 343 testes de API, 97 de ponta a ponta no Chromium a
  360 e 1280 px, 48 no Firefox, cobertura de 59% das linhas.
- Enquanto um destes falha no `main`, o deploy não corre: foi o que aconteceu
  aos commits `0170271` (teste de paginação) e `bb31dda` (análise da imagem).
  Nenhum dos dois mudava código da aplicação; o staging ficou na versão
  anterior, a funcionar.
- O Firefox e a comparação de versões do Expo informam e não bloqueiam. A
  análise da imagem web também só informa até ser vista limpa uma vez.

## 7 de Dezembro de 2026, tarde: cache, limite de pedidos e testes visuais

**Testes visuais (QA-04).** As doze imagens guardadas são as que o runner do
CI desenhou (execução 47797447188). A primeira comparação a sério foi a do
PR #122, noutro runner, a partir de uma base de dados acabada de criar: 12 de
12 iguais. O passo informa e ainda não bloqueia.

**Cache e limite de pedidos (ARC-01).** O código suporta as duas formas
(`docs/audit/DECISOES.md`); o staging corre sem Redis, e o servidor Redis não
foi criado (PR #130 em espera, por decisão de custo do dono).

| Verificação                                             | Resultado                                                                                              |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Testes contra um Redis verdadeiro, no CI (Valkey 8)     | 9 + 1 passaram (PR #126)                                                                               |
| Duas instâncias da API com um Redis, à mão              | Um só limite para as duas; com o Redis parado respondem em menos de 30 ms e voltam a ligar-se sozinhas |
| Duas tarefas sem Redis, aviso pelo Postgres             | A segunda vê o anúncio novo em menos de 2 s (teste)                                                    |
| Staging depois do último deploy (revisão 69, `3d09803`) | `redis_off` no arranque; 0 avisos de cache ou de limite; 0 linhas de erro em 40 min                    |
| Tarefas agendadas no staging                            | `jobs_done … failed=0` de 5 em 5 minutos; alarmes todos OK                                             |
| Site no staging                                         | Página inicial 186 KB (206 KB de manhã); ícones servidos de `/icons.svg` com cache permanente          |

**O que correu mal: um PR fechado foi integrado.** O PR #124 (a versão só com
Postgres) estava na fila de um script de entrega quando o dono escolheu
Redis. Foi fechado às 12:37; quatro minutos depois o comando de merge do
script integrou-o na mesma, porque o GitHub aceita o merge de um PR fechado.
Não causou dano (o código funcionava) e foi revertido no PR #125. Daqui em
diante, um script de entrega confirma que o PR está aberto imediatamente
antes do merge (`gh pr view <n> --json state`), e parar uma entrega faz-se
parando o script, não fechando o PR.
