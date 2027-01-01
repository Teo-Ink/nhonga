# Google Cloud (GCP-01)

O Nhonga está a mudar da AWS para o Google Cloud, região de Joanesburgo
(`africa-south1`). Enquanto a mudança não termina, os dois existem lado a lado:
`infra/terraform` é a AWS, `infra/gcp` é o Google Cloud.

## O que existe

| Peça                | No Google Cloud                                | Ficheiro              |
| ------------------- | ---------------------------------------------- | --------------------- |
| API e site          | Cloud Run (`nhonga-<ambiente>-api`, `-web`)    | `stack/run.tf`        |
| Base de dados       | Cloud SQL, PostgreSQL 16, sem endereço público | `stack/database.tf`   |
| Fotografias         | Cloud Storage, privado                         | `stack/storage.tf`    |
| Imagens             | Artifact Registry                              | `stack/storage.tf`    |
| Segredos            | Secret Manager                                 | `stack/secrets.tf`    |
| Tarefas agendadas   | Cloud Run Jobs com Cloud Scheduler             | `stack/run.tf`        |
| Entrada e firewall  | Balanceador, certificado gerido, Cloud Armor   | `stack/lb.tf`         |
| Alarmes e orçamento | Cloud Monitoring, orçamento mensal             | `stack/monitoring.tf` |
| Acesso do GitHub    | Workload Identity Federation, sem chaves       | `bootstrap/main.tf`   |
| Pipeline            | `.github/workflows/gcp.yml`                    |                       |

A aplicação escolhe a nuvem por variáveis: `MEDIA_STORE=gcs`,
`PHOTO_MODERATION=vision`, `TRUST_PROXY_HOPS=2` (API) e
`TRUSTED_PROXY_HOPS=2` (site). Sem elas comporta-se como na AWS.

## Primeira vez, por ambiente

Um projecto do Google Cloud por ambiente (`staging`, `production`).

1. **Dono:** criar o projecto e ligar a facturação.
2. **Dono:** correr o arranque, uma vez, com sessão iniciada no `gcloud`:

   ```
   cd infra/gcp/bootstrap
   terraform init
   terraform apply -var project_id=<projecto>
   ```

   Cria o balde do estado e a identidade que o GitHub usa. Mostra três valores.

3. **Dono:** no GitHub, em Settings > Environments > `<ambiente>`, criar as
   variáveis:

   | Variável                         | Valor                                           |
   | -------------------------------- | ----------------------------------------------- |
   | `GCP_PROJECT_ID`                 | o projecto                                      |
   | `GCP_STATE_BUCKET`               | saída `state_bucket`                            |
   | `GCP_WORKLOAD_IDENTITY_PROVIDER` | saída `workload_identity_provider`              |
   | `GCP_DEPLOYER`                   | saída `deployer_service_account`                |
   | `GCP_BILLING_ACCOUNT`            | opcional: conta de facturação, para o orçamento |
   | `GCP_SMOKE_TEST`                 | `true` depois de o DNS apontar para o Google    |

   e o segredo `ALARM_EMAIL` (já existe para a AWS).

4. Correr a pipeline «Google Cloud» à mão, `apply`, no ambiente. Cria tudo e
   publica a versão actual. Demora cerca de 20 minutos (a base de dados é o
   mais lento).
5. **Dono:** pôr os segredos (abaixo).
6. **DNS (Cloudflare):** registos A de `web_host` e `api_host` para a saída
   `lb_ip`, com a nuvem cinzenta (só DNS). O certificado é emitido pelo Google
   depois de o DNS apontar para lá; leva de 15 minutos a algumas horas.
7. Pôr `GCP_SMOKE_TEST=true`.

## Segredos

O Terraform cria os recipientes e escreve um valor provisório uma vez. O valor
verdadeiro é posto pelo dono, como versão nova, numa janela de script:

```
printf '%s' "<valor>" | gcloud secrets versions add nhonga-<ambiente>-<NOME> --data-file=- --project <projecto>
```

A API lê a versão mais recente quando uma instância arranca. Para a nova valer
já: publicar de novo (pipeline, `apply`).

Nomes: os de `optional_secrets` em `stack/variables.tf`, e `OTP_DEV_ALLOWLIST`
na demonstração. `DATABASE_URL` e `ADMIN_API_TOKEN` são gerados.

Nenhum valor vai para o chat, para o repositório ou para variáveis do GitHub.

## Dia a dia

- **Publicar na demonstração:** automático, depois de a CI passar no `main`.
- **Publicar em produção:** pipeline «Google Cloud», ambiente `production`,
  `apply`. Espera pela aprovação do dono.
- **Ver o que mudaria:** a mesma pipeline com `plan`.
- **Abrir a produção:** `paused = false` em `envs/production.vars.hcl`.
- **Firewall em bloqueio:** `armor_enforce = true`, depois de uma semana a ver
  o que as regras apanhariam (Cloud Armor, registos do balanceador).

## A confirmar na demonstração, antes de confiar

- O endereço do visitante: um pedido pela rede móvel tem de aparecer nos
  registos da API com o IP do telemóvel, não com o do balanceador. É isto que
  `TRUST_PROXY_HOPS=2` afirma; se estiver errado, os limites por pessoa
  contam mal.
- O site a chamar a API por dentro da rede (`API_URL` é o endereço `run.app`).
- Fotografias: publicar um anúncio com fotografia e vê-la servida.
- Verificação de fotografias: o Cloud Vision não tem rótulo para drogas nem
  símbolos de ódio (o Rekognition tinha). Aí ficam as regras de texto, a
  revisão por IA e a equipa.
- Tarefas agendadas: as três correm e ficam verdes em Cloud Run > Jobs.
- Reposição de uma cópia da base de dados (RPO e RTO medidos de novo).

## Acesso público e a política da organização

A organização tem a política «domain restricted sharing», que recusa dar
`roles/run.invoker` a `allUsers`. Essa política fica como está. Os dois serviços
usam `invoker_iam_disabled = true`: o Cloud Run deixa de pedir identidade Google,
que é a forma recomendada pela Google para serviços públicos. Continuam fechados
por `ingress`: só o balanceador e a rede interna lhes chegam.

## Custos

A conta de teste dá 300 USD durante 90 dias e não deixa pedir mais quota. O
orçamento mensal (`monthly_budget_usd`) avisa por email aos 50%, 80% e 100%.
O que mais pesa: a base de dados, as instâncias sempre ligadas
(`*_min_instances`), o balanceador e a saída de rede (Cloud NAT).
