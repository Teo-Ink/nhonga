# Entrar com Google ou Facebook (AUTH-10)

Além do número de telefone, uma pessoa pode entrar ou registar-se com a conta
Google ou Facebook. Os botões só aparecem para os fornecedores configurados.

## Regras

- Uma conta Google/Facebook corresponde a uma conta Nhonga, pelo identificador
  que o fornecedor dá à pessoa (nunca pelo e-mail).
- Uma conta Google/Facebook desconhecida abre sempre uma conta Nhonga **nova**.
  Para usar a mesma conta com o telefone e com o Google, a pessoa liga-os em
  Conta → Privacidade e conta → Formas de entrar.
- **Desde 20 Dez 2026 toda a conta tem número confirmado** (ver
  `codigo-de-acesso.md`). Na primeira entrada com Google, Facebook ou Apple a
  pessoa confirma o número por SMS antes de poder usar a conta (a API responde
  `phone_required` a tudo o resto). Se esse número já tiver conta Nhonga, o
  Google/Facebook/Apple fica ligado a essa conta e a conta vazia acabada de
  abrir é fechada. Contas antigas só com Google/Facebook confirmam o número na
  próxima entrada; nada é apagado.
- Não se pode desligar a única forma de entrar numa conta.
- Não guardamos nenhum token do Google ou do Facebook, só o identificador e o
  e-mail.

## Configurar (uma vez por ambiente)

O endereço de retorno é fixo:

| Ambiente | Endereços de retorno (redirect URIs)                                                   |
| -------- | -------------------------------------------------------------------------------------- |
| Staging  | `https://staging.nhonga.co.mz/api/auth/social/google/callback` e `…/facebook/callback` |
| Produção | `https://nhonga.co.mz/api/auth/social/google/callback` e `…/facebook/callback`         |

### Google

1. Em <https://console.cloud.google.com/>: criar um projecto, depois
   "APIs & Services" → "OAuth consent screen" (tipo External; nome Nhonga;
   e-mail de apoio; domínio `nhonga.co.mz`; ligações para `/privacidade` e
   `/termos`). Âmbitos: `openid`, `email`, `profile` (não exigem verificação).
2. "Credentials" → "Create credentials" → "OAuth client ID" → tipo
   "Web application". Em "Authorized redirect URIs" pôr o endereço de retorno
   do ambiente.
3. Guardar o Client ID e o Client secret nos segredos:

   ```
   aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-<env>/GOOGLE_CLIENT_ID --secret-string "<client id>"
   aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-<env>/GOOGLE_CLIENT_SECRET --secret-string "<client secret>"
   ```

4. Publicar o ecrã de consentimento ("Publish app"). Em modo de teste só
   entram as contas listadas como testadores.

### Facebook

1. Em <https://developers.facebook.com/>: criar uma app (caso de uso
   "Authenticate and request data from users with Facebook Login").
2. Em "Facebook Login" → "Settings" → "Valid OAuth Redirect URIs" pôr o
   endereço de retorno do ambiente. Em "App settings" → "Basic" preencher o
   domínio, o URL da política de privacidade e o URL de eliminação de dados
   (`https://nhonga.co.mz/conta/privacidade`).
3. Guardar o App ID e o App secret:

   ```
   aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-<env>/FACEBOOK_APP_ID --secret-string "<app id>"
   aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-<env>/FACEBOOK_APP_SECRET --secret-string "<app secret>"
   ```

4. Pedir "Advanced access" para `email` e `public_profile` e passar a app a
   "Live". Em modo de desenvolvimento só entram os administradores e
   testadores da app.

### Activar

Reiniciar a API para ler os segredos:

```
aws ecs update-service --region af-south-1 --cluster nhonga-<env> --service api --force-new-deployment
```

Confirmar: `https://api-<env>…/v1/auth/social/providers` devolve
`{"providers":["google","facebook"]}` e os botões aparecem em `/entrar`.

### Entrar com a Apple (só na app do iPhone)

A App Store exige "Entrar com a Apple" quando a app oferece Google ou Facebook
(regra 4.8). Na app do iPhone, Google e Facebook só aparecem ao lado do botão
da Apple.

Feito por si, no Apple Developer (o Claude não entra em contas por si):

1. Em _Certificates, Identifiers & Profiles_ → _Identifiers_ → `mz.co.nhonga.app`,
   active a capacidade **Sign in with Apple**.
2. Gere um novo _build_ com EAS (a app já declara `usesAppleSignIn`); o EAS
   atualiza o perfil de aprovisionamento.
3. Ponha o identificador da app no segredo da API:

```
aws secretsmanager put-secret-value --region af-south-1 --secret-id "nhonga-<env>/APPLE_CLIENT_IDS" --secret-string "mz.co.nhonga.app"
```

Não é precisa chave privada da Apple: a app envia o _identity token_ da Apple
e a API confere a assinatura com as chaves públicas da Apple
(`https://appleid.apple.com/auth/keys`), o destinatário (`mz.co.nhonga.app`),
a validade e o _nonce_. Só se um dia se quiser a Apple no site é que é preciso
um _Services ID_ e uma chave.

Confirmar: `…/v1/auth/social/providers` devolve `"apple": true`.

## Diagnóstico

No registo da API, contexto `SocialAuth`:

| Mensagem                             | Causa provável                                               |
| ------------------------------------ | ------------------------------------------------------------ |
| `provider_rejected … invalid_grant`  | Endereço de retorno diferente do registado no fornecedor     |
| `provider_rejected … invalid_client` | Client secret errado                                         |
| `invalid_identity`                   | Resposta que não é para esta app (não deve acontecer)        |
| `provider_unavailable`               | O fornecedor não respondeu; a pessoa pode entrar pelo número |

O visitante volta sempre a `/entrar` com uma mensagem genérica; o motivo
exacto fica só no registo.
