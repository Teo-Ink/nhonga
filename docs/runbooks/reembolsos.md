# Reembolsos (P2-02)

Um reembolso devolve ao pagador um carregamento ou um pacote pago por M-Pesa
ou e-Mola (PawaPay). Regras:

- **Um reembolso por pagamento, pelo valor total.**
- Se o pagamento foi creditado na carteira, o crédito sai da carteira **na
  mesma operação**. Se o vendedor já o gastou, a API recusa (409): trate o caso
  à mão (acordo com o vendedor) e registe-o.
- Se o pagamento está em **revisão** (valor diferente do pedido), nunca foi
  creditado: só o dinheiro volta.
- Se o gateway recusar, o crédito é reposto (`refund_reversal`) e dispara o
  alarme `*-refund-failed`.
- Se o gateway não responder, o reembolso fica `pending` e o crédito fica
  retido, porque o dinheiro pode já ter saído. Procure o pagamento de novo mais
  tarde: o estado é lido outra vez.
- PaySuite não tem reembolso por API: ver a secção seguinte.

## Pagamentos da PaySuite

**Comece sempre na consola do Nhonga, nunca no painel da PaySuite.** Se o
dinheiro for devolvido só na PaySuite, o vendedor fica com ele e com o saldo.

1. Na consola, **Reembolsar**: o saldo sai da carteira. Se já foi gasto, a
   consola recusa e não se devolve nada.
2. No painel da PaySuite, devolva o valor.
3. Na consola, **Dinheiro devolvido**. Se a PaySuite recusar, escolha **Não foi
   devolvido: repor saldo**.

## Fazer um reembolso

Na consola da equipa, `https://nhonga.co.mz/equipa`, separador
**Pagamentos** (papel Finanças ou Administrador; ver `equipa.md`):

1. Escreva a referência do pagamento (o código no fim do endereço da página
   de pagamento) e escolha **Procurar**. Vê o estado, o valor e o reembolso,
   se houver.
2. Escreva o motivo e escolha **Reembolsar**. O motivo fica guardado com o
   pagamento, e o registo da equipa mostra quem reembolsou.

Reembolso: `pending` (aceite pela PawaPay, em curso), `refunded` (concluído),
`failed` (recusado; crédito reposto). Para actualizar um `pending`, procure o
pagamento de novo. O papel Apoio vê o estado mas não reembolsa.

A política de reembolso (prazos, casos aceites) é decidida pelo dono com o
advogado; este procedimento só executa a decisão.
