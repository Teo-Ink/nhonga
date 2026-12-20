# Auditoria de prontidão para produção — 20 de Dezembro de 2026 (tarde)

Código: `main` em `a95f730` (pedidos 191 a 196 integrados), com o pedido 197
do Dependabot. Método igual ao de `22-auditoria-20-dez.md`. Pagamentos,
mensagens de WhatsApp reais e a verificação de fotos na AWS ficaram fora.

## Resultado

Nota global **91 %**, sem regressões. A engenharia está pronta. O que impede
a produção são credenciais, contas e decisões do dono (lista no fim).

| Verificação                           | Resultado                                      |
| ------------------------------------- | ---------------------------------------------- |
| CI no `main`                          | Verde                                          |
| Formato, lint e tipos                 | Passam                                         |
| Testes unitários, sem cache, c/ Redis | 703 passam (150 partilhados, 78 site, 475 API) |
| Testes no browser (360 px e 1280 px)  | 154 passam, 2 saltados por desenho             |
| Vulnerabilidades em produção          | 0 (site, API, app)                             |
| Vulnerabilidades em ferramentas       | 0                                              |
| Alertas do Dependabot                 | 0; pedido 197 incluído (13 actualizações)      |
| Alertas de segredos e do CodeQL       | Não lidos nesta sessão (AUD-23)                |
| Especificação da API (OpenAPI)        | Válida                                         |

## O que mudou desde a manhã

- Assistente com voz (pedido 193).
- Modo IA com os 5 melhores, 30 aparições grátis por mês, Visibilidade IA e
  propostas de preço (pedido 194).
- Código de acesso só por WhatsApp enquanto não houver contrato de SMS
  (pedido 195).
- Moderação com IA: fotos verificadas pela AWS, textos lidos pela IA, uma só
  fila para a equipa (pedido 196).

## App móvel

| Verificação      | Resultado                                     |
| ---------------- | --------------------------------------------- |
| Testes           | 116 passam                                    |
| Tipos            | Sem erros                                     |
| Lint             | 0 erros, 6 avisos (AUD-28; 2 corrigidos aqui) |
| Vulnerabilidades | 0                                             |

## Segurança das funcionalidades novas

Revisão manual do código novo:

- **Propostas de preço:**
  - só o comprador vê a sua proposta;
  - só o dono da loja responde;
  - uma resposta só pode ser dada uma vez;
  - no máximo 5 propostas de uma vez e 20 por hora.
- **Modo IA:** limitado a 30 pedidos por hora e ao tecto mensal de gasto com IA.
- **Moderação:**
  - a IA só pode aumentar o risco de um anúncio, nunca baixá-lo, por isso um
    texto escrito para enganar a IA não consegue publicar o que as regras
    bloqueiam;
  - a fila só abre para a equipa de apoio;
  - se a AWS falhar, o anúncio segue para as regras e a IA.
- **WhatsApp:** se o código não chegar, nada fica guardado e a pessoa é
  mandada para Google ou Facebook.

| ID     | Gravidade | O que é                                                     | Estado                           |
| ------ | --------- | ----------------------------------------------------------- | -------------------------------- |
| AUD-33 | Média     | Editar um anúncio não tinha limite; cada edição com fotos   | Corrigido: 60 edições por hora   |
|        |           | ou texto novo paga a verificação de fotos e a leitura pela  |                                  |
|        |           | IA                                                          |                                  |
| AUD-34 | Baixa     | O pedido 197 do Dependabot mudava a app sem actualizar o    | Corrigido: `package-lock` da app |
|        |           | `package-lock` dela                                         | actualizado                      |
| AUD-35 | Baixa     | Um teste do Firefox lia o cookie «Poupar dados» cedo demais | Corrigido no pedido 195          |
| AUD-36 | Média     | Produção ainda sem a permissão da verificação de fotos      | Dono: `prod-apply.cmd`           |

AUD-22, AUD-23, AUD-24, AUD-27, AUD-28, AUD-29, AUD-31 e AUD-32 mantêm-se.

## O que falta para produção (dono)

1. WhatsApp Business na Meta: número, modelo `codigo_de_acesso` e token (sem
   isto ninguém entra com o telemóvel).
2. `prod-apply.cmd` para levar a moderação de fotos à produção.
3. Teste de pagamento real no staging com a PaySuite (M-Pesa e e-Mola).
4. Parecer do advogado; número de registo do INTIC nas páginas legais.
5. Teste fechado na Google Play com 12 pessoas até 31 de Dezembro.
6. Conta Apple, para a app do iPhone.
7. E-mails de alarme e chave do Sentry.
