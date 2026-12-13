# PaySuite — meio de pagamento (PAY-12)

A PaySuite recebe os pagamentos por **M-Pesa e e-Mola**. Substitui a PawaPay,
cuja conta não tem e-Mola activo. O código já estava pronto
(`apps/api/src/modules/checkout/gateways/paysuite.gateway.ts`); só mudam as
definições dos servidores.

## Como funciona

1. O vendedor escolhe o montante e M-Pesa ou e-Mola no Nhonga.
2. O Nhonga pede o pagamento à PaySuite (`POST /api/v1/payments`) e envia o
   cliente para a página segura da PaySuite.
3. O cliente confirma no telemóvel com o PIN.
4. A PaySuite avisa o Nhonga (webhook com assinatura `X-Signature`). O Nhonga
   confirma sempre o estado junto da PaySuite antes de creditar o saldo.

Documentação: https://paysuite.tech/docs

## O que o dono faz no painel da PaySuite

1. Copiar o **token da API** (Bearer).
2. Copiar o **segredo do webhook**.
3. Registar o webhook:
   - staging: `https://api-staging.nhonga.co.mz/v1/checkout/webhooks/paysuite`
   - produção: `https://api.nhonga.co.mz/v1/checkout/webhooks/paysuite`
4. Confirmar que M-Pesa e e-Mola estão activos na conta.

## Pôr os valores (num terminal, nunca num ficheiro nem num chat)

```bash
ENV=staging   # ou production
aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-$ENV/PAYSUITE_API_TOKEN      --secret-string '<token>'
aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-$ENV/PAYSUITE_WEBHOOK_SECRET --secret-string '<segredo do webhook>'
```

## Ligar

- **Produção** já usa a PaySuite (`CHECKOUT_PRIMARY = "paysuite"`).
- **Staging** continua na sandbox da PawaPay até os valores acima estarem
  postos. Depois, um PR muda `checkout_primary` para `"paysuite"` em
  `infra/terraform/envs/staging/main.tf`, e o Terraform → `staging` aplica.

## Testar em staging

1. Carregar 10 MT com M-Pesa e depois com e-Mola.
2. Confirmar:
   - a página de pagamento é a da PaySuite, não `/pagamento/simulador`;
   - o saldo sobe depois de confirmar no telemóvel;
   - nos registos da API não aparece `webhook paysuite: bad_signature`.
3. Pedir o reembolso de um carregamento (`docs/runbooks/reembolsos.md`).

## Voltar atrás

Mudar `checkout_primary` para `"pawapay"` (staging) ou `CHECKOUT_PRIMARY` para
`"pawapay"` (produção) e aplicar. Pagamentos já feitos pela PaySuite continuam
a ser consultados por ela.
