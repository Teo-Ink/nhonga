# Pagamentos e SMS reais no staging (OPS-13)

O staging corre, por omissão, com pagamentos e SMS simulados. Este guia liga
cada um ao fornecedor real, para os testar de ponta a ponta antes de a produção
existir. Os dois interruptores estão em `infra/terraform/envs/staging/main.tf`:

| Variável           | Por omissão                      | O que faz quando muda                                         |
| ------------------ | -------------------------------- | ------------------------------------------------------------- |
| `payments_live`    | `false`                          | `true`: o dinheiro entra pela PawaPay; o simulador desaparece |
| `pawapay_base_url` | `https://api.sandbox.pawapay.io` | `https://api.pawapay.io`: dinheiro verdadeiro                 |
| `sms_live`         | `false`                          | `true`: o código de acesso sai por SMS verdadeiro             |
| `sms_provider`     | `generic`                        | `budgetsms` se for esse o fornecedor                          |

A ordem importa: **primeiro o segredo, depois o interruptor.** Com o
interruptor ligado e o segredo ainda com o valor provisório, a API arranca,
mas todos os pagamentos (ou SMS) falham.

Não cole tokens no chat nem num ficheiro do repositório. Os comandos abaixo
correm no seu terminal (cmd, aspas duplas).

## 1. PawaPay

### 1.1 Sandbox (sem dinheiro verdadeiro)

No painel da PawaPay, na conta **sandbox**:

1. **Developers → Callback URLs**, em Deposits e em Refunds:
   `https://api-staging.nhonga.co.mz/v1/checkout/webhooks/pawapay`
2. **Developers → API Security**: ligar os callbacks assinados.
3. **Developers → Create API Token** e guardar o token no segredo:

```
aws secretsmanager put-secret-value --region af-south-1 --secret-id "nhonga-staging/PAWAPAY_API_TOKEN" --secret-string "O_TOKEN_DA_SANDBOX"
```

Depois peça a mudança de `payments_live` para `true` (um PR de uma linha; o
Terraform aplica no merge e reinicia a API).

### 1.2 Teste na sandbox

1. Entrar no staging com um número da equipa e abrir **Vender → Carteira**.
2. Carregar 100 MT por M-Pesa com um dos números de teste da PawaPay para
   Moçambique (a documentação da PawaPay lista os que aprovam e os que falham).
3. Confirmar:
   - a página de pagamento é a da PawaPay, não `/pagamento/simulador`;
   - o saldo sobe 100 MT, uma só vez, mesmo recarregando a página;
   - nos registos da API não aparece `webhook pawapay: bad_signature`.
4. Repetir com um número de teste que falha: o saldo não muda e a página diz
   que o pagamento não foi concluído.
5. Reembolso: `POST /v1/checkout/admin/<id>/refund` com o cabeçalho
   `x-admin-token` (ver `docs/runbooks/reembolsos.md`). O saldo desce 100 MT.

### 1.3 Dinheiro verdadeiro, valor baixo

Só depois de a sandbox passar.

1. Repetir os passos 1 a 3 de 1.1 na conta **de produção** da PawaPay, com o
   mesmo endereço de callback, e guardar o token novo no mesmo segredo.
2. Pedir a mudança de `pawapay_base_url` para `https://api.pawapay.io`.
3. Carregar 20 MT com o seu próprio M-Pesa. Confirmar o pedido no telemóvel,
   o saldo e o movimento no painel da PawaPay.
4. Reembolsar os 20 MT e confirmar que o dinheiro volta ao M-Pesa.
5. Repetir com e-Mola, se estiver activo na conta.
6. No fim, voltar a `payments_live = false` (ou à sandbox), para que o staging
   não fique a aceitar dinheiro verdadeiro.

A conta tem um tecto de 1 000 EUR de volume até à resposta ao pedido de
conformidade. Chega para estes testes.

## 2. Código de acesso

### 2.1 WhatsApp

Não precisa de interruptor: fica activo quando os dois segredos têm valores
reais. Passos em `docs/runbooks/codigo-de-acesso.md`, secção 1.

### 2.2 SMS

1. Conta num agregador com rotas para a Vodacom, a Movitel e a Tmcel, e o
   remetente **Nhonga** registado (cerca de duas semanas).
2. Guardar as credenciais:

```
aws secretsmanager put-secret-value --region af-south-1 --secret-id "nhonga-staging/SMS_GATEWAY_TOKEN" --secret-string "O_TOKEN"
aws secretsmanager put-secret-value --region af-south-1 --secret-id "nhonga-staging/SMS_GATEWAY_URL" --secret-string "https://ENDERECO_DO_FORNECEDOR"
```

Com a BudgetSMS o token tem a forma `utilizador:userid:handle` e o endereço
não é usado (pode ficar o valor provisório).

3. Pedir a mudança de `sms_live` para `true` (e de `sms_provider`, se for a
   BudgetSMS).

### 2.3 Teste

1. Em `/entrar`, pedir o código para um número de cada operadora.
2. Confirmar que chega por WhatsApp; depois "Receber por SMS" e confirmar que
   chega com o remetente Nhonga.
3. Entrar com cada código. Um código usado não serve segunda vez.

**Atenção ao custo.** A lista de números autorizados do staging
(`OTP_DEV_ALLOWLIST`) só protege o SMS simulado. Com SMS verdadeiro, qualquer
pessoa que conheça o endereço do staging pode pedir códigos, e cada um custa
dinheiro. Os limites normais continuam a valer (10 por dia por número, 500 por
hora no total), mas convém voltar a `sms_live = false` quando os testes
acabarem.

## Voltar atrás

Repor `payments_live = false` e/ou `sms_live = false`. Os segredos ficam; não
é preciso apagá-los.
