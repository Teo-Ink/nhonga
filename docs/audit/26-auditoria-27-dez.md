# Auditoria completa antes de produção — 27 de Dezembro de 2026

Código: `main` em `2cc91aa` (até ao pedido 215). Esta passagem leu à mão os
módulos que as anteriores não tinham coberto: mensagens, alertas, convites,
códigos de entrada, edição de anúncios, equipa, moderação e assistente.

## Resultado

Nota global **85,6 %** (era 84,4 %). Recomendação: **ainda não** ligar a
produção. O que falta para 95 % já não está no código (ver o fim).

| Verificação                        | Resultado                                         |
| ---------------------------------- | ------------------------------------------------- |
| Formato, lint, tipos e fronteiras  | Passam                                            |
| Testes unitários, com Redis        | 736 passam (150 partilhados, 78 site, 508 API)    |
| Testes no browser (360 e 1280 px)  | 156 passam, 2 saltados por desenho                |
| Vulnerabilidades (site, API e app) | 0                                                 |
| Erros da API e do site, 3 dias     | 0 (staging esteve desligado à noite, por horário) |

## Nota por área

| Área         | Peso | 26 Dez | 27 Dez |
| ------------ | ---- | ------ | ------ |
| Segurança    | 20   | 84     | 87     |
| Dados        | 15   | 93     | 94     |
| Arquitectura | 12   | 90     | 90     |
| Funcional    | 12   | 78     | 81     |
| DevOps       | 10   | 80     | 80     |
| Fiabilidade  | 8    | 78     | 79     |
| Integrações  | 8    | 76     | 76     |
| Desempenho   | 6    | 82     | 82     |
| Experiência  | 5    | 91     | 91     |
| Usabilidade  | 4    | 93     | 93     |
| **Total**    | 100  | 84,4   | 85,6   |

## Achados no código (corrigidos)

| ID     | Gravidade | O que é                                                                       |
| ------ | --------- | ----------------------------------------------------------------------------- |
| AUD-59 | Média     | Numa conversa com mais de 500 mensagens, as mais novas não apareciam          |
| AUD-60 | Alta      | Dez pedidos de código ao mesmo tempo enviavam dez códigos, todos pagos        |
| AUD-61 | Média     | Um alerta com erro parava os seguintes; ordenados por preço falhavam anúncios |
| AUD-62 | Alta      | A equipa não tinha como suspender um vendedor; só um anúncio de cada vez      |
| AUD-63 | Média     | Editar um anúncio contornava o limite do plano e aceitava fotos de fora       |
| AUD-64 | Baixa     | Uma falha a meio da oferta por convite perdia a oferta                        |
| AUD-65 | Média     | O tecto mensal de gastos com IA voltava a zero em cada actualização           |

Os testes de AUD-59 a AUD-63 falhavam no código antigo. AUD-64 foi corrigido por
leitura, e AUD-65 tem um teste do comportamento novo.

AUD-60: os limites por número eram contados antes de gravar o código. Agora há
um pedido de cada vez por número. AUD-62: a consola da equipa tem o separador
«Suspender». A loja e os anúncios saem do site, o dono deixa de entrar e as
sessões abertas terminam. Tudo fica no registo e pode ser desfeito.
AUD-63: as fotos de fora não passavam pela verificação de fotos.

## O que falta para 95 %

1. WhatsApp Business na Meta (entrada com o telemóvel).
2. Pagamento e reembolso reais com a PaySuite.
3. Ensaio da produção, com reposição de uma cópia da base de dados.
4. Sentry ligado.
5. Base de dados em duas zonas e duas cópias de cada serviço no lançamento.
6. Teste fechado na Google Play, com 12 pessoas durante 14 dias.
7. App para iPhone na App Store.
8. Parecer do advogado e registo no INTIC.

---

## Segunda passagem, a 27 de Dezembro à tarde

Código: `main` em `6b855f6` (até ao pedido 217, códigos por SMS). Nota global
**86,4 %**. Recomendação: **ainda não** ligar a produção.

| Verificação                       | Resultado                                             |
| --------------------------------- | ----------------------------------------------------- |
| Testes unitários, com Redis       | 745 passam (150 partilhados, 78 site, 517 API)        |
| Rotas da API sem sessão, staging  | 138 de 138: nenhum erro 5xx, nenhuma fuga de detalhes |
| Rotas da equipa sem sessão        | Todas respondem 404                                   |
| Tempo de resposta nessas sondas   | Mediana 82 ms, percentil 95 195 ms                    |
| Vulnerabilidades (site, API, app) | 0                                                     |

| ID     | Gravidade | O que é                                                                                     |
| ------ | --------- | ------------------------------------------------------------------------------------------- |
| AUD-66 | Média     | Dois toques ao mesmo tempo abriam duas lojas, duas conversas, ou passavam o limite do plano |

Corrigido: a loja, a conversa e a publicação têm agora um pedido de cada vez. O
anúncio e o preço gravam-se juntos, por isso uma falha a meio não deixa um
anúncio sem preço. Os três testes falhavam no código antigo.

| Área        | 27 Dez, manhã | 27 Dez, tarde | Porquê                                    |
| ----------- | ------------- | ------------- | ----------------------------------------- |
| Dados       | 94            | 95            | AUD-66                                    |
| Funcional   | 81            | 84            | Entrada com o número por SMS (AUTH-14)    |
| Integrações | 76            | 80            | MozeSMS ligada; falta confirmar a entrega |

O WhatsApp sai da lista do que falta. Entram dois pontos: confirmar a entrega do
SMS nas três redes, e preencher os segredos de produção que ainda estão por
definir.
