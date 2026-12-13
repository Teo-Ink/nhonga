# Verificações de segurança activas — 13/12/2026

API e site locais, compilados como em produção, limites normais. Guião: `docs/audit/evidencias/sec-probe.mjs.txt`.

| ID  | Área        | Verificação                                                    | Resultado                                                                                          |
| --- | ----------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| S01 | Sessão      | pedido de código devolve desafio                               | passa                                                                                              |
| S02 | Sessão      | código bloqueia após tentativas erradas (o certo já não entra) | passa — último errado 400, certo depois 400                                                        |
| S03 | Sessão      | código é de uso único                                          | passa — 200 → 400                                                                                  |
| S04 | Sessão      | terminar sessão invalida o token                               | passa — 200 → 401                                                                                  |
| S05 | Sessão      | token inventado é recusado                                     | passa — 401                                                                                        |
| S06 | Sessão      | limite de pedidos de código por número                         | passa — 200,429,429,429,429,429,429,429                                                            |
| S07 | Sessão      | cookie de sessão HttpOnly e SameSite=Lax                       | passa — nhonga_session=…; Path=/; Expires=Sun, 20 Dec 2026 17:06:27 GMT; Max-Age=604800; HttpOnly; |
| S08 | Sessão      | token não vai no corpo da resposta do site                     | passa                                                                                              |
| A00 | Acesso      | vendedor A publica um anúncio                                  | passa — mesa-de-jantar-em-madeira                                                                  |
| A01 | Acesso      | B não edita o anúncio de A                                     | passa — 403 (o guião enviava um pedido incompleto; repetido à mão)                                 |
| A02 | Acesso      | B não arquiva o anúncio de A                                   | passa — 403                                                                                        |
| A03 | Acesso      | B não apaga o anúncio de A                                     | passa — 403                                                                                        |
| A04 | Acesso      | o anúncio de A ficou intacto                                   | passa                                                                                              |
| A05 | Acesso      | B não promove o anúncio de A                                   | passa — 400                                                                                        |
| A06 | Acesso      | comprador C abre conversa com A                                | passa — 201                                                                                        |
| A07 | Acesso      | B não lê a conversa de C com A                                 | passa — 403                                                                                        |
| A08 | Acesso      | B não escreve na conversa de C com A                           | passa — 403                                                                                        |
| A09 | Dinheiro    | A inicia um carregamento                                       | passa — 201                                                                                        |
| A10 | Dinheiro    | B não vê o pagamento de A                                      | passa — 404                                                                                        |
| A11 | Dinheiro    | B não aprova o pagamento de A                                  | passa — 404                                                                                        |
| A12 | Dinheiro    | aviso de pagamento falsificado não credita saldo               | passa — webhooks 404/404, saldo 0→0                                                                |
| A13 | Dinheiro    | o crédito entra uma só vez                                     | passa — 200/200, saldo 50000                                                                       |
| A14 | Dinheiro    | montantes negativos ou absurdos recusados                      | passa — 400/400                                                                                    |
| A15 | Dinheiro    | mesma chave = mesmo pagamento; outro valor recusado            | passa — 201/201/422                                                                                |
| A16 | Dinheiro    | carregar sem sessão recusado                                   | passa — 401                                                                                        |
| A17 | Acesso      | utilizador normal não entra na consola da equipa               | passa — 404/404/404                                                                                |
| A18 | Acesso      | utilizador normal não faz reembolsos                           | passa — 404                                                                                        |
| A19 | Acesso      | token de administração errado recusado                         | passa — 404                                                                                        |
| A20 | Privacidade | exportar dados devolve só os do próprio                        | passa — 200                                                                                        |
| P01 | Privacidade | telefone do vendedor fora do JSON público do anúncio           | passa                                                                                              |
| P02 | Privacidade | telefone do vendedor fora do HTML da página                    | passa — 200                                                                                        |
| P03 | Privacidade | lista pública sem telefones                                    | passa                                                                                              |
| P04 | Privacidade | revelar números tem limite por visitante                       | passa — primeiros 200,200,200 … 429,429                                                            |
| I01 | Entrada     | corpo enorme → 413                                             | passa — 413                                                                                        |
| I02 | Entrada     | JSON inválido → 400 sem pilha                                  | passa — 400                                                                                        |
| I03 | Entrada     | SQL na pesquisa não tem efeito                                 | passa — 200                                                                                        |
| I04 | Entrada     | HTML no título sai escapado na página                          | passa — 200                                                                                        |
| I05 | Entrada     | ids inválidos não dão 500                                      | passa — 404/400                                                                                    |
| I06 | Entrada     | caminho com ../ nos ficheiros recusado                         | passa — 404                                                                                        |
| I07 | Entrada     | título gigante recusado                                        | passa — 400                                                                                        |
| I08 | Entrada     | preço negativo recusado                                        | passa — 400                                                                                        |
| I09 | Entrada     | foto em SVG (pode levar scripts) recusada                      | passa — 400                                                                                        |
| I10 | Entrada     | publicar sem sessão recusado                                   | passa — 401                                                                                        |
| W01 | Site        | CSP com nonce e strict-dynamic                                 | passa                                                                                              |
| W02 | Site        | CSP sem 'unsafe-eval' nos scripts                              | passa                                                                                              |
| W03 | Site        | frame-ancestors none + X-Frame-Options DENY                    | passa                                                                                              |
| W04 | Site        | nosniff, Referrer-Policy, Permissions-Policy                   | passa                                                                                              |
| W05 | Site        | sem cabeçalho X-Powered-By                                     | passa                                                                                              |
| W06 | Site        | escrita vinda de outro site recusada (403)                     | passa — 403                                                                                        |
| W07 | API         | API sem X-Powered-By                                           | passa                                                                                              |
| W08 | API         | CORS não autoriza sites estranhos                              | passa — none                                                                                       |
| W09 | Site        | página inexistente → 404 sem detalhes internos                 | passa — 404                                                                                        |
| W10 | Site        | robots.txt esconde áreas privadas                              | passa — fora de produção bloqueia tudo; em produção esconde /conta, /vender, /api…                 |
| B01 | Abuso       | denúncias têm limite por visitante                             | passa — 429,429,429                                                                                |
| B02 | Abuso       | limite diário de anúncios por loja                             | passa — 201,201,201,201,201,201,201,201,201,201,429,429,429,429,429                                |
| B03 | Abuso       | mensagens em rajada têm limite                                 | passa — 11 recusadas                                                                               |

56 de 56 passam.
