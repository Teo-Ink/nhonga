# Auditoria de 29 de Dezembro de 2026

Código: `main` em `5d5e5a0`, mais o pedido `feat/onboarding`. Nota global
**87,3 %** (era 86,6 %). Recomendação: **ainda não** ligar a produção.

Esta passagem leu à mão a Compra Protegida e o que entrou a 28 de Dezembro.

| Verificação                                                 | Resultado                                  |
| ----------------------------------------------------------- | ------------------------------------------ |
| Testes da API, com Postgres e Redis                         | 557 passam                                 |
| Testes do site e da app                                     | 86 e 129 passam                            |
| Testes no browser, telemóvel e computador                   | 178 passam, 2 saltados                     |
| Sondas locais a todas as rotas, sem sessão e com sessão     | nenhum erro interno                        |
| Dez pagamentos, cancelamentos e confirmações ao mesmo tempo | só um de cada conta; o dinheiro bate certo |
| Vulnerabilidades conhecidas (site, API, app)                | 0, depois de AUD-79                        |

Não houve teste de carga, pagamento real nem aviso real num telemóvel.

## Achados

| ID     | Gravidade | O que é                                                                                                   | Estado                                          |
| ------ | --------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| AUD-75 | Alta      | A API recusava o motivo «O tamanho não serve», e a página dizia que o vendedor pagava esse envio          | Corrigido, antes de publicar                    |
| AUD-76 | Alta      | Depois de vender, o vendedor podia mudar o texto, as fotos e a categoria; a equipa só via a versão mudada | Corrigido: guarda-se o anúncio como foi vendido |
| AUD-77 | Média     | Uma disputa parava o dinheiro e ninguém da equipa era avisado                                             | Corrigido: usa o alarme de pagamentos por rever |
| AUD-78 | Média     | Uma devolução não tem prazo nem prova de envio do comprador                                               | Aberto, antes de haver dinheiro real            |
| AUD-79 | Média     | `node-forge` desactualizado nas ferramentas da app                                                        | Corrigido                                       |
| AUD-80 | Média     | Se a Compra Protegida for desligada com compras a meio, essas compras deixam de se abrir                  | Aberto, antes de haver dinheiro real            |

AUD-75 passou nos testes porque estes chamavam o serviço por dentro. Há agora um
teste que compara os motivos aceites pela API com os que as regras conhecem.
