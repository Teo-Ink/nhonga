# Reauditoria de 15 de Dezembro de 2026

Código: `main` em `c8c8b1e` (pedidos 181 a 184 integrados). Método igual ao
de `19-auditoria-pre-lancamento.md`. Pagamentos e SMS reais ficaram fora.

## Resultado

Nota global **91 %** (91,4; era 91,3 a 14 Dez). Nenhuma regressão e nenhum
problema de segurança novo. «Produto e experiência» sobe de 92 para 93 % e
«App móvel» de 86 para 87 %.

| Verificação                           | Resultado                                          |
| ------------------------------------- | -------------------------------------------------- |
| CI no `main`                          | Verde                                              |
| Testes unitários, sem cache, c/ Redis | 645 passam (150 partilhados, 69 site, 426 API)     |
| Testes da app                         | 105 passam                                         |
| Testes no browser (360 px e 1280 px)  | 128 passam, 2 saltados por desenho                 |
| Vulnerabilidades em dependências      | 0 (site, API, app)                                 |
| Alertas do Dependabot                 | 0                                                  |
| Alertas de segredos e do CodeQL       | Não lidos nesta sessão (AUD-23)                    |
| Verificações de segurança activas     | 56 de 56                                           |
| Pesquisa com 50 000 anúncios (p95)    | 2 a 23 ms                                          |
| Lighthouse telemóvel, 5 páginas       | Desempenho 90–100, Acessibilidade 100, SEO 100     |
| Staging                               | Saudável; cabeçalhos completos; emblemas das lojas |
| App                                   | Actualização nos ramos `preview` e `store`         |

«Entrar» tem SEO 63 porque o `robots.txt` a esconde dos motores de busca.

## Achados

| ID     | Gravidade | O que é                                                         | Estado                                |
| ------ | --------- | --------------------------------------------------------------- | ------------------------------------- |
| AUD-21 | Baixa     | Escolha do idioma na primeira abertura sem teste automático     | Corrigido: 4 testes (app: 109)        |
| AUD-22 | Baixa     | Aviso por WhatsApp desligado até a Meta aprovar `nova_mensagem` | Dono                                  |
| AUD-23 | Baixa     | Alertas de segredos e do CodeQL não lidos a partir da sessão    | Dono: separador Security              |
| AUD-24 | Baixa     | Textos novos dos Termos (5) e da Privacidade (15) por rever     | Dono e advogado                       |
| AUD-20 | Baixa     | Pedido 179 do Dependabot aberto, com os testes a verde          | Corrigido: 9 actualizações integradas |

AUD-17, AUD-18 e AUD-19 mantêm-se até ao lançamento.
