# Runbook: primeiro `apply` de produção (OPS-15)

Do zero até `https://nhonga.co.mz` a responder. Faz-se uma vez. Cada passo diz
quem o faz e como confirmar. Conta AWS `526156223765`, região `af-south-1`.

O `apply` de produção nunca corre sozinho: só por `workflow_dispatch` no
workflow **Terraform**, com aprovação no ambiente `production` do GitHub.

## 0. Antes de começar

Tudo isto tem de estar verdadeiro. Se alguma linha falhar, pare aí.

| Condição                                                     | Como confirmar                                                  |
| ------------------------------------------------------------ | --------------------------------------------------------------- |
| Staging aplicado e saudável                                  | `https://api-staging.nhonga.co.mz/v1/health/ready` devolve 200  |
| Pagamento real testado em staging (sandbox e um valor baixo) | `docs/runbooks/pagamentos-sms-reais.md`, secções 1.2 e 1.3      |
| Código de acesso por WhatsApp testado em staging             | `docs/runbooks/codigo-de-acesso.md`                             |
| Ensaio de restauro da base de dados feito                    | `docs/runbooks/backups-restauro.md`                             |
| Zona `nhonga.co.mz` no Route 53 e certificado emitido        | `aws acm list-certificates --region af-south-1` mostra `ISSUED` |
| Ambiente `production` no GitHub com revisor obrigatório      | Settings → Environments → production → Required reviewers       |
| Variável `AWS_DEPLOY_ROLE_ARN` no ambiente `production`      | Settings → Environments → production → Environment variables    |
| Proposta `docs/audit/ci/deploy.yml.proposta` copiada         | `.github/workflows/deploy.yml` aceita `environment: production` |

O certificado é o mesmo de staging (`nhonga.co.mz` e `*.nhonga.co.mz`); o ARN
já é o valor por omissão de `certificate_arn` em `envs/production`.

## 1. Ver o plano

Num PR que toque em `infra/terraform/**`, o job **Plan (production)** mostra o
que vai ser criado. Leia-o até ao fim. Na primeira vez são só criações: rede,
base de dados Multi-AZ, cluster, dois serviços, balanceador, WAF, segredos,
alarmes, CloudTrail, GuardDuty, registos DNS.

Não pode haver `destroy` nem `replace`. Se houver, pare e pergunte.

Os repositórios de imagens (`nhonga-api`, `nhonga-web`) pertencem à camada de
staging e são partilhados; produção só os lê.

## 2. Aplicar

GitHub → Actions → **Terraform** → Run workflow → `environment: production`.
O revisor aprova. Demora 20 a 30 minutos (a base de dados é o passo lento).

No fim, os serviços `api` e `web` existem mas ainda não arrancam: faltam os
segredos do dono e as imagens. É esperado.

## 3. Pôr os segredos do dono

Num terminal, nunca num ficheiro do repositório nem num chat:

```bash
aws secretsmanager put-secret-value --secret-id nhonga-production/PAYSUITE_API_TOKEN      --secret-string "<token de produção da PaySuite>"
aws secretsmanager put-secret-value --secret-id nhonga-production/PAYSUITE_WEBHOOK_SECRET --secret-string "<segredo do webhook da PaySuite>"
```

Opcionais, quando houver valores (`docs/runbooks/segredos.md`):
`ANTHROPIC_API_KEY`, `SENTRY_DSN`, Google, Facebook, WhatsApp, SMS. O token do
PawaPay fica opcional: a PaySuite é o meio de pagamento (PAY-12).

Sem contrato de SMS (decisão de 20 de Dezembro de 2026, AUTH-13), os segredos
`SMS_GATEWAY_URL` e `SMS_GATEWAY_TOKEN` ficam com o valor provisório e a API
arranca na mesma: o código vai por WhatsApp. Sem WhatsApp também, a entrada pelo
telemóvel diz que ainda não está disponível e manda entrar com Google ou
Facebook.

Os valores da PaySuite são os da conta de **produção** (`docs/runbooks/paysuite.md`).

## 4. Publicar as imagens

GitHub → Actions → **Deploy API** → Run workflow → `environment: production`.
O revisor aprova. O workflow constrói as imagens do commit do `main` e
actualiza os dois serviços. As migrações correm no arranque da API
(`scripts/migrate.mjs`), antes de ela aceitar pedidos.

## 5. Confirmar

Primeiro o teste de fumo (menos de um minuto, só leitura, não conta
impressões): `node scripts/smoke.mjs` (ou `node scripts/smoke.mjs staging`).
`FAIL` pára o lançamento; `warn` é para ver (por exemplo, Termos ainda com
espaços por preencher, ou o site ainda fechado aos motores de busca). Os
mesmos pontos, à mão:

```bash
curl -s https://api.nhonga.co.mz/v1/health/ready
curl -s https://api.nhonga.co.mz/v1/checkout/methods     # "mode":"live"
curl -sI https://nhonga.co.mz | head -1                    # 200
curl -sI http://nhonga.co.mz | head -1                     # 301 para https
```

Depois, à mão, num telefone:

1. Entrar com um número real (chega o código por WhatsApp).
2. Publicar um anúncio com fotografia.
3. Carregar a carteira com o valor mínimo e confirmar o saldo.
4. Pedir o reembolso desse carregamento (`docs/runbooks/reembolsos.md`).

No painel da PaySuite de produção, o webhook é
`https://api.nhonga.co.mz/v1/checkout/webhooks/paysuite`.

## 6. Logo a seguir

- Confirmar a subscrição do e-mail de alarmes (`alarm_email`): chega um e-mail
  da AWS a pedir confirmação.
- Apagar as chaves de acesso da conta raiz (`infra/terraform/bootstrap/README.md`).
- Depois do primeiro deploy, mudar o valor por omissão de
  `api_image_from_running_service` para `true` em
  `infra/terraform/envs/production/main.tf` (um PR): sem isso, uma mudança de
  Terraform na API deixa as tarefas agendadas sem arrancar até ao deploy
  seguinte (`tarefas-agendadas.md`).
- Produção começa fechada aos motores de busca (`site_indexable = false`). Só
  se abre no lançamento público, com os Termos e a Política revistos já
  publicados (secção "Lançamento público").

## Lançamento público

Produção começa escondida e no tamanho mais barato (decisão do dono, 9 de
Dezembro de 2026): o site responde em `nhonga.co.mz`, mas não aparece nos
motores de busca enquanto os Termos estão com o advogado. Três variáveis em
`infra/terraform/envs/production/main.tf`, todas `false` no arranque:

| Variável            | `false` (agora)                                       | `true` (lançamento)                            |
| ------------------- | ----------------------------------------------------- | ---------------------------------------------- |
| `site_indexable`    | `robots.txt` bloqueia tudo e as páginas têm `noindex` | Google e outros podem indexar                  |
| `multi_az_database` | Base de dados numa zona (cópias diárias mantêm-se)    | Cópia de reserva noutra zona, troca automática |
| `nat_per_az`        | Um NAT para as duas zonas                             | Um NAT por zona                                |

Antes do lançamento público: Termos e Política revistos e publicados, depois
um PR que põe as três a `true`, e Terraform → `production` com aprovação. A
passagem da base de dados para duas zonas faz-se sem parar o serviço, mas
demora (20 a 40 minutos); faça-a fora de horas.

Por cima disto, `lean_start` (por omissão `true`, decisão do dono a 9 de
Dezembro de 2026) põe produção no tamanho mais pequeno enquanto não há tráfego:
uma tarefa da API e uma do site (o autoscaling junta mais com carga), base de
dados `db.t4g.small` e nenhum NAT. Sem NAT, as tarefas correm nas sub-redes
públicas com endereço público; o grupo de segurança continua a só deixar entrar
tráfego vindo do balanceador, e a base de dados fica privada. A mudança de
tamanho da base de dados aplica-se na janela de manutenção seguinte.

| Configuração                                   | Custo aproximado por mês |
| ---------------------------------------------- | ------------------------ |
| `lean_start = true`, restantes `false` (agora) | US$ 130–180              |
| `lean_start = false`, restantes `false`        | US$ 250–300              |
| `lean_start = false`, restantes `true`         | US$ 400–500              |

No lançamento basta `site_indexable = true`. Passar `lean_start` a `false` e a
base de dados para duas zonas decide-se com o tráfego real; com `lean_start`,
`nat_per_az` não tem efeito.

## Produção em pausa

Lançamento público: 30 de Janeiro de 2027 (decisão do dono a 21 de Dezembro de
2026). Produção liga a 23 de Janeiro, uma semana antes, para testar com dinheiro
real.

Produção foi criada a 9 de Dezembro de 2026, antes de haver credenciais reais de
SMS e PaySuite. Para não pagar servidores parados, a
variável `paused` (por omissão `true`) deixa produção a correr nada: zero
tarefas da API e do site, nenhuma tarefa agendada, e um agendamento AWS
(`nhonga-production-db-sleep`) que pára a base de dados todas as noites às 3h
(hora de Maputo), porque a AWS volta a ligar uma base de dados parada ao fim de
sete dias. Fica a custar cerca de US$ 45–50 por mês (balanceador, WAF, segredos,
registos e o disco da base de dados).

Para publicar:

1. Pôr as credenciais nos segredos (PaySuite, secção 3; WhatsApp quando houver).
2. PR com `paused = false`, juntar, e Terraform → `production` com aprovação.
   Isto apaga o agendamento que pára a base de dados e põe as tarefas a 1.
3. Ligar a base de dados:
   `aws rds start-db-instance --db-instance-identifier nhonga-production --region af-south-1`
   (5 a 10 minutos).
4. Deploy → `production` com aprovação, e seguir "Primeiro deploy" acima.

Enquanto está em pausa, `https://nhonga.co.mz` responde 503 (o balanceador não
tem para onde enviar) e o alarme de "sem servidores saudáveis" pode disparar uma
vez; é esperado.

## Voltar atrás

| Problema                     | O que fazer                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| O `apply` falha a meio       | Corrigir a causa e correr outra vez; o Terraform continua de onde ficou               |
| Uma versão nova parte o site | Deploy API com o commit anterior (as imagens ficam no registo)                        |
| Pagamentos com problema      | Na PaySuite, suspender; os carregamentos falham com mensagem clara e nada é creditado |
| Tirar o site do ar           | `aws ecs update-service --cluster nhonga-production --service web --desired-count 0`  |

Não se apaga a base de dados de produção para "recomeçar". Tem protecção contra
eliminação e cópias diárias; um restauro segue `backups-restauro.md`.

## Custo

A partir deste `apply` a conta passa a pagar produção todos os meses, com ou
sem visitas: base de dados Multi-AZ, quatro tarefas Fargate, um NAT por zona,
balanceador e WAF. A estimativa por componente está em
`docs/phase-2-architecture/06-infrastructure.md`, secção 7 (essa tabela inclui
componentes que ainda não existem, como Redis e OpenSearch).
