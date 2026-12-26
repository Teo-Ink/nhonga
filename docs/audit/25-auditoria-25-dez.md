# Auditoria completa — 25 de Dezembro de 2026

Código: `main` em `90fdc3a` (até ao pedido 205). Método igual ao de
`24-auditoria-22-dez.md`, mais a leitura da conta AWS (só leitura) e uma revisão
à mão das regras de moderação. Pagamentos e mensagens reais ficaram de fora.

## Resultado

Nota global **90 %**. O código está são, e as falhas encontradas nele ficam
corrigidas aqui. O que segura a nota são tarefas de operação e contas externas.

| Verificação                           | Resultado                                      |
| ------------------------------------- | ---------------------------------------------- |
| CI no `main`                          | Verde                                          |
| Formato, lint, tipos e fronteiras     | Passam                                         |
| Testes unitários, sem cache, c/ Redis | 711 passam (150 partilhados, 78 site, 483 API) |
| Testes no browser (360 px e 1280 px)  | 154 passam, 2 saltados por desenho             |
| App: testes, tipos, lint              | 117 passam; sem erros; 7 avisos (AUD-28)       |
| Vulnerabilidades (site, API, app)     | 0                                              |
| Imagens Docker (análise da AWS)       | 0 nas versões em uso no staging                |
| Alertas e pedidos do Dependabot       | 0                                              |
| Alertas de segredos e do CodeQL       | Sem acesso nesta sessão (AUD-23)               |
| Erros da API no staging, 7 dias       | 0                                              |
| Bases de dados                        | Cifradas, fechadas à Internet, com cópias      |
| Armazenamento S3 do Nhonga            | Acesso público bloqueado em todos              |
| Portas abertas à Internet             | Só 80 e 443, nos balanceadores                 |
| Certificados                          | Válidos até Junho e Julho de 2027              |

## Achados no código (corrigidos)

| ID     | Gravidade | O que é                                                                    |
| ------ | --------- | -------------------------------------------------------------------------- |
| AUD-42 | Alta      | Um vendedor conseguia repor um anúncio retido ou retirado pela equipa      |
| AUD-43 | Média     | Repor anúncios arquivados não contava para o limite do plano grátis        |
| AUD-44 | Baixa     | A app ignorava em silêncio a recusa do servidor ao mudar ou apagar anúncio |
| AUD-51 | Alta      | Compras com a carteira cobravam sem entregar o tempo todo                  |
| AUD-52 | Média     | A app do Google Play não recebia actualizações (código de 14 de Dezembro)  |
| AUD-53 | Alta      | Um pagamento pago depois de uma tentativa falhada não era creditado        |
| AUD-54 | Alta      | Reembolso feito no painel da PaySuite deixava o saldo na carteira          |
| AUD-55 | Média     | Sem resposta da PawaPay a um reembolso, o saldo era reposto                |
| AUD-56 | Média     | Banners pedidos ao mesmo tempo gastavam pontos que não havia               |
| AUD-57 | Baixa     | Um vendedor podia avaliar a própria loja                                   |
| AUD-58 | Baixa     | 14 ligações entre tabelas em uso sem índice                                |

AUD-42 tinha quatro caminhos, todos provados com testes que falhavam antes:

- arquivar um anúncio em revisão e voltar a activá-lo;
- editar um anúncio arquivado com texto proibido e activá-lo;
- apagar um anúncio retirado pela equipa e activá-lo;
- a equipa carregar em «Está bem, fechar» num anúncio retido: ficava escondido
  para sempre, sem caso para decidir. Agora é publicado.

AUD-51 (26 de Dezembro, segunda passagem): cobrar, entregar e registar eram
passos separados. Cinco compras de Pro ao mesmo tempo cobravam cinco meses e
davam três; o mesmo na Visibilidade IA. Um segundo destaque no mesmo anúncio
apagava os dias que restavam do primeiro. Se a entrega falhasse, o dinheiro já
tinha saído. Agora tudo acontece numa só transacção, uma compra de cada vez por
loja, e a Visibilidade IA também aceita `Idempotency-Key`.

AUD-52 (26 de Dezembro): o script de actualização só publicava no canal
`preview`. Passa a publicar também no `store`. O plano da app para o dia do
lançamento está em `docs/runbooks/lojas-de-apps.md`.

AUD-53 a AUD-57 (26 de Dezembro, terceira passagem): cada um tem testes que
falhavam antes da correcção. O reembolso da PaySuite passa a começar na consola
da equipa, que retém o saldo, e uma pessoa confirma como acabou
(`docs/runbooks/reembolsos.md`). A verificação de acessibilidade do CI passa a
WCAG 2.2 AA, com todas as gravidades, em telemóvel e computador: 0 falhas.

## Achados de operação (dono)

AUD-45 a AUD-48 são da conta de alojamento. Este repositório é público, por isso
foram entregues ao dono em privado e não se descrevem aqui.

| ID     | Gravidade | O que é                                                          |
| ------ | --------- | ---------------------------------------------------------------- |
| AUD-49 | Baixa     | O site público ainda diz 15 de Janeiro; falta o `prod-apply.cmd` |
| AUD-50 | Baixa     | Imagens Docker antigas acumulam-se; falta uma regra de limpeza   |

## O que se mantém

AUD-22, AUD-23, AUD-24, AUD-27, AUD-28, AUD-29, AUD-31, AUD-32, AUD-36, AUD-40 e
AUD-41. AUD-37 ficou resolvido a 22 de Dezembro: códigos por WhatsApp. AUD-39
fica fechado quando o INTIC receber a memória descritiva nova.

## O que falta para produção (dono)

1. WhatsApp Business na Meta. Sem isto ninguém entra com o telemóvel.
2. Os pontos AUD-45 a AUD-48, antes de ligar a produção.
3. `prod-apply.cmd` (página com 30 de Janeiro, moderação de fotos).
4. Teste de pagamento real no staging com a PaySuite.
5. Parecer do advogado; número de registo do INTIC nas páginas legais.
6. Teste fechado na Google Play com 12 pessoas.
7. Activação da conta Apple (paga a 24 de Dezembro) e envio da app.
8. Chave do Sentry.
9. A 23 de Janeiro: ligar a produção e fazer o primeiro deploy.
