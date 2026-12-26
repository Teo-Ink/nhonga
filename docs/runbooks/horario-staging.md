# Horário do staging

A partir de 1 de Janeiro de 2027 o site e a API do staging estão **sempre
ligados** (decisão do dono, 26 de Dezembro de 2026), porque os testadores e as
lojas abrem uma app que fala com ele. Até lá, só se ligam quando são precisos.
A base de dados e as tarefas agendadas ficam sempre ligadas.

| Quando                              | O que acontece                             |
| ----------------------------------- | ------------------------------------------ |
| Até 30 de Dezembro                  | Só se liga à mão                           |
| Todos os dias até lá, 20:00 e 02:00 | Desliga, também se tiver sido ligado à mão |
| 31 de Dezembro, 02:00               | Desliga pela última vez                    |
| 31 de Dezembro, 08:00               | Liga sozinho e fica ligado                 |

As horas são as de Maputo. O horário está em `local.office_hours`, em
`infra/terraform/envs/staging/main.tf`.

## Ligar ou desligar à mão

Duplo clique em `testes.cmd`, escolher a plataforma e depois **L** ou **D**. Demora 2 a 4 minutos a
ligar. Sem o script:

```
aws application-autoscaling register-scalable-target --service-namespace ecs --scalable-dimension ecs:service:DesiredCount --resource-id service/nhonga-staging/api --min-capacity 1 --max-capacity 4
aws ecs update-service --cluster nhonga-staging --service api --desired-count 1
```

O mesmo para `web`, com máximo 3. Para desligar: mínimo 0, máximo 0, `--desired-count 0`.

## A saber

- Um `terraform apply` do staging volta a ligar os dois serviços até à próxima
  hora de desligar.
- Desligado, o site e a app de testes respondem com erro 503. Os alarmes de
  disponibilidade do staging não enviam e-mail por isso.
- Se for desligado à mão depois de 31 de Dezembro, volta a ligar às 08:00.
- O Camilink e o Feito, no mesmo cluster, têm horário próprio, criado
  directamente no Application Auto Scaling (acções `<serviço>-sleep` e
  `<serviço>-wake`). Não estão neste Terraform.
