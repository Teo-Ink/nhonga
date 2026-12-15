# Aviso de mensagem nova por WhatsApp (MSG-WA)

Quando alguém escreve numa conversa do Nhonga, a outra pessoa pode receber um
aviso no **WhatsApp**, com um botão que abre a conversa. A conversa continua
no Nhonga, com denúncia e filtro contra burlas.

Usa a mesma conta WhatsApp Business do código de acesso e dos alertas
(`WHATSAPP_PHONE_NUMBER_ID` e `WHATSAPP_ACCESS_TOKEN`). Não há segredos novos.

## Regras

- **Só para quem pede.** Desligado por omissão. A pessoa liga-o na conversa
  (cartão «Saiba logo quando lhe responderem») ou em Conta → Notificações.
- **No máximo um aviso por hora**, por conversa e por lado.
- **Nenhum aviso** enquanto a pessoa tem a conversa aberta (leu há menos de
  2 minutos).
- **O texto da mensagem não vai para a Meta.** Vai o nome de quem escreveu e
  o título do anúncio (ou o nome da loja).
- Se o WhatsApp falhar, a mensagem fica no Nhonga como sempre; nada mais muda.

## O que o dono tem de fazer (uma vez)

No Meta Business Manager → WhatsApp Manager → Modelos de mensagem → Criar:

| Campo     | Valor                                                                              |
| --------- | ---------------------------------------------------------------------------------- |
| Categoria | **Utilidade** (Utility)                                                            |
| Nome      | `nova_mensagem`                                                                    |
| Idioma    | Português (Portugal) — `pt_PT`                                                     |
| Corpo     | `Nova mensagem no Nhonga: {{1}} escreveu-lhe sobre «{{2}}». Responda na conversa.` |
| Botão     | Tipo «Visitar site», texto `Responder`, URL dinâmico `https://nhonga.co.mz/{{1}}`  |

Exemplos pedidos pela Meta: `{{1}}` = `Loja Central`, `{{2}}` = `Toyota Runx
2008`; botão `mensagens/123`.

Até o modelo ser aprovado, a Meta recusa o envio e nada mais acontece: o
aviso dentro do Nhonga continua a funcionar.

O botão abre sempre `nhonga.co.mz`. No staging o WhatsApp não está ligado,
por isso não saem avisos de lá.

## Custo

A Meta cobra cada aviso entregue como mensagem de **utilidade**. A 1 de
Outubro de 2026, o grupo «Resto de África» pagava 0,0040 USD por mensagem
(10 000 avisos ≈ 40 USD). A tabela muda a 1 de Janeiro, Abril, Julho e
Outubro: confirmar na página de preços da WhatsApp Business Platform, da
Meta, antes de fazer contas.

## Desligar

`WHATSAPP_MESSAGE_TEMPLATE=off` desliga os avisos (o cartão e o interruptor
deixam de aparecer). Outro nome de modelo também pode ser dado nessa variável.

## Verificar

Nos registos da API, um envio recusado aparece como
`whatsapp_message_failed status=… code=…` (o número só com os últimos 3
dígitos; sem nomes nem títulos). O código `132001` quer dizer «modelo não
existe ou não aprovado».
