# Auditoria de prontidão para produção — 22 de Dezembro de 2026

Código: `main` em `9ffed1e` (pedidos 198 e 201 a 203 integrados), com o pedido
200 do Dependabot. Método igual ao de `23-auditoria-20-dez-tarde.md`.
Pagamentos, mensagens reais e o estado da AWS ficaram fora: a ligação à AWS
pediu nova autenticação a meio.

## Resultado

Nota global **90 %** (91 % a 20 de Dezembro). A engenharia do `main` está
verde. A nota desce um ponto por causa de uma decisão por fechar: há duas
regras de entrada com o telemóvel em conflito (AUD-37).

| Verificação                           | Resultado                                      |
| ------------------------------------- | ---------------------------------------------- |
| CI no `main`                          | Verde (CI, CodeQL, Terraform, Deploy staging)  |
| Formato, lint, tipos e fronteiras     | Passam                                         |
| Testes unitários, sem cache, c/ Redis | 705 passam (150 partilhados, 78 site, 477 API) |
| Testes no browser (360 px e 1280 px)  | 154 passam, 2 saltados por desenho             |
| Vulnerabilidades (site e API)         | 0                                              |
| Vulnerabilidades (app)                | 12 altas novas, numa ferramenta; corrigido     |
| Alertas do Dependabot                 | 0; pedido 200 incluído (5 actualizações)       |
| Alertas de segredos e do CodeQL       | Não lidos nesta sessão (AUD-23)                |
| Especificação da API (OpenAPI)        | Válida                                         |
| App: testes, tipos, lint              | 116 passam; sem erros; 7 avisos (AUD-28)       |

## O que mudou desde 20 de Dezembro

- Crédito da TC Consultoria no rodapé (pedido 201).
- Produção arranca sem contrato de SMS; lançamento a 30 de Janeiro de 2027;
  regras do Camilink e do Feito no staging passam a estar no código (pedido 202).
- Produção liga a 23 de Janeiro (pedido 203).

## Achados

| ID     | Gravidade | O que é                                                      | Estado                            |
| ------ | --------- | ------------------------------------------------------------ | --------------------------------- |
| AUD-37 | Alta      | Duas regras de entrada com o telemóvel em conflito (abaixo)  | Dono: escolher uma                |
| AUD-38 | Média     | Aviso novo (GHSA-rwwr-mcmf-whxp) no pacote `plist`, usado só | Corrigido: `plist` 5.2.2 na app   |
|        |           | para preparar a app do iPhone. Não vai dentro da app, mas    |                                   |
|        |           | fazia falhar a verificação da app em todos os pedidos novos  |                                   |
| AUD-39 | Média     | A memória descritiva entregue ao INTIC diz «código por SMS   | Dono: alinhar depois do AUD-37    |
|        |           | (AWS Cognito)» e lançamento a 15 de Janeiro; o `main` envia  |                                   |
|        |           | o código por WhatsApp e o lançamento é a 30                  |                                   |
| AUD-40 | Baixa     | Produção sem primeiro deploy: site e API com 0 servidores e  | Previsto para 23 de Janeiro       |
|        |           | base de dados parada (visto a 21 de Dezembro)                |                                   |
| AUD-41 | Baixa     | Recursos do staging do Nhonga são partilhados com o Camilink | Aceite até ao lançamento; separar |
|        |           | e o Feito (load balancer, firewall, base de dados)           | depois                            |

### AUD-37: duas regras de entrada

- **No `main` (pedidos 195 e 202):** o código vai por WhatsApp. Sem WhatsApp,
  entra-se com Google ou Facebook.
- **No pedido 199, aberto e por integrar** (`feat/phone-sms-signin`, de 20 de
  Dezembro, 68 ficheiros): o código vai por SMS do Amazon Cognito, o WhatsApp
  deixa de enviar códigos, toda a conta precisa de telemóvel confirmado e
  entra «Entrar com a Apple». Diz aplicar uma regra única para Nhonga, Bequissa
  e Camilink.

O pedido 199 não pode ser integrado como está:

- conflito em `auth.service.ts` com o `main`;
- o Terraform falha no formato (`envs/staging/main.tf`);
- 2 testes no browser falham (`whatsapp-only.spec.ts`, que ele torna obsoleto);
- a produção passaria a recusar arrancar sem `COGNITO_*`, o contrário do
  pedido 202;
- depende de passos na AWS ainda por fazer: sair da sandbox de SMS, permitir
  +258, subir o limite de gasto e saber o preço por SMS para Moçambique.

Enquanto não houver escolha, nenhum dos dois caminhos fica testado de ponta a
ponta com códigos reais.

AUD-22, AUD-23, AUD-24, AUD-27, AUD-28, AUD-29, AUD-31, AUD-32 e AUD-36
mantêm-se.

## O que falta para produção (dono)

1. Escolher a regra de entrada (AUD-37) e alinhar a memória descritiva.
2. Conforme a escolha: WhatsApp Business na Meta, ou os passos de SMS na AWS.
3. `prod-apply.cmd` (página «brevemente» com 30 de Janeiro, moderação de fotos).
4. Teste de pagamento real no staging com a PaySuite (M-Pesa e e-Mola).
5. Parecer do advogado; número de registo do INTIC nas páginas legais.
6. Teste fechado na Google Play com 12 pessoas até 31 de Dezembro.
7. Conta Apple, para a app do iPhone.
8. E-mails de alarme e chave do Sentry.
9. A 23 de Janeiro: ligar a produção e fazer o primeiro deploy.
