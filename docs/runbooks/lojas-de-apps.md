# Lojas de apps — pacote para publicar (AUD-06)

Tudo o que a App Store (Apple) e o Google Play pedem, pronto a copiar. Os
passos de build estão em `app-publicar.md` e `google-play-teste.md`.

Identificador da app nas duas lojas: `mz.co.nhonga.app`.

## Ligações que as lojas pedem

| Campo                           | Valor                                         |
| ------------------------------- | --------------------------------------------- |
| Política de privacidade         | https://nhonga.co.mz/privacidade              |
| Termos de uso                   | https://nhonga.co.mz/termos                   |
| Eliminar a conta (Google exige) | https://nhonga.co.mz/eliminar-conta           |
| Suporte / contacto              | https://nhonga.co.mz/ajuda                    |
| Email de contacto               | ceo@tcconsultoria.co.mz                       |
| Categoria                       | Compras (Apple) · Compras (Google)            |
| Preço                           | Grátis, com compras fora da loja (ver abaixo) |

Antes de enviar, os Termos e a Privacidade têm de estar sem o aviso de
rascunho (NUIT, morada e revisão do advogado).

## Ficha da loja — português

**Nome (até 30 caracteres):** Nhonga — Compre e venda

**Subtítulo Apple (até 30):** Anúncios grátis em Moçambique

**Descrição curta Google (até 80):** Compre e venda em Moçambique: carros, casas, telemóveis. Publicar é grátis.

**Palavras-chave Apple (até 100, separadas por vírgulas):**
anúncios,classificados,vender,comprar,carros,casas,arrendar,telemóveis,Maputo,Moçambique,M-Pesa

**Descrição (até 4 000):**

> O Nhonga é o mercado online de Moçambique. Publique o que quer vender em
> menos de um minuto e fale directamente com quem compra.
>
> • Publicar é grátis: carros, casas e quartos para arrendar, telemóveis,
> electrónica, móveis, emprego e serviços.
> • Contacto directo: WhatsApp, chamada ou mensagens dentro da app.
> • Perto de mim: veja primeiro o que está na sua província.
> • Alertas: diga o que procura e avisamos quando aparecer.
> • Mais segurança: vendedores verificados, avisos contra burlas e denúncia
> de anúncios suspeitos.
> • Poupar dados: imagens mais leves para quem tem pouco saldo.
> • Para lojas: importe o catálogo de uma vez, destaque anúncios e veja
> quantas pessoas viram e contactaram.
> • Pagamentos com M-Pesa e e-Mola para destaques e planos.
>
> Em português e inglês.

**Novidades desta versão:** Primeira versão do Nhonga.

## Store listing — English

**Name:** Nhonga — Buy and sell

**Apple subtitle:** Free classifieds in Mozambique

**Google short description:** Buy and sell in Mozambique: cars, homes, phones. Listing is free.

**Description:**

> Nhonga is Mozambique's online marketplace. List what you want to sell in
> under a minute and talk directly to buyers.
>
> • Listing is free: cars, homes and rooms to rent, phones, electronics,
> furniture, jobs and services.
> • Direct contact: WhatsApp, a call or in-app messages.
> • Near me: see what is in your province first.
> • Alerts: tell us what you are looking for and we let you know when it appears.
> • Safer trading: verified sellers, scam warnings and reporting of suspicious listings.
> • Data saver: lighter images for people on small data plans.
> • For shops: import your catalogue in one go, promote listings and see how
> many people viewed and contacted you.
> • M-Pesa and e-Mola payments for promotions and plans.
>
> In Portuguese and English.

## Compras dentro da app

Destaques, planos Pro e carregamentos da carteira são **serviços de
publicidade para vendedores**, pagos por M-Pesa ou e-Mola fora da loja.

- **Apple:** a regra 3.1.1 obriga a usar a compra dentro da app para bens
  digitais. Na versão iOS, os botões de pagamento ficam escondidos e o
  vendedor compra pelo site (`lib/store-rules` na app). Dizer isto nas notas
  para o revisor.
- **Google:** pagamentos por serviços usados fora da app são permitidos, mas
  confirmar na consola, em «Pagamentos», que a declaração diz «não usa
  faturação do Google Play».

## Conta de teste para os revisores

No ecrã de entrada o revisor tem de assinalar a caixa «Aceito que os meus dados
sejam tratados fora de Moçambique» antes de pedir o código (LEGAL-01). Diga-o nas
instruções de acesso da Play Console e da App Store.

Os revisores entram com um número e um código fixos, que só funcionam para
esse número:

1. Escolher um número que não seja de ninguém, por exemplo `841234567`, e
   um código de 6 dígitos **ao acaso**. A API recusa `123456` e códigos com
   os dígitos todos iguais: com um desses, a entrada do revisor fica
   desligada sem aviso.
2. Pôr o segredo `STORE_REVIEW_LOGIN` no ambiente que a build usa
   (`segredos.md`), no formato `841234567:<código>`. No staging, o script
   `store-review-login.cmd` faz isto: gera o código, reinicia a API,
   confirma a entrada e grava o texto para o revisor no Ambiente de Trabalho.
3. Nas notas para o revisor (Apple: «App Review Information»; Google:
   «Acesso à app»):

> Sign in with phone number 84 123 4567 and code <código>. No SMS is sent for
> this test number. Seller payments (promotions) are made on the website with
> mobile money and are not shown on iOS.

Tirar o segredo depois da aprovação, se não houver mais revisões.

## Apple — App Privacy (rótulos de privacidade)

«Recolhe dados?» → **Sim**. Nenhum dado é usado para **rastreamento**.

| Tipo de dado (Apple)                                   | Recolhido | Ligado à pessoa | Para quê                                                       |
| ------------------------------------------------------ | --------- | --------------- | -------------------------------------------------------------- |
| Contact Info → Phone Number                            | Sim       | Sim             | App functionality (conta)                                      |
| Contact Info → Name                                    | Sim       | Sim             | App functionality (perfil, loja)                               |
| User Content → Photos                                  | Sim       | Sim             | App functionality (anúncios)                                   |
| User Content → Other (anúncios, mensagens, avaliações) | Sim       | Sim             | App functionality                                              |
| Purchases → Purchase History                           | Sim       | Sim             | App functionality (carteira)                                   |
| Identifiers → Device ID (notificações)                 | Sim       | Sim             | App functionality                                              |
| Diagnostics → Crash Data                               | Sim       | Não             | App functionality (erros)                                      |
| Location → Coarse Location                             | **Não**   | —               | Usada só no telemóvel para escolher a província; não é enviada |

No iPhone não há início de sessão com Google ou Facebook.

## Google Play — endereços enquanto a produção está em pausa

Até ao lançamento, `nhonga.co.mz` mostra a página «brevemente». Na Play
Console, a Privacidade, os Termos e «Eliminar a conta» apontam para o
staging (`https://staging.nhonga.co.mz/privacidade`, `/termos`,
`/eliminar-conta`). **No dia do lançamento, trocar os três para
`https://nhonga.co.mz/...`** (Política de privacidade; Segurança dos dados;
Definições da loja).

## Google Play — classificação de conteúdo

- Categoria: «Todos os outros tipos de aplicações».
- Partilha de conteúdos dos utilizadores: **Sim**; bloquear: **Sim**;
  denunciar: **Sim**; moderação de conversas: **Sim** desde a AUD-14
  (denúncia de mensagens, filtro contra burlas e remoção pela equipa).
  A 14 Dez foi declarado «Não»: refazer o questionário depois de a AUD-14
  estar em produção. Interações só com amigos convidados: **Não**.
- Conteúdo online: **Sim**. Violência, sexualidade, substâncias controladas,
  jogos de azar: **Não** (proibidos nos Termos).

## Google Play — Segurança dos dados

- Os dados são encriptados em trânsito: **Sim** (HTTPS em todo o lado).
- Pode pedir a eliminação dos dados: **Sim** →
  https://nhonga.co.mz/eliminar-conta
- Partilha com terceiros: **Não** (os fornecedores tratam dados em nome do
  Nhonga, o que a Google não conta como partilha).

| Categoria (Google)                                       | Recolhido | Obrigatório                  | Finalidade                            |
| -------------------------------------------------------- | --------- | ---------------------------- | ------------------------------------- |
| Informações pessoais → Número de telefone                | Sim       | Sim                          | Funcionalidade, gestão da conta       |
| Informações pessoais → Nome                              | Sim       | Não                          | Funcionalidade                        |
| Informações pessoais → Email                             | Sim       | Não (só com Google/Facebook) | Gestão da conta                       |
| Fotos e vídeos → Fotos                                   | Sim       | Não                          | Funcionalidade                        |
| Mensagens → Outras mensagens na app                      | Sim       | Não                          | Funcionalidade                        |
| Informações financeiras → Histórico de compras           | Sim       | Não                          | Funcionalidade                        |
| Informações e desempenho da app → Registos de falhas     | Sim       | Não                          | Análise (erros)                       |
| Dispositivo ou outros IDs                                | Sim       | Não                          | Funcionalidade (notificações)         |
| Atividade na app → Outro conteúdo gerado pelo utilizador | Sim       | Não                          | Funcionalidade (anúncios, avaliações) |
| Localização aproximada                                   | **Não**   | —                            | Usada só no aparelho                  |

## Classificação etária

Responder às perguntas conforme a app; a loja calcula a idade a partir das
respostas:

- sem violência, conteúdo sexual, drogas, linguagem imprópria nem jogos de
  azar (publicidade de apostas fica fora até haver parecer jurídico);
- **há** conteúdo criado pelos utilizadores (anúncios, fotografias,
  mensagens), moderado e com botão de denúncia;
- **há** comunicação entre utilizadores (mensagens na app);
- a localização aproximada é usada só no aparelho, não é partilhada.

## Capturas de ecrã

| Loja   | Tamanho                                 | Quantas |
| ------ | --------------------------------------- | ------- |
| Apple  | 1290 × 2796 (iPhone 6,9") — obrigatório | 3 a 10  |
| Google | 1080 × 1920 ou maior, 9:16              | 2 a 8   |

Sugestão de ecrãs, pela ordem: página inicial; pesquisa «toyota»; página de
um anúncio com os botões de contacto; publicar (fotografias e preço com a
ajuda no preço); mensagens com o aviso contra burlas; conta com a loja
verificada. Tirar no telemóvel de teste, com anúncios verdadeiros das lojas
fundadoras (os de demonstração usam fotografias de terceiros).

## A app no dia do lançamento (AUD-27)

A app que está em teste nas lojas (perfil `store`) fala com o staging. A que o
público instala tem de ser **outra versão**, feita com o perfil `production`.

Uma actualização pelo ar não chega: na primeira abertura, a app usa o código
que veio na instalação e só depois descarrega o novo. Com a versão de teste,
cada pessoa nova abriria primeiro o staging.

| Até quando     | O que se faz                                                                | Quem             |
| -------------- | --------------------------------------------------------------------------- | ---------------- |
| 8 de Janeiro   | 12 pessoas aceites no teste fechado do Google Play (14 dias seguidos)       | Dono             |
| 31 de Dezembro | Staging sempre ligado: testadores e revisores abrem a app                   | Código           |
| 15 de Janeiro  | Primeiro envio à Apple, com a publicação em «manual»                        | Dono             |
| 22 de Janeiro  | Pedir acesso à produção no Google Play (a resposta pode levar 7 dias)       | Dono             |
| 23 de Janeiro  | Ligar a produção e confirmar com `node scripts/smoke.mjs`                   | Dono aprova      |
| 23 de Janeiro  | Build `production` para Android e iOS, e envio às duas lojas                | Script           |
| 23 de Janeiro  | `app-producao.cmd`: passa os telemóveis dos testadores para a produção      | Dono escreve SIM |
| 30 de Janeiro  | Publicar nas duas lojas; pôr os endereços na página de entrada (ver abaixo) | Dono             |

O prazo dos 12 testadores só existe para contas de programador **pessoais**
criadas depois de 13 de Novembro de 2023; uma conta de empresa não o tem.

Se uma loja atrasar, o lançamento faz-se na mesma no site, que diz «em breve»
para essa loja.

## Actualizar os telemóveis dos testadores

`app-update.cmd` manda o código do `main` para dois canais: `preview` (o APK
de testes) e `store` (a app instalada pelo Google Play). Até 26 de Dezembro só
ia para o primeiro, e quem instalasse pelo Google Play ficava com o código de
14 de Dezembro (AUD-52).

As actualizações pelo ar levam só JavaScript. Uma biblioteca nativa nova pede
um build novo e outro número em `version` no `app.json`.

## Depois de publicar: ligar as apps na página de entrada

A página de entrada do site anuncia as apps. Enquanto não estão nas lojas
diz «Android: em breve» e «iPhone: em breve». Quando cada uma for publicada,
pôr o endereço em `infra/terraform/envs/production/terraform.tfvars` (ou na
variável do workflow) e aplicar:

```hcl
play_store_url = "https://play.google.com/store/apps/details?id=mz.co.nhonga.app"
app_store_url  = "https://apps.apple.com/app/id<número da app>"
```

Com o endereço posto, aparece o emblema oficial dessa loja (ficheiros em
`apps/web/public/brand/stores`, que não se alteram), com a ligação. Só são
aceites endereços dessas duas lojas; qualquer outro é ignorado e a
página continua a dizer «em breve».
