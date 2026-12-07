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

**Decisão do dono, 7 de Dezembro de 2026: lançar sem Redis.** O código
suporta as duas formas e corre sem Redis (custo zero). O servidor não foi
criado: o pull request que o criava (#130) foi fechado sem ser integrado. Para
o criar mais tarde, reabrir esse pull request (o módulo
`infra/terraform/modules/cache` está no branch `feat/redis-infra`); não é
preciso mudar código. Sinais de que chegou a altura: três ou mais tarefas da
API em permanência, ou clientes a passar o limite geral de pedidos por
estarem a ser contados em tarefas diferentes.

O dono escolheu Redis para a cache e para o limite geral de pedidos, e a
seguir perguntou qual era a opção mais barata com bom desempenho. A resposta
da engenharia: começar sem Redis e ligá-lo quando o tráfego o justificar.

| Forma                  | Custo extra                   | Desempenho                                                                                                                     | Indicada quando                         |
| ---------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| **Sem Redis** (em uso) | 0                             | Bom à escala do lançamento. Cache de 15 s por tarefa, limpa em todas quando um anúncio muda. Cada tarefa conta os seus pedidos | 1 a 2 tarefas da API                    |
| **Com Redis**          | ~15 a 30 USD/mês por ambiente | O melhor. Uma cache e um limite de pedidos para todas as tarefas                                                               | 3 ou mais tarefas, ou tráfego constante |

Em qualquer das formas, os limites de escritas sujeitas a abuso (códigos,
publicar, mensagens, IA) ficam no Postgres (SEC-04): já estão feitos e
testados, e ficam junto dos dados que protegem.

### Como funciona cada forma

**Sem Redis** (`REDIS_URL` por definir):

- Limite geral (`common/rate-limit.ts`): cada tarefa conta em memória. Com N
  tarefas, um cliente tem N vezes o limite; com duas, o dobro de um limite já
  folgado.
- Cache de listagens (`catalog/browse-cache.ts`): em memória, 15 s por tarefa.
  Uma escrita num anúncio limpa a cache da tarefa que a fez e avisa as outras
  por `LISTEN/NOTIFY` do Postgres (`catalog/browse-bus.ts`), que limpam a sua
  de imediato. Custo: uma ligação à base de dados por tarefa.

**Com Redis** (`REDIS_URL` definido):

- Limite geral: cada tarefa continua a contar; quem decide é o contador
  partilhado (`rl:<cliente>`, um `INCR` com validade na mesma operação).
- Cache de listagens: as respostas ficam num só hash no Redis. Uma escrita
  apaga-o e avança um contador de escritas; uma resposta só é guardada se não
  houve escrita desde que a consulta começou, para uma consulta lenta não
  repor uma resposta antiga. O aviso pelo Postgres não é iniciado.
- O Redis acelera, não é obrigatório: em baixo ou lento, um comando falha em
  150 ms e o pedido segue como na forma sem Redis. `/health/ready` não depende
  dele. Não guarda nada que não se refaça, por isso não tem cópias de
  segurança nem nó de reserva.

### Ligar o Redis

Fazer merge do pull request da infra (`infra/terraform/modules/cache`): um nó
Valkey `cache.t4g.micro` por ambiente, só acessível às tarefas, cifrado, com
palavra-passe; o endereço é o segredo `<projecto>-<ambiente>/REDIS_URL`. O
staging é criado pelo apply a seguir ao merge; a produção espera a aprovação
do dono. A API passa a usá-lo no deploy seguinte. Não há alteração de código.

Fora do âmbito: o limite por IP do site (`apps/web/lib/rate-limit.ts`), porque
o pedido de código já é limitado na API por número e no total; e o limite por
minuto do assistente, cujo tecto diário já está no Postgres.

Como se verifica: `docs/runbooks/cache.md`.

## PERF-01 — Peso da página inicial

**Decidido pelo dono a 7 de Dezembro de 2026: a página inicial mantém 20
anúncios.** O objectivo de 120 KB do plano fica substituído pelo que foi
medido depois do trabalho feito.

|                                                   | Antes  | Depois |
| ------------------------------------------------- | ------ | ------ |
| HTML da página inicial (catálogo de demonstração) | 242 KB | 188 KB |
| O que o telemóvel descarrega (comprimido)         | 52 KB  | 45 KB  |

Feito: os ícones passaram a referências a um ficheiro único guardado pelo
browser, e cada fotografia lista cinco larguras em vez de oito (PR #118).

Não feito, e porquê:

- Mostrar 12 anúncios em vez de 20 pouparia 24 KB de HTML mas só cerca de
  5 KB do que se descarrega. Menos conteúdo para quase nada.
- A lista de categorias é desenhada duas vezes, uma para cada tamanho de ecrã
  (11 KB). Desenhá-la uma só vez poria a ordem no ecrã diferente da ordem de
  leitura e do teclado num dos tamanhos.
- Os dados de hidratação (108 KB) repetem a página; só diminuem com ela.

Um teste de ponta a ponta impede que a página volte a crescer pelas mesmas
causas (`apps/e2e/tests/perf.spec.ts`).
