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

1. Confirmar que a conta é **de empresa**: a PaySuite só dá acesso à API a
   contas de empresa.
2. Em Settings → API Access, criar e copiar o **token da API**.
3. Copiar o **segredo do webhook**.
4. Confirmar que M-Pesa e e-Mola estão activos na conta.

Não é preciso registar o endereço do webhook no painel: o Nhonga envia-o em
cada pedido de pagamento (`webhook_url`).

## Pôr os valores e ligar

Fazer duplo clique em `paysuite-ligar.cmd`. O guião pede o token e o segredo
(não aparecem no ecrã nem ficam em ficheiros), confirma o token junto da
PaySuite, guarda os dois valores no staging e na produção e envia a alteração
que liga a PaySuite no staging.

À mão, num terminal (nunca num ficheiro nem num chat):

```bash
ENV=staging   # ou production
aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-$ENV/PAYSUITE_API_TOKEN      --secret-string '<token>'
aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-$ENV/PAYSUITE_WEBHOOK_SECRET --secret-string '<segredo do webhook>'
```

- **Produção** usa a PaySuite (`CHECKOUT_PRIMARY = "paysuite"`).
- **Staging** usa a PaySuite desde 17 de Dezembro de 2026
  (`checkout_primary = "paysuite"`). A PaySuite não tem ambiente de testes
  documentado: no staging o dinheiro é **real**. Testar com 10 MT.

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
