# Testes visuais (QA-04)

Seis páginas são comparadas com uma imagem guardada, a 360 px e a 1280 px:
início, pesquisa, um anúncio, entrar, novo anúncio e o painel do vendedor com
a carteira. As imagens estão em `apps/e2e/tests/__screenshots__/`.

Uma diferença quer dizer que a página ficou diferente. Pode ser o que se
queria (um PR que muda o aspecto) ou não (um PR que não devia mudar nada).

## O que torna duas execuções iguais

- **Base de dados acabada de criar.** O catálogo de demonstração é o mesmo de
  cada vez: as datas dos anúncios saem do id de cada um, não de `random()`
  (`apps/api/scripts/seed.sql`). Por isso este passo corre primeiro no CI,
  antes dos testes que publicam anúncios.
- **Sem imagens de fora.** As fotografias e os anúncios publicitários são
  trocados por um cinzento liso durante o teste.
- **Sem o que muda sozinho.** `apps/e2e/tests/visual/still.css` esconde a
  idade dos anúncios ("Hoje", "há 3 dias"), o ano no rodapé e o cursor de
  texto.
- **O mesmo browser.** As imagens são as que o Chromium do Playwright desenha
  no runner do GitHub. Noutra máquina os tipos de letra saem ligeiramente
  diferentes: correr estes testes no portátil serve para ver se são estáveis,
  não para comparar com as imagens guardadas.

## Quando o teste falha

Desde 7 de Dezembro de 2026 uma diferença **impede a fusão**: o passo faz
parte do trabalho "E2E", que é uma das verificações obrigatórias do `main`.
Os outros testes do mesmo trabalho correm na mesma, para que uma só execução
mostre tudo.

1. Descarregar o artefacto `visual-snapshots` da execução. Na pasta
   `test-results` está, para cada página que mudou, a imagem esperada, a
   obtida e a diferença.
2. Se a diferença **não era esperada**, o PR tem um efeito visual que não se
   queria. Corrigir o PR.
3. Se **era esperada**, substituir as imagens (a seguir) no mesmo PR, para que
   quem revê veja o antes e o depois.

## Substituir as imagens

Cada execução do CI guarda, no artefacto `visual-snapshots`, as imagens tal
como o runner as desenhou nesse commit.

```
gh run download <id da execução> -n visual-snapshots -D visual-novas
xcopy /s /y visual-novas\tests\__screenshots__\* apps\e2e\tests\__screenshots__\
git add apps/e2e/tests/__screenshots__
git commit -m "test(visual): imagens actualizadas (motivo)"
```

Substituir também depois de actualizar o Playwright (o Chromium muda com ele).

Se todas as páginas falharem de uma vez num PR que não mexe no aspecto, o
mais provável é o runner do GitHub ter mudado (tipos de letra, Chromium).
Confirmar que as diferenças são de desenho do texto e não de conteúdo, e
substituir as imagens num PR só para isso.

## Correr localmente

```
set VISUAL=1
set E2E_DATABASE_URL=postgres://.../uma_base_vazia
pnpm --filter @nhonga/e2e e2e --project=visual-360 --project=visual-1280 --update-snapshots
```

Sem `VISUAL=1` estes testes são saltados fora do CI. Com `--update-snapshots`
as imagens locais são reescritas: não as enviar. Sem essa opção, a comparação
com as imagens do CI falha por causa dos tipos de letra, e é o esperado.
