# Horário do staging

O site e a API do staging estão **sempre ligados** desde 28 de Dezembro de 2026
(decisão do dono). Os testadores e as lojas abrem uma app que fala com ele e,
até ao lançamento, `nhonga.co.mz` abre-o como demonstração (GTM-15). Nenhum
horário o desliga, e os alarmes de disponibilidade enviam e-mail.

## Demonstração em nhonga.co.mz

Enquanto a produção está em pausa, o balanceador de produção envia
`nhonga.co.mz` e `www.nhonga.co.mz` para `staging.nhonga.co.mz` (302, com o
mesmo caminho). É a variável `demo_host` em
`infra/terraform/envs/production/main.tf`; vazia, volta a página "brevemente".
Quando `paused` passa a `false`, a regra desaparece e abre o site verdadeiro.

O pagamento é simulado e os dados são de teste: não anunciar este site como
aberto ao público.

## Ligar ou desligar à mão

Duplo clique em `testes.cmd`, escolher a plataforma e depois **L** ou **D**. Demora 2 a 4 minutos a
ligar. Sem o script:

```
aws application-autoscaling register-scalable-target --service-namespace ecs --scalable-dimension ecs:service:DesiredCount --resource-id service/nhonga-staging/api --min-capacity 1 --max-capacity 4
aws ecs update-service --cluster nhonga-staging --service api --desired-count 1
```

O mesmo para `web`, com máximo 3. Para desligar: mínimo 0, máximo 0, `--desired-count 0`.

## A saber

- Desligar o staging à mão também apaga a demonstração em `nhonga.co.mz`.
- Um `terraform apply` do staging volta a ligar os dois serviços.
- O Camilink e o Feito, no mesmo cluster, têm horário próprio, criado
  directamente no Application Auto Scaling (acções `<serviço>-sleep` e
  `<serviço>-wake`). Não estão neste Terraform.
