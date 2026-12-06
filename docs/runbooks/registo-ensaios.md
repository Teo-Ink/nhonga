# Registo de ensaios

Cada ensaio de recuperação fica aqui, com data, quem o fez, o que foi medido
e o que ficou por corrigir. Os procedimentos estão em `backups-restauro.md`,
`estado-terraform.md` e `incidentes.md`.

## 2026-12-06 — Restauro da base de dados do staging (DR-01)

Feito com os passos de `infra/scripts/restore-drill.sh`, a partir do posto de
trabalho do responsável (AWS CLI). A base de origem não foi alterada.

| Medida                                          | Valor                               |
| ----------------------------------------------- | ----------------------------------- |
| Pedido de restauro                              | 19:19:35 UTC                        |
| Último instante restaurável nesse momento       | 19:13:27 UTC (6 min antes)          |
| Instância `nhonga-staging-restore-20261206`     | `available` às 20:00:07 UTC         |
| **Tempo até a instância estar disponível**      | **40 min 32 s**                     |
| Leitura dos dados por uma tarefa da API, na VPC | 65 s, código de saída 0             |
| Dados lidos                                     | 71 anúncios, 7 contas, 5 pagamentos |
| Instância temporária                            | apagada no fim, sem snapshot final  |

Conclusões:

- O restauro para um instante funciona e os dados restaurados lêem-se com as
  credenciais da aplicação.
- **RPO observado: 6 minutos** (objectivo proposto: 15 min). Cumpre.
- **RTO**: 41 minutos só para a base, com 100 GB alocados e quase vazia. Com
  a troca do `DATABASE_URL` e o reinício da API, contar com cerca de 1 hora.
  O objectivo proposto de 4 h cumpre-se com margem; o tempo deve ser medido
  de novo quando a base tiver dados reais.
- O staging tem pouca actividade (o registo mais recente era de 00:56 UTC),
  por isso a idade dos dados não mede o RPO; usou-se o instante restaurável.

Por corrigir:

- O `aws rds wait` desiste aos 30 minutos; o script repete a espera.
- Ensaiar também a troca do `DATABASE_URL` para a instância restaurada (o
  passo 4 do restauro em produção) num próximo ensaio.
