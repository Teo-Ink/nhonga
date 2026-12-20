# Código de acesso por SMS (Amazon Cognito)

**Decisão de 20 Dez 2026 (Teofilo):** uma só regra de entrada para o Nhonga, a
Bequissa e a Camilink.

- Toda a conta tem um número de telemóvel **confirmado por SMS**. Criar conta
  e entrar faz-se com o número e um código por SMS. **Não há palavras-passe.**
- O SMS é enviado pelo **Amazon Cognito** (entrada sem palavra-passe, `SMS_OTP`,
  plano _Essentials_), num _user pool_ só do Nhonga.
- **Google e Facebook continuam opcionais.** Na primeira entrada com Google ou
  Facebook pede-se o número e confirma-se por SMS antes de a conta poder ser
  usada. Se esse número já tiver conta Nhonga, o Google/Facebook fica ligado a
  essa conta. No iPhone há também **Entrar com a Apple**, com o mesmo passo.
- **O WhatsApp nunca envia códigos.** Fica só para alertas e avisos.
- Contas antigas sem número confirmado: na próxima entrada pede-se o número.
  **Nada é apagado.**

## 1. Como funciona

1. A pessoa escreve o número (+258 8x xxx xxxx; números de outros países são
   recusados).
2. A API confere os limites (secção 3), cria no Cognito o utilizador desse
   número se ainda não existir (sem palavra-passe, sem mensagem de convite) e
   pede ao Cognito o código. O Cognito envia o SMS:
   `Nhonga: o seu código é 12345678` (8 dígitos).
3. A pessoa escreve o código; a API pergunta ao Cognito se está certo e, se
   estiver, abre a sessão do Nhonga como antes. A API guarda só a sessão do
   Cognito para essa resposta, nunca o código.

Só a API fala com o Cognito (operações _admin_, com o papel IAM da tarefa e o
segredo do cliente), por isso ninguém consegue pedir SMS sem passar pelos
limites.

Fora de produção, sem Cognito configurado (ou com `OTP_PROVIDER=mock`), o
código é simulado: aparece no ecrã (6 dígitos) e só os números de
`OTP_DEV_ALLOWLIST` podem entrar. Em produção a API **recusa arrancar** sem o
Cognito.

O número de teste das lojas de apps (`STORE_REVIEW_LOGIN`) continua: não
recebe SMS e usa o código fixo.

## 2. O que o Terraform cria (`infra/terraform/modules/cognito`)

- O _user pool_ `nhonga-<ambiente>` em **af-south-1** (Cidade do Cabo): plano
  _Essentials_, número como nome de utilizador, `SMS_OTP` como primeiro fator,
  texto do SMS em português.
- O cliente da API, com segredo, só `ALLOW_USER_AUTH`. O segredo vai para o
  Secrets Manager (`nhonga-<ambiente>/COGNITO_CLIENT_SECRET`).
- O papel IAM com que o Cognito envia o SMS e a permissão da API sobre o pool.
- O alarme `otp-daily-cap` (limite diário da plataforma atingido).
- Em produção: um orçamento AWS Budgets para o SMS (e-mail para `alarm_email`
  a 80% e 100%) e, quando `sms_monthly_spend_limit_usd` > 0, o limite mensal de
  gasto de SMS da conta em af-south-1.

**Porque af-south-1 e não eu-west-1 (como a Bequissa):** o Cognito existe na
Cidade do Cabo e envia o SMS a partir da mesma região, por isso os números de
telefone ficam junto dos outros dados pessoais do Nhonga (D-16). A Bequissa usa
eu-west-1 porque o resto dela está lá. Se ao aplicar a AWS disser que o plano
_Essentials_ ou a entrada sem palavra-passe não está disponível em af-south-1,
diga ao Claude: muda-se só a região do módulo.

Se a AWS recusar o primeiro fator só com `SMS_OTP` (pedindo `PASSWORD`), ponha
`first_auth_factors = ["PASSWORD", "SMS_OTP"]` no módulo: o cliente da API não
permite palavras-passe, por isso ninguém fica com uma.

## 3. Limites

| Limite                       | Valor            | Variável                      |
| ---------------------------- | ---------------- | ----------------------------- |
| Espera entre dois códigos    | 60 s             | `OTP_RESEND_COOLDOWN_SECONDS` |
| Códigos por número por hora  | 3                | `OTP_MAX_PER_NUMBER_HOUR`     |
| Códigos por número por dia   | 10               | `OTP_MAX_PER_NUMBER_DAY`      |
| Códigos por hora, plataforma | 500 (alarme)     | `OTP_MAX_GLOBAL_HOUR`         |
| Códigos por dia, plataforma  | 3000 (alarme)    | `OTP_MAX_GLOBAL_DAY`          |
| Pedidos por IP no site       | 20 em 10 minutos | (BFF do site)                 |
| Tentativas por código        | 5                |                               |

Os alarmes chamam-se `otp-global-limit` (por hora) e `otp-daily-cap` (por dia).
O código nunca é escrito nos registos e o número aparece só pelos três últimos
dígitos.

## 4. O que só o Teofilo pode fazer (na consola AWS)

O Claude não altera recursos AWS. Antes do lançamento público:

1. **Bootstrap:** aplicar `infra/terraform/bootstrap` (o papel de deploy passa a
   poder criar `cognito-idp` e `budgets`).
2. **Terraform apply** do staging e depois da produção (pelo workflow).
3. **Sair da _sandbox_ de SMS** em af-south-1: consola _AWS End User Messaging
   SMS_ → pedido de acesso de produção. Enquanto estiver na _sandbox_, só os
   números verificados recebem SMS.
4. **Permitir Moçambique** (país de destino +258) nas definições de SMS e, se
   pedido, registar o remetente.
5. **Ver o preço por SMS para Moçambique** na tabela de preços do _End User
   Messaging SMS_ e anotá-lo aqui.
6. **Subir o limite mensal de gasto de SMS** (começa em 1 USD): pedido de
   aumento de quota; depois pôr `sms_monthly_spend_limit_usd` no Terraform.
7. **Staging:** para testar SMS reais, `cognito_sms = true`; para continuar com
   o código no ecrã, deixar `false`.

## 5. Privacidade

O número de telemóvel de quem pede o código passa a ser tratado pela AWS
(Cognito e End User Messaging) em af-south-1. Acrescente-o à Política de
Privacidade e ao dossier do INTIC antes de ligar em produção. A Meta (WhatsApp)
deixa de receber números para códigos; continua a recebê-los para alertas.
