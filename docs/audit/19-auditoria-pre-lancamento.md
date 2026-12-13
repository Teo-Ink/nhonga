# Auditoria pré-lançamento (13/12/2026)

Sobre o `main` de 12/12 (`ade7af4`), numa cópia local compilada como em
produção (Postgres 16, Redis), no staging e em nhonga.co.mz. Pagamentos reais
(PaySuite) e SMS reais ficaram fora, a pedido do dono. O relatório completo,
com as notas por área, está no documento partilhado com o dono.

## Veredicto

**89 %** (média pesada de 12 áreas). Plataforma entre 94 e 98 %. Sobe para
cerca de **95 %** com: Termos e Privacidade completos, app nas lojas,
monitorização ligada, base de dados com reserva noutra zona e lojas
fundadoras antes de 1 de Janeiro.

## Achados

| ID     | Gravidade | Achado                                                                                                                                                           | Estado                                                                                                                   |
| ------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| AUD-03 | Alta      | A regra de limite por IP da WAF contava os ~30 ficheiros fixos de cada página: ~90 páginas em 5 min bloqueavam todos os clientes atrás do mesmo endereço (CGNAT) | Corrigido: `scope_down_statement` exclui `/_next/static/`, `/_next/image`, `/brand/`, `/icons`, `/hero/`, `/favicon.ico` |
| AUD-04 | Média     | O limite por IP da API (1 200/min) cortava antes da WAF (2–9 chamadas por página); o site mostrava a página de erro com estado 500                               | Corrigido: 6 000/min por IP; por sessão continua 300/min                                                                 |
| AUD-05 | Média     | Termos e Privacidade em rascunho (NUIT, morada, fornecedor de SMS, contratos, INTIC)                                                                             | Dono e advogado                                                                                                          |
| AUD-06 | Média     | App sem versão nas lojas                                                                                                                                         | Dono (Apple, Google Play)                                                                                                |
| AUD-07 | Média     | Produção abre sem anúncios (os dados de demonstração não passam)                                                                                                 | Lojas fundadoras antes do lançamento                                                                                     |
| AUD-08 | Baixa     | Base de dados de produção sem reserva noutra zona                                                                                                                | `multi_az_database = true` antes da abertura                                                                             |
| AUD-09 | Baixa     | Mudança para a PaySuite ainda por enviar                                                                                                                         | No mesmo envio                                                                                                           |

## Evidências

- Testes: 148 partilhados, 66 site, 403 API (+10 com Redis), 105 app; 126 E2E
  em 360 px e 1280 px com axe; CI verde com 8 verificações obrigatórias.
- Dependências sem vulnerabilidades conhecidas; nenhum segredo no repositório.
- Segurança activa: 56/56 (`evidencias/seguranca-ativa-13-12-2026.md`).
- Lighthouse (telemóvel, 4G lenta simulada): desempenho 89–97,
  acessibilidade 100, SEO 100 com indexação ligada.
- Pesquisa com 50 000 anúncios: todas as formas abaixo de 40 ms (p95).
