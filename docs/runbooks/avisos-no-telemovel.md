# Avisos no telemóvel (notificações da app)

O servidor entrega os avisos à Expo, e a Expo entrega-os à Google (Android) ou à
Apple (iPhone). O código está pronto. Em Android falta a ligação à Google:
sem ela, a app não recebe identificador e nenhum aviso chega.

## Ligar o Android (uma vez, pelo titular)

1. Em <https://console.firebase.google.com>, criar o projecto «Nhonga».
2. Acrescentar uma app Android com o nome de pacote `mz.co.nhonga.app`.
3. Descarregar `google-services.json`. Este ficheiro identifica a app e não é
   uma palavra-passe.
4. Em **Definições > Contas de serviço**, escolher **Gerar nova chave privada**.
   Este segundo ficheiro **é secreto**: nunca vai para o Git nem para o chat.
5. Em <https://expo.dev>, no projecto Nhonga, abrir **Credentials > Android**,
   escolher `mz.co.nhonga.app` e, em **FCM V1 service account key**, carregar o
   ficheiro secreto. Depois apagar a cópia do computador.
6. Entregar só o `google-services.json` a quem trata do código. Falta então
   acrescentar `googleServicesFile` ao `app.json` e fazer uma nova versão da app.

Se a chave de API no `google-services.json` for restringida, tem de permitir a
«FCM Registration API» e a «Firebase Installations API».

Fonte: <https://docs.expo.dev/push-notifications/fcm-credentials/>

## Confirmar

1. Instalar a versão nova, entrar e aceitar os avisos.
2. De outra conta, enviar uma mensagem a uma loja dessa pessoa.
3. O aviso «Nova mensagem» aparece sem o texto da mensagem; tocar abre a conversa.

Nos registos da API, `Expo push ticket …` indica um aviso recusado e a razão.
Um telemóvel onde a app foi removida é esquecido sem intervenção.
