# Decisões pendentes (preparadas pelo agente; a decisão é do dono)

Cada decisão tem opções, custo, esforço e uma recomendação. Nada foi
implementado sem decisão.

## SEC-04 — Rate limiting partilhado entre instâncias

Hoje os contadores estão em memória em cada tarefa (API até 4, web até 3).

| Opção                        | O que é                                | Custo/mês                           | Esforço | Prós                                                          | Contras                                                        |
| ---------------------------- | -------------------------------------- | ----------------------------------- | ------- | ------------------------------------------------------------- | -------------------------------------------------------------- |
| A. Redis (ElastiCache)       | Contadores partilhados                 | ~15–30 USD (cache.t4g.micro)        | M       | Rápido, padrão                                                | Mais um serviço, mais um ponto de falha                        |
| B. Tabela Postgres           | Janela fixa com `INSERT … ON CONFLICT` | 0                                   | S       | Sem infra nova; já é o padrão do OTP (SEC-02)                 | Uma escrita por pedido limitado; não serve para o tráfego todo |
| C. AWS WAF rate-based no ALB | Limite por IP na borda                 | ~5 USD + 0,60 USD/milhão de pedidos | S       | Corta o abuso antes da app; também dá regras geridas (SEC-09) | Só por IP; muitos utilizadores atrás do mesmo NAT de operadora |

**Recomendado: C para IP + B para o assistente de IA e a publicação.** O OTP
já usa B (SEC-02). Decisão necessária: aprovar o custo do WAF (~10 USD/mês) e
a ordem.

## SEC-06 — Restringir o staging

Hoje qualquer pessoa entra com qualquer número (código no ecrã), publica, e em
modo mock reserva publicidade que fica visível.

| Opção                                    | Como                                                                           | Custo  | Esforço | Efeito                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------ | ------ | ------- | ------------------------------------------------------------------------------- |
| A. WAF com allowlist de IPs              | Só os IPs da equipa                                                            | ~5 USD | S       | Fecha tudo; dificulta demos em redes móveis (IP muda)                           |
| B. Autenticação básica                   | `Authorization: Basic` no middleware do web e na API                           | 0      | S       | Fácil de partilhar numa demo; a palavra-passe pode vazar                        |
| C. Allowlist de números para o `devCode` | `OTP_DEV_ALLOWLIST=+25884…,+25886…`; outros números recebem "SMS indisponível" | 0      | S       | O site fica visível, mas só testadores entram; publicidade mock continua aberta |

**Recomendado: B + C** para demos e testes com parceiros. Também desligar
`POST /ads` em mock fora do desenvolvimento local.

## OPS-03 — RPO, RTO e Multi-AZ

| Item                    | Hoje (Terraform)                         | Proposta                                                     |
| ----------------------- | ---------------------------------------- | ------------------------------------------------------------ |
| Backups automáticos     | 35 dias + PITR (5 min)                   | manter                                                       |
| RPO (perda máxima)      | ~5 min (PITR)                            | **15 min** como compromisso público                          |
| RTO (tempo para voltar) | não testado                              | **4 h** no arranque, **1 h** depois do primeiro ensaio       |
| Multi-AZ                | produção sim (~+60 USD/mês), staging não | manter; desligar só se o orçamento obrigar                   |
| Teste de restauro       | nunca                                    | trimestral, no staging (`docs/runbooks/backups-restauro.md`) |

Decisão necessária: aceitar o RPO/RTO e o custo do Multi-AZ.

## CONT-01 — Classificados ou marketplace transaccional

| Opção                                         | Implica                                                                                                                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Classificados (recomendado para o lançamento) | Texto actual com a flag desligada; pagamentos só para serviços Nhonga (destaques, Loja Pro, publicidade); remover ou isolar encomendas, COD e "protecção ao comprador" |
| Marketplace                                   | Escrow ou pagamento retido, política de reembolsos, logística, KYC de vendedores, licença de pagamentos, termos de consumo; meses de trabalho                          |

## PAG-005 — Transferência bancária

Aparece no texto, mas não existe no checkout. A) Implementar: referência
única por intenção, reconciliação manual no backoffice, prazo de 48 h. B)
Retirar do texto até existir.

## CONT-03 / CONT-04 — Jurídico

Apostas (1xBet), termos, privacidade, cookies e eliminação de conta: ver
`15-conformidade-negocio.md`. É precisa uma reunião com o advogado antes da
produção.

## Decisões novas da 2.ª ronda (22/11/2026)

### Identificador da app nas lojas

Proposto e já no `app.json`: **`mz.co.nhonga.app`** (iOS e Android). Depois da
primeira submissão às lojas não pode mudar. Alternativas: `com.nhonga.app`,
`mz.nhonga.app`. Confirme antes do primeiro build de produção no EAS.

### WAF: quando passar a "block"

As regras geridas da AWS começam em **count** (registam, não bloqueiam). O
limite por IP (3000 pedidos / 5 min) já bloqueia. Recomendação: depois de 2
semanas sem falsos positivos nos registos do WAF, `managed_rules_mode =
"block"` no módulo `waf`.

### Expo SDK 58

Restam 3 vulnerabilidades altas no `expo-router` 57 que só se resolvem com o
SDK 58 (actualização maior: rever as notas de migração e testar num
Android real). Recomendação: fazer antes do primeiro build para as lojas.

### Expiração dos anúncios

Produção arquiva anúncios sem publicação, subida ou edição há **90 dias**
(`LISTING_TTL_DAYS`). Alternativas: 60 dias (mais fresco, mais trabalho para
o vendedor) ou desligado.

### Tecto mensal da IA

Produção começa com **2 000 000 tokens/mês** (`ASSISTANT_MONTHLY_TOKEN_CAP`).
Rever com o consumo real e o preço do fornecedor.

### Reembolsos: quem pode pedir

Só a administração (token de admin) pede reembolsos, e só do saldo que o
utilizador ainda não gastou. Alternativa: o utilizador pedir na app dentro de
N dias. Recomendação: manter manual até haver volume; ver
`runbooks/reembolsos.md`.

### Segredos de produção

O Terraform cria só os contentores dos segredos; os valores são postos por
`put-secret-value` (ver `runbooks/segredos.md`) e nunca ficam no estado.
Confirme que quem aplica o Terraform tem o AWS CLI configurado.

## ARC-01 — Armazenamento partilhado para o limite geral de pedidos e as caches

**Decidido pelo dono a 7 de Dezembro de 2026: Redis para a cache e para o
limite geral de pedidos; o Postgres continua onde já está.**

| O quê                                                                   | Onde              | Porquê                                                                           |
| ----------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------- |
| Limite geral de pedidos (todos os pedidos)                              | Redis             | Conta-se em cada pedido: tem de ser rápido e não pode custar uma escrita na base |
| Cache das listagens públicas                                            | Redis             | Partilhada por todas as tarefas: uma escrita limpa-a para todas, de imediato     |
| Limites de escritas sujeitas a abuso (códigos, publicar, mensagens, IA) | Postgres (SEC-04) | Já feitos e testados; ficam junto dos dados que protegem; mudá-los não traz nada |

Custo: um nó pequeno (Valkey no ElastiCache, `cache.t4g.micro`), cerca de
15 a 30 USD por mês em cada ambiente.

### Regra: o Redis acelera, não é obrigatório

- Sem `REDIS_URL` (desenvolvimento, testes), a API conta e guarda em memória,
  por tarefa, como antes.
- Com o Redis em baixo ou lento, um comando falha em 150 ms e o pedido segue:
  o limite passa a ser o da própria tarefa e a cache é saltada. O estado de
  prontidão (`/health/ready`) não depende do Redis.
- Não guarda nada que não se refaça: contadores que expiram num minuto e
  respostas que expiram em segundos. Por isso não tem cópias de segurança nem
  nó de reserva.

### O que foi feito

1. **Limite geral** (`common/rate-limit.ts`): cada tarefa continua a contar em
   memória; com Redis, quem decide é o contador partilhado (`rl:<cliente>`,
   um `INCR` com validade na mesma operação). Antes, com N tarefas, um cliente
   tinha N vezes o limite.
2. **Cache de listagens** (`catalog/browse-cache.ts`): as respostas ficam num
   só hash no Redis. Uma escrita num anúncio apaga-o e avança um contador de
   escritas; uma resposta só é guardada se não houve escrita desde que a
   consulta começou, para uma consulta lenta não repor uma resposta antiga.
3. **Infra** (`infra/terraform/modules/cache`): só as tarefas lhe chegam,
   cifrado em trânsito e em repouso, com palavra-passe; o endereço é o segredo
   `<projecto>-<ambiente>/REDIS_URL`.

Fora do âmbito, por agora: o limite por IP do site (`apps/web/lib/rate-limit.ts`),
porque o pedido de código já é limitado na API por número e no total; e o
limite por minuto do assistente, cujo tecto diário já está no Postgres.

Como se verifica: `docs/runbooks/cache.md`.
