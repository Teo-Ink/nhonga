# O repositório é privado

Decisão do dono, 27 de Dezembro de 2026. A organização usa o plano grátis do
GitHub, que tem menos funções em repositórios privados.

| O que muda                             | Como ficou                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------- |
| Ambientes `staging` e `production`     | As suas variáveis deixam de contar; as do staging passaram para o repositório               |
| Aprovação da produção no GitHub        | Não existe. `AWS_DEPLOY_ROLE_ARN` é a do staging, por isso a AWS recusa entregas à produção |
| Protecção do `main`                    | Não é imposta. O script de entrega espera pelas verificações antes de juntar                |
| CodeQL, alertas e bloqueio de segredos | Desligados pelo GitHub. O gitleaks e o Trivy continuam no CI                                |
| Minutos do GitHub Actions              | 2.000 por mês. Uma entrega gasta cerca de 50: juntar correcções numa só                     |

## Antes de ligar a produção (23 de Janeiro)

A primeira entrega à produção precisa de uma decisão, porque o GitHub grátis não
pede aprovação em repositórios privados. O papel de produção da AWS aceita
qualquer execução que declare o ambiente `production`, por isso só pode haver
quem escreve no repositório a lançá-la: hoje, só o dono.

- Lançar a entrega à mão, só no dia, com `AWS_DEPLOY_ROLE_ARN` da produção.
- Repor a variável do staging logo a seguir.

## Voltar atrás

`gh repo edit Teo-Ink/nhonga --visibility public
--accept-visibility-change-consequences`, e confirmar os ambientes, os revisores
da produção e a protecção do `main` em Settings.
