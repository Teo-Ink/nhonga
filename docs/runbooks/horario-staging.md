# Horário do staging

O site e a API do staging só estão ligados quando são precisos (decisão do dono,
26 de Dezembro de 2026). A base de dados e as tarefas agendadas ficam sempre
ligadas, porque são partilhadas ou porque acertam pagamentos pendentes.

| Quando                       | O que acontece                             |
| ---------------------------- | ------------------------------------------ |
| Até 9 de Janeiro de 2027     | Só se liga à mão                           |
| A partir de 10 de Janeiro    | Liga sozinho às 08:00                      |
| Todos os dias, 20:00 e 02:00 | Desliga, também se tiver sido ligado à mão |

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
- **Antes de enviar a app para revisão na Apple ou na Google**, pôr
  `office_hours = null` nos dois serviços: a versão das lojas fala com o staging
  e quem a revê pode abri-la à noite.
- O Camilink e o Feito, no mesmo cluster, seguem o mesmo horário desde 26 de Dezembro.
  Os serviços deles não estão neste Terraform: o horário foi criado directamente no
  Application Auto Scaling (acções `<serviço>-sleep` e `<serviço>-wake`).
