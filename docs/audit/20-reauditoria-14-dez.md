# Reauditoria de 14 de Dezembro de 2026

Código: `main` em `ff6b478` (go136 integrado). Método igual ao de
`19-auditoria-pre-lancamento.md`. Pagamentos e SMS reais ficaram fora.

## Resultado

Nota global **91 %** (91,3; era 90,9 a 13 Dez). Nenhuma regressão.

| Verificação                                     | Resultado                                      |
| ----------------------------------------------- | ---------------------------------------------- |
| CI no `main`, 8 verificações obrigatórias       | Verde                                          |
| Testes unitários, sem cache                     | 618 passam (148 partilhados, 66 site, 404 API) |
| Testes com Redis / da app                       | 10 / 105 passam                                |
| Testes no browser (360 px e 1280 px)            | 126 passam, 2 saltados por desenho             |
| Vulnerabilidades em dependências                | 0 (site, API, app)                             |
| Alertas do Dependabot / segredos no repositório | 0 / 0                                          |
| Verificações de segurança activas               | 56 de 56                                       |
| Pesquisa com 50 000 anúncios (p95)              | 2 a 25 ms                                      |
| Lighthouse telemóvel, 5 páginas                 | Desempenho 94–100, Acessibilidade 100, SEO 100 |
| Staging                                         | Saudável; «Eliminar a conta» no ar             |

## Achados e estado

| ID     | Gravidade | O que é                                                                  | Estado                                |
| ------ | --------- | ------------------------------------------------------------------------ | ------------------------------------- |
| AUD-13 | Baixa     | O guião de segurança dava 2 falsos «falha» (A01, W10)                    | Corrigido: 56/56 sem repetir à mão    |
| AUD-14 | Baixa     | Mensagens entre utilizadores sem moderação                               | Corrigido: denúncia, filtro e remoção |
| AUD-15 | Baixa     | Descrição das páginas ia no `<body>` (Lighthouse SEO 91 numa página)     | Corrigido: `htmlLimitedBots`, SEO 100 |
| AUD-16 | Baixa     | O guia das lojas dava como exemplo um código de revisor que a API recusa | Corrigido no guia                     |
| AUD-17 | Média     | A ficha do Google Play aponta para o staging até ao lançamento           | Dono, no dia do lançamento            |
| AUD-18 | Baixa     | Capturas da ficha do Google Play com anúncios de demonstração            | Trocar antes da publicação ao público |
| AUD-19 | Baixa     | `STORE_REVIEW_LOGIN` activo no staging                                   | Tirar depois de as lojas aprovarem    |
| AUD-20 | Baixa     | Pedido 179 do Dependabot aberto, com os testes a verde                   | Integrar                              |

## AUD-14: moderação de mensagens

- Quem recebe uma mensagem pode denunciá-la (site e app); a equipa vê essa
  mensagem e as dez anteriores, em **Equipa → Mensagens**, e pode removê-la.
- Ao enviar, a API recusa mensagens que pedem códigos, PIN ou senhas a outra
  pessoa, e assinala à equipa as que acertam nas regras contra burlas (a
  equipa vê só a mensagem assinalada, sem a conversa à volta).
- A Privacidade (secção 15) e os Termos (secção 5) descrevem o filtro. Têm
  de ir ao advogado com o resto.
- Na Play Console, a pergunta «moderação de conversas por chat» passa a
  **Sim**: refazer a classificação de conteúdo depois de isto estar em
  produção (`docs/runbooks/lojas-de-apps.md`).
