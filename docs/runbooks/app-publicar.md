# Publicar um anúncio na aplicação (APP-01)

A aplicação Android tem o mesmo formulário de quatro passos do site: fotos, o
que está a vender, preço e local, contacto e publicar. Entra-se pelo separador
**Vender**, pelo botão "Anunciar grátis" do início ou por "Vender no Nhonga"
na conta.

## Como funciona

- **Fotos.** Da câmara ou da galeria, até 8. Cada uma é reduzida no telemóvel
  (lado maior 1600 px, JPEG) antes de ser enviada: algumas centenas de KB por
  foto. A galeria não pede autorização (é o selector do Android); a câmara
  pede.
- **Rascunho.** O texto e as fotos ficam guardados no telemóvel enquanto o
  anúncio não é publicado. Se o Android fechar a aplicação com a câmara aberta
  (acontece em telemóveis com pouca memória), o formulário volta como estava,
  com a foto que se estava a tirar.
- **Entrar.** Só é pedido no último passo, dentro do formulário (número e
  código), sem perder o que foi escrito.
- **Primeiro anúncio.** Quem ainda não tem loja dá-lhe um nome no último
  passo.
- **Limites.** As mensagens do servidor (10 anúncios por dia, limite do plano,
  número por confirmar) aparecem tal como o servidor as escreve.

As regras (o que cada passo exige, o que é enviado, as mensagens de erro)
estão em `apps/mobile/src/lib/listing-form.ts` e têm testes
(`npm test` em `apps/mobile`). O ecrã é `apps/mobile/src/app/publicar.tsx`.

## O que foi verificado e o que falta

Verificado em 7 de Dezembro de 2026, no browser (a aplicação a correr como
página, contra uma API local com o catálogo de demonstração): o percurso
inteiro, da foto ao anúncio publicado. Uma fotografia de 3000 × 2000 px chegou
ao servidor com 1600 × 1067 px.

**Não verificado: num telemóvel Android.** A câmara, o selector de fotos, o
rascunho em ficheiro e o teclado só se vêem num aparelho. É o teste abaixo.

## Testar num telemóvel Android

Gerar um APK que fala com staging (precisa de sessão iniciada na conta Expo):

```
cd apps\mobile
eas.cmd build --profile preview --platform android
```

Instalar o APK pela ligação que o EAS mostra no fim. O código de acesso em
staging obtém-se como descrito em `codigo-de-acesso.md`.

Lista do que ver:

1. Separador **Vender** abre o formulário; a seta de voltar regressa ao
   separador onde se estava.
2. **Tirar foto**: pede autorização na primeira vez; a foto aparece com a
   etiqueta "Capa".
3. **Escolher da galeria**: deixa escolher várias; não pede autorização.
4. Com 2 ou 3 fotos: "Tornar capa" troca a ordem; o X remove.
5. Passo 2 sem título: "Continuar" mostra a frase a vermelho e não avança.
6. Escolher **Viaturas**: aparecem as perguntas da categoria (marca, ano…).
7. Passo 3: o preço fica agrupado ("8.500"); escolher província e distrito.
8. **Fechar a aplicação a meio** (deslizar para fora nos recentes) e abrir:
   o formulário volta no mesmo passo, com as fotos.
9. Passo 4 sem sessão: entrar com o número e o código, sem sair do formulário.
10. **Publicar**: aparece "O seu anúncio está publicado"; "Ver anúncio" abre-o
    com as fotos; no site de staging o anúncio está lá.
11. Em modo de avião: "Publicar" diz que não há ligação e o anúncio continua
    no formulário.
12. Num telemóvel estreito, os cinco nomes dos separadores lêem-se inteiros.

## Ainda não faz

- Editar um anúncio já publicado (faz-se no site).
- "Escrever com IA" e ditado por voz, que o site tem.

## Carregar a carteira na app (R1)

A app usa o mesmo pagamento que o site: pede o pagamento à API, abre a página
do fornecedor num separador do navegador e, quando o vendedor volta, pergunta à
API como acabou. A app nunca vê o PIN.

A testar no telemóvel, no staging:

1. Conta → Carregar: aparecem **M-Pesa** e **e-Mola**; escolher um.
2. 100 MT → "Continuar para pagamento": abre a página do PawaPay.
3. Com um número de teste que aprova: fechar o separador; a app mostra
   "Saldo carregado: +100 MT" e o saldo sobe uma só vez.
4. Com um número de teste que falha: a app diz que não foi cobrado nada.
5. Fechar o separador sem pagar: a app diz que ainda espera e mostra
   "Verificar pagamento".
