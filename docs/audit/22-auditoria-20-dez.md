# Auditoria de prontidão para produção — 20 de Dezembro de 2026

Código: `main` em `9999143` (pedidos 185 a 190 integrados). Método igual ao
de `19-auditoria-pre-lancamento.md`. Pagamentos e SMS reais ficaram fora.
O staging e um telemóvel real não foram vistos nesta sessão (computador de
desenvolvimento desligado).

## Resultado

Nota global **91 %**, sem regressões. A engenharia está pronta. O que impede
a produção são credenciais, contas e decisões do dono (lista no fim).

| Verificação                           | Resultado                                         |
| ------------------------------------- | ------------------------------------------------- |
| CI no `main`                          | Verde                                             |
| Formato, lint e tipos                 | Passam                                            |
| Testes unitários, sem cache, c/ Redis | 646 passam (150 partilhados, 69 site, 427 API)    |
| Testes no browser (360 px e 1280 px)  | 132 passam, 2 saltados por desenho                |
| Vulnerabilidades em produção          | 0 (site, API, app)                                |
| Vulnerabilidades em ferramentas       | 1 moderada (AUD-25), corrigida                    |
| Alertas do Dependabot                 | 0                                                 |
| Alertas de segredos e do CodeQL       | Não lidos nesta sessão (AUD-23)                   |
| Verificações de segurança activas     | 56 de 56                                          |
| Pesquisa com 50 000 anúncios (p95)    | 3 a 21 ms                                         |
| Lighthouse telemóvel, 5 páginas       | Desempenho 94–100, Acessibilidade 100, SEO 100    |
| nhonga.co.mz                          | Página «brevemente» no ar; ainda diz 1 de Janeiro |

«Entrar» tem SEO 63 porque o `robots.txt` a esconde dos motores de busca.

## App móvel

| Verificação                 | Resultado                                             |
| --------------------------- | ----------------------------------------------------- |
| Testes                      | 110 passam                                            |
| Tipos                       | Sem erros                                             |
| Lint                        | 0 erros, 8 avisos (AUD-28)                            |
| Vulnerabilidades            | 0                                                     |
| Pacote Android (exportação) | Constrói; 4,9 MB de código                            |
| Permissões Android          | Só câmara e notificações; localização fina, microfone |
|                             | e armazenamento bloqueados                            |
| Textos de permissão no iOS  | Câmara, fotos e localização, em português             |
| Endereço em versões finais  | Recusa endereços que não sejam `https://`             |
| Versão das lojas (`store`)  | Fala com o staging até ao lançamento (AUD-27)         |
| iPhone                      | Sem compilação: falta a conta Apple                   |

## Achados

| ID     | Gravidade | O que é                                                           | Estado                               |
| ------ | --------- | ----------------------------------------------------------------- | ------------------------------------ |
| AUD-25 | Baixa     | `semver` 7.8.5 com aviso moderado, só na ferramenta de fronteiras | Corrigido: versão 7.8.6 forçada      |
| AUD-26 | Baixa     | Pedido 186 do Dependabot aberto, com os testes a verde            | Corrigido: 3 actualizações incluídas |
| AUD-27 | Média     | A app das lojas aponta para o staging; no dia do lançamento tem   | Dia do lançamento, com o dono        |
|        |           | de passar para `api.nhonga.co.mz` e os endereços na Play mudam    |                                      |
| AUD-28 | Baixa     | 8 avisos de lint na app (estado alterado dentro de efeitos)       | Aberto; sem efeito visível           |
| AUD-29 | Baixa     | nhonga.co.mz ainda anuncia 1 de Janeiro                           | Dono: `prod-apply.cmd`               |

## Segurança da aplicação

Revisão manual do código além das 56 verificações activas: entrada e
sessões, assinatura dos avisos de pagamento, envio de fotos, segredos no
repositório e no histórico, cabeçalhos do site, protecções na AWS e, na app,
guarda da sessão, ligações externas e permissões. Sem achados graves nem
médios. Não substitui um teste de intrusão externo.

| ID     | Gravidade | O que é                                                     | Estado                          |
| ------ | --------- | ----------------------------------------------------------- | ------------------------------- |
| AUD-30 | Baixa     | Uma ligação para «Nova mensagem» podia pré-escrever o texto | Corrigido: uma linha curta, sem |
|        |           | e o nome do vendedor na app                                 | endereços web (app: 115 testes) |
| AUD-31 | Média     | Alarmes e Sentry por ligar: um incidente passaria sem aviso | Dono                            |
| AUD-32 | Baixa     | Regras geridas da firewall só registam até 29 de Janeiro    | Planeado                        |

AUD-22, AUD-23 e AUD-24 mantêm-se.

## O que falta para produção (dono)

1. Credenciais de SMS (sem elas ninguém entra com o telemóvel).
2. Teste de pagamento real no staging com a PaySuite (M-Pesa e e-Mola).
3. Parecer do advogado, registo no INTIC, NUIT e morada nas páginas legais
   (os Termos e a Privacidade ainda estão marcados como rascunho).
4. Teste fechado na Google Play com 12 pessoas até 31 de Dezembro.
5. Conta Apple, para a app do iPhone.
6. E-mails de alarme e chave do Sentry.
7. Modelos de mensagem aprovados pela Meta (WhatsApp).
