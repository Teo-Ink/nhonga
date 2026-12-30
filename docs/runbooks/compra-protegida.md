# Compra Protegida (BUY-01)

O comprador paga, o dinheiro fica retido e o vendedor só recebe depois de o
comprador ter o produto. É **opcional**: comprador e vendedor podem sempre
combinar directamente, como antes.

**Estado:** só com dinheiro a fingir, em staging. Não existe modo com dinheiro
real no código, de propósito: ver «Antes de usar dinheiro real».

A compra, a venda e a disputa fazem-se no site e na app. Duas coisas são só no
site: a página de quem recebe, que abre em qualquer telemóvel sem instalar nada,
e a decisão da equipa.

## Como funciona

1. O vendedor verificado activa a opção no anúncio e indica quanto custa o envio
   (portador) na sua província e para outra. Vazio quer dizer que não envia.
2. O comprador escolhe a província, o local e, se quiser, **outra pessoa que
   recebe**. Vê produto, envio e total antes de pagar.
3. O vendedor envia, com pelo menos uma fotografia. Entre províncias, tem de
   indicar o nome e o contacto do portador.
4. Quem recebe confirma de uma de duas formas: dá o código de 6 dígitos ao
   vendedor, ou abre o link que o comprador lhe enviou, tira uma fotografia e
   toca em «Já recebi». Não precisa de conta e não vê o preço.
5. O comprador diz que está tudo bem, ou abre uma disputa.

| Prazo                                  | O que acontece                   |
| -------------------------------------- | -------------------------------- |
| 3 dias sem enviar                      | O comprador recebe tudo de volta |
| 3 dias depois da entrega, sem resposta | O vendedor recebe                |
| 5 dias, se veio de outra província     | O vendedor recebe                |
| 14 dias depois do envio, sem entrega   | Vai para a equipa                |
| Loja suspensa antes de o dinheiro sair | Vai para a equipa                |
| 180 dias depois do fim                 | As fotografias são apagadas      |

Os prazos são verificados pela tarefa `checkout-sweep`, de 5 em 5 minutos.

## Contas

Comissão de 10 %, paga pelo vendedor, **só sobre o produto**. O envio passa
inteiro para o vendedor, que paga ao portador. Uma venda anulada não paga
comissão.

| Exemplo: 1.500 MT + 300 MT de envio | Valor    |
| ----------------------------------- | -------- |
| Comprador paga                      | 1.800 MT |
| Vendedor recebe                     | 1.650 MT |
| Comissão do Nhonga                  | 150 MT   |
| Taxa do parceiro (6 % de 1.800)     | −108 MT  |
| Fica no Nhonga                      | 42 MT    |

A taxa do parceiro incide também sobre o envio. Ainda não está no código, porque
não há dinheiro real.

## Disputas

Em `/equipa`, separador **Disputas** (apoio e finanças). Vêem-se as fotografias e
as versões dos dois lados. A pessoa decide quanto volta para o comprador e
escreve o motivo, que as duas partes lêem. A decisão não pode ser desfeita e fica
no registo da equipa.

### O produto volta para trás (BUY-02)

Decisão do dono, 28 de Dezembro de 2026: quando a falha é do vendedor, é ele que
**paga o portador da devolução**.

1. Antes de decidir, a equipa carrega em **Pedir a devolução do produto**.
2. O vendedor combina e paga o portador. O comprador entrega o produto e não paga.
3. O vendedor confirma que o tem de volta. O dinheiro esteve sempre parado.
4. A equipa decide. Nenhum prazo devolve ou paga sozinho.

Se o vendedor não for buscar o produto, ou não confirmar, a equipa pode devolver o
dinheiro na mesma. O Nhonga não adianta nem cobra o portador: se o comprador o
tiver pago, isso resolve-se entre os dois.

### Prazo e prova da devolução (AUD-78)

- Pedida a devolução, o comprador tem `PROTECTED_RETURN_DAYS` dias (7) para
  entregar o produto ao portador e **registar o envio com uma fotografia**.
- Registado o envio, o vendedor tem os mesmos dias para confirmar que o tem.
- Passado um prazo, a equipa recebe o alerta `ALERT payment_review return_overdue`
  (uma vez por passo), com `step=buyer_did_not_send` ou
  `step=seller_did_not_confirm`. O cartão da disputa mostra o prazo e a prova.
- Nada se decide sozinho: o dinheiro só se mexe pela mão de uma pessoa.

### O tamanho não serve (BUY-04)

Decisão do dono, 28 de Dezembro de 2026: roupa e calçado que não servem **podem ser
devolvidos**, no mesmo prazo, sem uso e com as etiquetas.

- Só na categoria Moda. A compra não mostra o motivo noutras categorias.
- O comprador paga o portador da devolução e recebe o preço do produto. O envio
  inicial não volta. (Quem paga foi proposto pelo Claude; o dono ainda não confirmou.)
- A equipa pede a devolução, espera a confirmação do vendedor e só depois decide.

## Definições (serviço da API)

| Variável                     | Sem valor                            | O que é                                |
| ---------------------------- | ------------------------------------ | -------------------------------------- |
| `PROTECTED_PURCHASE`         | desligada                            | `simulated` liga com dinheiro a fingir |
| `PROTECTED_COMMISSION_BPS`   | `1000`                               | Comissão, em centésimas de por cento   |
| `PROTECTED_MAX_MT`           | `15000`                              | Preço máximo do produto                |
| `PROTECTED_SHIP_DAYS`        | `3`                                  | Dias para enviar                       |
| `PROTECTED_CHECK_DAYS`       | `3`                                  | Dias para verificar                    |
| `PROTECTED_CHECK_DAYS_OTHER` | `5`                                  | O mesmo, entre províncias              |
| `PROTECTED_STUCK_DAYS`       | `14`                                 | Dias até a equipa intervir             |
| `PROTECTED_RETURN_DAYS`      | `7`                                  | Dias de cada passo de uma devolução    |
| `PROTECTED_CATEGORIES`       | `telemoveis,beleza,moda,electronica` | Categorias aceites                     |

Desligar `PROTECTED_PURCHASE` trava **compras novas**. As que já foram pagas
continuam até ao fim: envio, entrega, prazos, disputas e decisão (AUD-80).

### Ligar em muitos anúncios (BUY-05)

A Compra Protegida liga-se anúncio a anúncio. Uma loja com muitos anúncios usa
«Ligar em todos», no painel `/vender`, ou a caixa de escolha ao importar uma
folha. Só entram os anúncios que cumprem as regras; os outros aparecem numa
lista com o motivo (sem local, categoria fora, preço acima do limite, sem stock).

## O que o site promete

«Comprar e vender em segurança» (`/seguranca`), a ajuda e as perguntas frequentes
da app só falam da garantia de devolução quando esta opção está ligada
(`GET /purchases/info`). A garantia é: produto como no anúncio, ou devolução
depois de a equipa confirmar o problema. O Nhonga não garante a qualidade do que
é vendido por fora. O advogado deve rever o texto antes do dinheiro real.

## Antes de usar dinheiro real

- [ ] Resposta escrita do parceiro: pode reter, dividir, pagar aos vendedores e
      devolver? Com que autorização do Banco de Moçambique, taxas e limites?
- [ ] Parecer do advogado: se é precisa licença, o papel do Nhonga nas disputas,
      o texto dos Termos e a protecção do consumidor.
- [ ] Contabilista: a receita é só a comissão? Como fica o IVA?
- [ ] Decidir quem paga a taxa do parceiro numa venda anulada, e a do envio.
- [x] Quem paga o portador na devolução: o vendedor, quando a falha é dele.
- [ ] Termos e Política de Privacidade: dados e número de quem recebe, fotografias
      de prova e prazo de 180 dias.
- [ ] Passar as fotografias da base de dados para uma pasta privada do S3.
- [ ] Ligar o parceiro (pagamento, divisão, devolução), confirmando sempre o
      estado junto dele, e testar com valores pequenos.
- [ ] Rever os textos «Vender grátis» e «sem comissões»: publicar e vender
      directamente é grátis, mas a Compra Protegida tem comissão.
