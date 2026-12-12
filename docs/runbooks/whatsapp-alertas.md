# Alertas de pesquisa por WhatsApp (GROW-10)

Quando surgem anúncios novos para uma pesquisa guardada, o Nhonga avisa
primeiro por **WhatsApp**. Se o WhatsApp falhar (número sem WhatsApp, modelo
ainda não aprovado, Meta em baixo), o aviso vai por **SMS**, como antes.

Usa a mesma conta WhatsApp Business do código de acesso
(`WHATSAPP_PHONE_NUMBER_ID` e `WHATSAPP_ACCESS_TOKEN`, ver
[codigo-de-acesso.md](codigo-de-acesso.md)). Não há segredos novos.

## O que o dono tem de fazer (uma vez)

No Meta Business Manager → WhatsApp Manager → Modelos de mensagem → Criar:

| Campo     | Valor                                                                                |
| --------- | ------------------------------------------------------------------------------------ |
| Categoria | **Utilidade** (Utility)                                                              |
| Nome      | `alerta_pesquisa`                                                                    |
| Idioma    | Português (Portugal) — `pt_PT`                                                       |
| Corpo     | `Há {{1}} anúncio(s) novo(s) para a sua pesquisa «{{2}}» no Nhonga.`                 |
| Botão     | Tipo «Visitar site», texto `Ver anúncios`, URL dinâmico `https://nhonga.co.mz/{{1}}` |

Exemplos pedidos pela Meta: `{{1}}` = `3`, `{{2}}` = `Toyota em Maputo`;
botão `pesquisa?q=toyota`.

A aprovação costuma levar minutos a um dia. Até lá, os alertas continuam a sair
por SMS — não é preciso mudar nada no servidor.

## Desligar

`WHATSAPP_ALERT_TEMPLATE=off` desliga o passo WhatsApp (só SMS). Outro nome
de modelo também pode ser dado nessa variável.

## Verificar

Nos registos da API, um envio recusado aparece como
`whatsapp_alert_failed status=… code=…` (o número aparece só com os últimos
3 dígitos). O código `132001` quer dizer «modelo não existe ou não aprovado».
