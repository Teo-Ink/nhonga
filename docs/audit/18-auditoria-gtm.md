# Auditoria antes do go-to-market (10/12/2026)

Feita antes de enviar as propostas de publicidade aos primeiros anunciantes
(bancos, carteiras móveis, seguradoras). Cobre a plataforma, o produto de
publicidade, o staging e a produção, o legal e os materiais de venda. O
relatório completo, com o plano, está no documento partilhado com o dono.

## Veredicto

Não enviar propostas até: a produção pausada mostrar uma página
"Brevemente" (era 503), os materiais de venda dizerem só o que o produto
faz, e a equipa conseguir pôr no ar uma campanha vendida. A publicidade de
apostas fica fora do lançamento até haver parecer jurídico (CMP-002).

## Estado da plataforma

- typecheck limpo; testes: 145 partilhados, 50 web, 370 API (com Postgres);
  CI, CodeQL, Terraform e deploy verdes no `main` a 9/12.
- `pnpm audit`: sem vulnerabilidades conhecidas.
- Staging com a página inicial, faixa de topo, cartão, leaderboard e
  destaques a funcionar no computador e no telemóvel.

## Achados

| ID     | Gravidade | Achado                                                                                        | Estado                                     |
| ------ | --------- | --------------------------------------------------------------------------------------------- | ------------------------------------------ |
| GTM-01 | Alta      | nhonga.co.mz responde 503 com a produção em pausa                                             | Corrigido: página do balanceador           |
| GTM-02 | Alta      | Páginas de banners com cores, formatos e categorias que não existem no site                   | Materiais refeitos (fora do repositório)   |
| GTM-03 | Alta      | Proposta promete painel do anunciante; /anunciar/painel é demonstração                        | Corrigido: relatório por campanha (GTM-07) |
| GTM-04 | Média     | "Faixa de topo em todas as páginas": só existe na página inicial                              | Materiais corrigidos                       |
| GTM-05 | Média     | "Cada conta confirmada por SMS": só quem vende confirma o telefone                            | Materiais corrigidos                       |
| GTM-06 | Média     | "App Android" e botões nos anúncios que não existem                                           | Materiais corrigidos                       |
| GTM-07 | Crítica   | Sem forma de criar em produção uma campanha vendida (preço acordado, data de início, factura) | Corrigido: consola da equipa               |
| GTM-08 | Alta      | /anunciar mostra em produção um formulário de pagamento que não funciona                      | Corrigido: "Pedir uma proposta"            |
| GTM-09 | Alta      | Robôs e o monitor de disponibilidade contados como impressões                                 | Corrigido                                  |
| GTM-10 | Alta      | Termos e Privacidade com "[Nome legal da empresa]"                                            | Parcial: falta NUIT, morada e advogado     |
| GTM-11 | Alta      | Sem condições gerais de publicidade nem ordem de inserção                                     | Dono + advogado                            |
| GTM-12 | Média     | Preços sem IVA (16%) explícito; facturação                                                    | Dono + contabilista                        |
| GTM-13 | Alta      | Apostas: código recusa, sem filtro 18+, sem parecer                                           | Fora do lançamento                         |
| GTM-14 | Média     | Exclusividade por sector manual                                                               | Corrigido: aviso de sobreposição           |
| GTM-15 | Média     | Criativos animados só como GIF/WebP; o texto é escrito pelo Nhonga                            | Materiais corrigidos                       |
