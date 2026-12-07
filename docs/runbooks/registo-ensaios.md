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

## 2026-12-06 — Rollback no staging (OPS-02)

Feito com `aws ecs` a partir do posto de trabalho do responsável. O serviço
`api` do staging corre uma tarefa.

**1. Imagem que não arranca.** Registou-se uma revisão da task definition
cujo contentor sai logo com erro e fez-se deploy dela.

| Momento                                        | Hora (local) |
| ---------------------------------------------- | ------------ |
| Deploy da revisão má (45)                      | 23:11:05     |
| Terceira tarefa falhada; o ECS inicia rollback | 23:17:22     |
| Serviço estável de novo na revisão 44          | 23:18:42     |

- **Rollback automático em 7 min 37 s**, sem intervenção.
- `/v1/health/ready` respondeu 200 em todas as 11 verificações (uma a cada
  ~40 s): a tarefa antiga continuou a servir enquanto a nova falhava.
- A revisão má foi desregistada logo após o deploy, para o pipeline não a
  usar como base do deploy seguinte.

**2. Voltar à imagem anterior à mão.**
`aws ecs update-service --task-definition nhonga-staging-api:43`.

| Momento                         | Hora (local) |
| ------------------------------- | ------------ |
| Pedido                          | 23:19:07     |
| Revisão 43 a servir, health 200 | 23:22:32     |
| Regresso à revisão 44 pedido    | 23:22:35     |

- **Redeploy manual da imagem anterior em 3 min 25 s.**

Conclusões:

- O circuit breaker funciona como configurado (3 tarefas falhadas com uma
  tarefa desejada). Um deploy mau não derruba o serviço.
- O rollback só repõe o **código**. Se o deploy mau tiver corrido uma
  migração, o esquema fica como a migração o deixou: é por isso que as
  migrações seguem a regra expandir → contrair (`migracoes.md`).

Por corrigir:

- O ensaio usou uma imagem que falha ao arrancar. Falta ensaiar uma imagem
  que arranca mas responde mal (o health check do ALB é que a trava).

## 2026-12-07 — Tarefas agendadas no staging (ARC-02)

Depois do `terraform apply` e do deploy, lidas dos logs e do ECS:

| Hora (local) | Regra      | Revisão | Resultado                                               |
| ------------ | ---------- | ------- | ------------------------------------------------------- |
| 07:00        | `payments` | 48      | código 1: imagem anterior à mudança, sem `dist/jobs.js` |
| 07:00        | `hourly`   | 48      | código 1, pelo mesmo motivo                             |
| 07:05        | `payments` | 49      | `job_done job=checkout-sweep`, código 0                 |
| 07:10        | `payments` | 49      | idem                                                    |
| 07:15        | `payments` | 49      | idem                                                    |

- Do lançamento da tarefa à linha `jobs_done` passam cerca de 38 segundos.
- As duas primeiras execuções falharam porque o horário foi criado minutos
  antes de a imagem nova estar no ar; é o comportamento esperado na primeira
  vez e não se repete.
- Alarmes `jobs-not-running` e `job-failed`: OK.
