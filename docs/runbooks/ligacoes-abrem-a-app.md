# Ligações do site que abrem a app (SITE-03)

Um anúncio partilhado (`https://nhonga.co.mz/produto/...`) ou uma loja
(`/loja/...`) abre a app em quem a tem instalada, e o navegador em quem não tem.

## Como funciona

1. A app declara, em `apps/mobile/app.json`, que trata estes endereços
   (`android.intentFilters` e `ios.associatedDomains`). É uma mudança nativa:
   só chega aos telemóveis com uma versão nova da app nas lojas.
2. O site confirma que a app é sua em dois ficheiros públicos:
   `/.well-known/assetlinks.json` (Android) e
   `/.well-known/apple-app-site-association` (iPhone). Saem de
   `apps/web/lib/app-open.ts`.

Enquanto o ponto 2 não estiver preenchido, os ficheiros respondem 404 e as
ligações continuam a abrir o navegador. Nada parte.

## O que falta preencher

- **Android:** a impressão digital SHA-256 do certificado que assina a app. Está
  na Play Console, em «Testar e lançar» > «Integridade da app» > «Assinatura de
  apps». Não é segredo. Vai para `ANDROID_CERT_SHA256`.
- **iPhone:** o identificador de equipa da conta de programador da Apple (10
  letras e números). Vai para `APPLE_TEAM_ID`.

## Como verificar

- `https://nhonga.co.mz/.well-known/assetlinks.json` responde 200 com o pacote
  `mz.co.nhonga.app`.
- Num Android com a versão nova, tocar numa ligação de anúncio no WhatsApp abre a
  app. O Android verifica o ficheiro ao instalar a app e pode demorar alguns
  minutos.

## Páginas abrangidas

Só as que a app tem: anúncio e loja. Juntar outra obriga a mudar os dois lados
(`APP_PATHS` e `app.json`); um teste falha se ficarem diferentes.
