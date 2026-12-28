# Auditoria de 28 de Dezembro de 2026

Código: `main` em `0e01627`, mais as correcções deste pedido. Nota global
**86,6 %** (era 86,4 %). Recomendação: **ainda não** ligar a produção.

Esta passagem leu o que as anteriores viram menos: as rotas do site, a app e os
avisos no telemóvel.

| Verificação                          | Resultado                                      |
| ------------------------------------ | ---------------------------------------------- |
| Testes unitários, com Redis          | 749 passam (150 partilhados, 78 site, 521 API) |
| Testes da app                        | 119 passam                                     |
| Testes no browser                    | 158 passam, 2 saltados                         |
| Vulnerabilidades (site, API, app)    | 0                                              |
| Erros da API em staging, em 30 horas | 0                                              |

Não houve teste de carga, pagamento real, SMS real nem aviso real num telemóvel.

## Achados

| ID     | Gravidade | O que é                                                                                           | Estado                         |
| ------ | --------- | ------------------------------------------------------------------------------------------------- | ------------------------------ |
| AUD-67 | Alta      | Os favoritos só mostravam os que estavam entre os anúncios mais recentes                          | Corrigido                      |
| AUD-68 | Média     | A sessão acabava sempre ao fim de 7 dias; cada nova entrada custa um SMS                          | Corrigido                      |
| AUD-69 | Baixa     | Um clique num anúncio pago que já não existe levava a um endereço interno                         | Corrigido                      |
| AUD-70 | Média     | Um aviso recusado contava como entregue, e o alerta não seguia por SMS                            | Corrigido                      |
| AUD-71 | Alta      | Uma mensagem nova não aparecia no telemóvel; só abrindo a app                                     | Corrigido no código            |
| AUD-72 | Alta      | A app Android não recebe aviso nenhum: falta ligá-la ao Firebase                                  | **Aberto, depende do titular** |
| AUD-73 | Baixa     | As tarefas agendadas podem correr com código novo antes de a base de dados ser preparada          | Aberto, resolve-se sozinho     |
| AUD-74 | Alta      | Ao reabrir a app, o ecrã «Conta» mostrava a pessoa fora da conta, e entrar de novo custava um SMS | Corrigido                      |

AUD-68: a sessão dura agora 30 dias depois da última utilização, e nunca mais de
180 dias. A política de privacidade foi alterada em conformidade.

AUD-71: cada aviso da lista da app segue também para o telemóvel. Nas mensagens
privadas, o texto não vai no aviso. Tocar no aviso abre a página certa.

AUD-72: ver [avisos no telemóvel](../runbooks/avisos-no-telemovel.md). Precisa de
uma nova versão da app na loja; uma actualização pela Internet não chega.

AUD-73: visto em staging a 27 de Dezembro, durante cerca de hora e meia, com a
API desligada. A base de dados só é preparada quando a API arranca.

## Nota

| Área        | Peso | 27 Dez | 28 Dez | Porquê                                     |
| ----------- | ---- | ------ | ------ | ------------------------------------------ |
| Funcional   | 12   | 84     | 86     | AUD-67, AUD-68 e AUD-71                    |
| Usabilidade | 4    | 93     | 94     | Sessão mais longa, aviso que abre a página |
| Integrações | 8    | 80     | 79     | AUD-72: os avisos em Android não funcionam |
| **Total**   | 100  | 86,4   | 86,6   | As outras áreas não mudaram                |

## O que falta para 95 %

1. Confirmar a entrega do SMS nas três redes.
2. Ligar o Firebase (AUD-72) e publicar uma nova versão da app.
3. Pagamento e reembolso reais com a PaySuite.
4. Ensaio da produção, com reposição de uma cópia da base de dados.
5. Teste de carga, a partir de 10 de Janeiro.
6. Base de dados em duas zonas e duas cópias de cada serviço no lançamento.
7. Teste fechado na Google Play, com 12 pessoas durante 14 dias.
8. App para iPhone na App Store.
9. Parecer do advogado e registo no INTIC.
