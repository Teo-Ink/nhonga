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
| SMS real testado em staging                                  | o mesmo runbook, secção 2                                       |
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
aws secretsmanager put-secret-value --secret-id nhonga-production/PAWAPAY_API_TOKEN --secret-string "<token de produção do PawaPay>"
aws secretsmanager put-secret-value --secret-id nhonga-production/SMS_GATEWAY_URL   --secret-string "<URL do gateway>"
aws secretsmanager put-secret-value --secret-id nhonga-production/SMS_GATEWAY_TOKEN --secret-string "<token do gateway>"
```

Opcionais, quando houver valores (`docs/runbooks/segredos.md`):
`ANTHROPIC_API_KEY`, `SENTRY_DSN`, Google, Facebook, WhatsApp.

O token do PawaPay é o de **produção**, não o da sandbox. O token de staging
não serve aqui.

## 4. Publicar as imagens

GitHub → Actions → **Deploy API** → Run workflow → `environment: production`.
O revisor aprova. O workflow constrói as imagens do commit do `main` e
actualiza os dois serviços. As migrações correm no arranque da API
(`scripts/migrate.mjs`), antes de ela aceitar pedidos.

## 5. Confirmar

```bash
curl -s https://api.nhonga.co.mz/v1/health/ready
curl -s https://api.nhonga.co.mz/v1/checkout/methods     # "mode":"live"
curl -sI https://nhonga.co.mz | head -1                    # 200
curl -sI http://nhonga.co.mz | head -1                     # 301 para https
```

Depois, à mão, num telefone:

1. Entrar com um número real (chega o código por SMS).
2. Publicar um anúncio com fotografia.
3. Carregar a carteira com o valor mínimo e confirmar o saldo.
4. Pedir o reembolso desse carregamento (`docs/runbooks/reembolsos.md`).

No painel do PawaPay de produção, o callback de Deposits e de Refunds é
`https://api.nhonga.co.mz/v1/checkout/webhooks/pawapay`, com callbacks
assinados ligados.

## 6. Logo a seguir

- Confirmar a subscrição do e-mail de alarmes (`alarm_email`): chega um e-mail
  da AWS a pedir confirmação.
- Apagar as chaves de acesso da conta raiz (`infra/terraform/bootstrap/README.md`).
- Depois do primeiro deploy, mudar o valor por omissão de
  `api_image_from_running_service` para `true` em
  `infra/terraform/envs/production/main.tf` (um PR): sem isso, uma mudança de
  Terraform na API deixa as tarefas agendadas sem arrancar até ao deploy
  seguinte (`tarefas-agendadas.md`).
- Produção fica aberta aos motores de busca assim que responde (`robots.ts`).
  Os Termos e a Política revistos pelo advogado têm de estar publicados antes.

## Voltar atrás

| Problema                     | O que fazer                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------ |
| O `apply` falha a meio       | Corrigir a causa e correr outra vez; o Terraform continua de onde ficou              |
| Uma versão nova parte o site | Deploy API com o commit anterior (as imagens ficam no registo)                       |
| Pagamentos com problema      | No PawaPay, suspender; os carregamentos falham com mensagem clara e nada é creditado |
| Tirar o site do ar           | `aws ecs update-service --cluster nhonga-production --service web --desired-count 0` |

Não se apaga a base de dados de produção para "recomeçar". Tem protecção contra
eliminação e cópias diárias; um restauro segue `backups-restauro.md`.

## Custo

A partir deste `apply` a conta passa a pagar produção todos os meses, com ou
sem visitas: base de dados Multi-AZ, quatro tarefas Fargate, um NAT por zona,
balanceador e WAF. A estimativa por componente está em
`docs/phase-2-architecture/06-infrastructure.md`, secção 7 (essa tabela inclui
componentes que ainda não existem, como Redis e OpenSearch).
