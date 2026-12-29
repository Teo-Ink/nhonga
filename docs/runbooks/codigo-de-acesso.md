# Código de acesso por WhatsApp e SMS (AUTH-12)

Quem entra com o número de telemóvel recebe um código de 6 dígitos. O Nhonga
envia-o **primeiro pelo WhatsApp** e, se a pessoa pedir ou o WhatsApp recusar,
**por SMS**. Enquanto nada disto estiver configurado, o ambiente de testes
mostra o código no ecrã e só aceita os números da equipa.

| Canal    | Custo por código (aprox.)                        | O que é preciso                                   |
| -------- | ------------------------------------------------ | ------------------------------------------------- |
| WhatsApp | 0,004 USD (tabela da Meta, "Rest of Africa")     | Conta WhatsApp Business, número, modelo aprovado  |
| SMS      | 0,04 a 0,25 USD, conforme fornecedor e operadora | Conta num agregador, remetente "Nhonga" registado |

Os preços mudam; confirme na tabela da Meta e na do fornecedor antes de contar
com eles.

**Decisão de 20 Dez 2026 (AUTH-13):** o lançamento usa só o WhatsApp. Sem contrato
de SMS, a página de entrada não mostra o botão «SMS» e, se o WhatsApp recusar o
número, a pessoa é convidada a entrar com Google ou Facebook. Quando houver um
fornecedor de SMS, basta configurá-lo (secção 2): o botão volta sozinho.

**Decisão de 27 Dez 2026 (AUTH-14):** os códigos saem por SMS com a **MozeSMS**
(cerca de 1,35 MT por SMS). O WhatsApp fica para mais tarde e deixa de ser
preciso para o lançamento.

- O crédito é pré-pago: **sem saldo ninguém entra com o número**. Abaixo de
  200 MT toca o alarme `sms-low-balance`.
- Só chega a números moçambicanos. Os outros entram com Google ou Facebook.
- **Remetente: «TCCS»**, o nome da empresa para todas as plataformas (decisão do
  dono, 29 Dez 2026). O texto começa sempre por «Nhonga:», para a pessoa saber
  de onde vem o código. Se a MozeSMS recusar «TCCS» por falta de aprovação, o SMS
  sai como «ESHOP» (`SMS_SENDER_FALLBACK`), para a entrada nunca parar. Nos
  registos, `sms_sender_refused` diz que isso aconteceu.
- Para poupar, o texto vai sem acentos e os alertas de pesquisa só usam SMS se a
  notificação da app não chegar.

## Preenchimento automático (AUTH-15)

| Onde                    | O que acontece quando o SMS chega                    |
| ----------------------- | ---------------------------------------------------- |
| App Android             | O código preenche-se e entra sem tocar em nada       |
| App Android, sem marca  | O Android pergunta se a app pode ler o SMS: um toque |
| App iPhone              | O teclado sugere o código: um toque (regra da Apple) |
| Site no Chrome, Android | O Chrome pergunta se pode usar o código: um toque    |
| Site no iPhone          | O teclado sugere o código: um toque                  |

A app não pede autorização para ler mensagens. Precisa de uma versão nova na
loja, porque o módulo `apps/mobile/modules/sms-code` é nativo.

A «marca» são 11 caracteres calculados a partir da assinatura da app, e vai na
última linha do SMS. A API só usa as marcas escritas em `OTP_APP_HASHES`
(separadas por vírgulas). Com uma marca qualquer, uma app maliciosa no mesmo
telemóvel podia receber o código em silêncio.

Para activar depois de instalar uma versão nova:

1. Pedir um código na app. A API regista `otp_app_hash_unknown hash=…`.
2. Confirmar que é a nossa: na Play Console, em **Assinatura de apps**,
   descarregar `deployment_cert.der` e calcular a marca pelo
   [guia da Google](https://developers.google.com/identity/sms-retriever/verify).
   O registo sozinho não chega, porque qualquer pessoa pode enviar uma marca.
3. Acrescentar a marca a `OTP_APP_HASHES` no serviço da API, em
   `infra/terraform/envs/staging/main.tf` e `production/main.tf`.

A versão da loja e a de testes têm assinaturas diferentes, por isso têm marcas
diferentes.

## 1. WhatsApp

Feito por si, na Meta (o Claude não entra em contas por si):

1. Em business.facebook.com, no portfólio usado para o login com Facebook,
   crie uma **conta WhatsApp Business** e associe um **número de telefone que
   não esteja em uso na app WhatsApp** (pode ser um número novo da empresa).
2. No Gestor do WhatsApp, crie um **modelo** com:
   - Categoria: **Autenticação**
   - Nome: `codigo_de_acesso`
   - Idioma: **Português (PT)** (`pt_PT`)
   - Botão: **Copiar código**
   - Opcional: aviso de segurança e validade de 10 minutos
     Aguarde a aprovação (costuma ser rápida para modelos de autenticação).
3. Crie um **utilizador de sistema** com acesso à conta WhatsApp e gere um
   **token permanente** com as permissões `whatsapp_business_messaging` e
   `whatsapp_business_management`.
4. Copie o **ID do número de telefone** (não é o número; é um identificador
   numérico mostrado na configuração da API).

Depois, no seu terminal (cmd, aspas duplas), para o staging:

```
aws secretsmanager put-secret-value --region af-south-1 --secret-id "nhonga-staging/WHATSAPP_PHONE_NUMBER_ID" --secret-string "O_ID_DO_NUMERO"
aws secretsmanager put-secret-value --region af-south-1 --secret-id "nhonga-staging/WHATSAPP_ACCESS_TOKEN" --secret-string "O_TOKEN"
aws ecs update-service --region af-south-1 --cluster nhonga-staging --service api --force-new-deployment
```

Não cole o token no chat. Os dois segredos só existem depois do primeiro
`terraform apply` que os cria (o merge deste trabalho faz isso).

Se o modelo tiver outro nome ou idioma, defina as variáveis de ambiente
`WHATSAPP_OTP_TEMPLATE` e `WHATSAPP_OTP_LANGUAGE` no serviço da API.

### Como confirmar

- `GET https://api-staging.nhonga.co.mz/v1/auth/otp/channels` devolve
  `{"channels":["whatsapp","sms"]}`.
- Em `/entrar` o botão passa a dizer "Receber código no WhatsApp".
- Nos registos da API aparece `otp_sent channel=whatsapp`; uma recusa aparece
  como `whatsapp_otp_failed status=… code=…` (o código é o da Meta).

### Limites a conhecer

- A Meta aceita a mensagem mesmo que o número não tenha WhatsApp; a falha chega
  mais tarde. Por isso a página mostra sempre "Não chegou? Receber por SMS".
- Uma conta nova começa com um limite diário de destinatários, que sobe com o
  uso e com a verificação do negócio.

## 2. SMS

1. Abra conta num agregador com rotas para a Vodacom, a Movitel e a Tmcel.
2. Peça o registo do remetente alfanumérico **TCCS**. As operadoras pedem a
   licença da empresa e demoram cerca de duas semanas.
3. Guarde as credenciais no Secrets Manager e escolha o adaptador:

| Fornecedor | `SMS_PROVIDER` | `SMS_GATEWAY_TOKEN`         | `SMS_GATEWAY_URL`          |
| ---------- | -------------- | --------------------------- | -------------------------- |
| MozeSMS    | `mozesms`      | `apiKey:apiSecret`          | não é preciso              |
| BudgetSMS  | `budgetsms`    | `utilizador:userid:handle`  | não é preciso              |
| Outro      | `generic`      | token (enviado como Bearer) | endereço que aceita o POST |

O adaptador `generic` envia `POST` com `{ "to", "message", "from" }` em JSON. Se
o fornecedor escolhido usar outro formato (por exemplo a eSMS Africa, cuja
documentação da API não estava pública quando isto foi escrito), é preciso um
adaptador próprio: peça-o com a documentação do fornecedor.

Em produção o SMS tem de estar ligado (`SMS_MODE=live`); a API recusa arrancar
sem o token. No staging o SMS continua simulado até se mudar `SMS_MODE`.

## 3. Proteções que já existem

- 60 segundos entre dois códigos para o mesmo número; 5 por janela de 10
  minutos e 10 por dia por número; 500 por hora no total (alarme
  `otp_global_limit_reached`).
- 20 pedidos por IP em 10 minutos no site.
- O código nunca é escrito nos registos, e o número aparece só pelos três
  últimos dígitos.

## 4. Privacidade

Ao ligar o WhatsApp, a Meta passa a tratar o número de telemóvel de quem pede o
código; ao ligar o SMS, o agregador também. Acrescente os dois à Política de
Privacidade e ao dossier do INTIC antes de ligar em produção.
