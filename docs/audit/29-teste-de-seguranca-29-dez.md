# Teste de segurança de 29 de Dezembro de 2026

Código: `main` em `563f009`. O relatório completo, com a parte da conta AWS,
está no documento privado da auditoria; aqui fica só o que mudou no código.

## Como foi testado

| Teste, numa cópia local                                                     | Resultado                                 |
| --------------------------------------------------------------------------- | ----------------------------------------- |
| Um utilizador com conta e loja contra tudo o que é de outros (54 acções)    | nenhum acesso indevido                    |
| Todas as rotas com valores hostis no caminho, no corpo e na pesquisa        | 30 erros internos, depois 0               |
| Códigos de entrada: palpites, reutilização, pedidos seguidos                | bloqueia ao fim de poucas tentativas      |
| Sessões: depois de sair, depois de apagar a conta, fichas inventadas        | recusadas                                 |
| Ficheiros: SVG, HTML com nome de imagem, imagem de 900 megapíxeis, moradas  | recusados ou ignorados; o serviço aguenta |
| Dinheiro: totais errados, negativos, campos a mais, carregamentos estranhos | recusados                                 |
| Segredos em todo o histórico do Git, 12 padrões                             | nenhum                                    |
| Vulnerabilidades conhecidas nas dependências                                | 0                                         |

## Achados no código

| ID     | Gravidade | O que é                                                                                                                                                                     | Estado                                          |
| ------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| SEC-21 | Média     | Um carácter NUL no endereço ou no corpo dava erro interno em 23 rotas; um id mal escrito dava-o em mais duas. Qualquer pessoa podia fazer tocar o alarme de erros à vontade | Corrigido                                       |
| SEC-21 | Média     | Sete controladores transformavam um erro inesperado em 500 sem o registar: uma avaria aí não deixava rasto                                                                  | Corrigido                                       |
| SEC-22 | Média     | O Modo IA respondia erro interno quando a pessoa fazia pedidos depressa, ou quando a IA falhava                                                                             | Corrigido: 429, ou pesquisa normal              |
| SEC-23 | Média     | Qualquer conta avalia qualquer loja, sem ter falado com ela, e a equipa não tem como remover uma avaliação                                                                  | Aberto                                          |
| SEC-24 | Baixa     | O fluxo de publicação aceita o fim de qualquer CI com um ramo chamado `main`                                                                                                | Proposta em `docs/audit/ci/deploy.yml.proposta` |
| SEC-25 | Baixa     | As acções do GitHub estão fixas por etiqueta e não por SHA                                                                                                                  | Aberto                                          |
| SEC-26 | Baixa     | As actualizações da app pelo ar não são assinadas                                                                                                                           | Aberto, com a próxima versão nativa             |
| SEC-27 | Baixa     | A regra de foto obrigatória só existe no site e na app; a API publica o anúncio com uma imagem genérica                                                                     | Aberto                                          |

## Actualização, 29 de Dezembro (fim do dia)

- **SEC-23 fechado.** Só avalia uma loja quem lhe escreveu pelo Nhonga ou lhe comprou com Compra Protegida. A equipa tem o separador «Avaliações» com o botão «Remover avaliação»; a nota da loja é recalculada e a avaliação removida não volta por edição.
- **SEC-24 fechado.** A publicação automática só corre a partir de um envio para `main` deste repositório.
