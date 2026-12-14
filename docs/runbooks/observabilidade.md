# Observabilidade — logs, request id, erros e alarmes

## Logs

A API e o web escrevem **uma linha JSON por evento**, com `ts`, `level`
(`ERROR`, `WARN`, `INFO`…), `context`, `msg` e, quando existe, `requestId`.
Cada pedido HTTP à API gera uma linha `msg: "request"` com método, caminho
(sem query string, ids trocados por `:id`), estado e duração em ms.

Nunca vão para os logs: query strings, corpos de pedidos, códigos de login
(antes iam, em modo SMS simulado) nem números completos.

### Seguir um erro de um utilizador

1. O erro 5xx da API devolve `requestId` no corpo e no cabeçalho
   `x-request-id`. O BFF do web envia um `x-request-id` (`web-…`) em cada
   chamada.
2. CloudWatch Logs Insights, grupo `/ecs/nhonga-<env>-api`:

   ```
   fields ts, level, context, msg, status, ms
   | filter requestId = "web-…"
   | sort ts asc
   ```

3. Erros da última hora por contexto:

   ```
   fields context, msg
   | filter level = "ERROR"
   | stats count() by context
   ```

## Error tracking (Sentry)

Desligado até existir um DSN. Para ligar:

1. Criar o projecto Node no Sentry (plano gratuito chega para começar).
2. Pôr o DSN no segredo `nhonga-<env>/SENTRY_DSN` (o repositório é público,
   por isso o DSN não fica no código):
   `aws secretsmanager put-secret-value --region af-south-1 --secret-id nhonga-<env>/SENTRY_DSN --secret-string "<DSN>"`
   e reiniciar o serviço: `aws ecs update-service --region af-south-1 --cluster nhonga-<env> --service api --force-new-deployment`.
3. Depois do deploy, a linha de arranque diz `error_tracking=on` e
   `version=<sha da imagem>`.

Cada erro chega com `release` = SHA da imagem e a etiqueta `request_id`. A
versão é lida da imagem que a tarefa corre (metadados do ECS) quando
`APP_VERSION` diz `latest`.

Para confirmar de ponta a ponta: na consola da equipa (`/equipa`, separador
**Registo**, só administradores), escolha **Testar o aviso de erros**.

A consola mostra uma referência `diag-xxxxxxxx`; o erro com essa referência
aparece no Sentry em menos de um minuto. Para quem não é administrador a
rota responde 404.

## Alarmes (SNS → email)

| Alarme                       | Origem                           | O que fazer                                        |
| ---------------------------- | -------------------------------- | -------------------------------------------------- |
| `*-api-error-logs`           | > 20 linhas `ERROR` em 5 min     | Logs Insights por `context`; ver o último deploy.  |
| `*-otp-global-limit`         | `ALERT otp_global_limit_reached` | Possível SMS pumping: ver números e IPs.           |
| `*-payment-review`           | `ALERT payment_review`           | Pagamento com valor diferente: rever no mesmo dia. |
| ALB 5xx, p95, alvos em baixo | métricas do ALB                  | `runbooks/incidentes.md`.                          |
| ECS CPU/memória, RDS         | métricas                         | Escalar ou investigar consultas lentas.            |
| `*-site-down`, `*-api-down`  | Route 53 não chega ao URL        | Visto da internet: DNS, certificado, WAF, região.  |

### Quem recebe

Os alarmes de cada ambiente vão para o tópico SNS `nhonga-<amb>-alarms`. O
endereço que os recebe **não está no repositório**: o repositório é público e
os planos do Terraform são publicados nos pull requests, onde o endereço
apareceria. Por isso `alarm_email` fica vazio e a subscrição faz-se à mão,
uma vez por ambiente:

```
aws sns subscribe --region af-south-1 --protocol email \
  --topic-arn arn:aws:sns:af-south-1:<conta>:nhonga-<amb>-alarms \
  --notification-endpoint <endereço do dono>
```

A AWS envia um e-mail com uma ligação de confirmação; até ser aberta, a
subscrição fica pendente e nada chega. Ver o estado:

```
aws sns list-subscriptions-by-topic --region af-south-1 \
  --topic-arn arn:aws:sns:af-south-1:<conta>:nhonga-<amb>-alarms \
  --query "Subscriptions[].[Protocol,SubscriptionArn]" --output text
```

`PendingConfirmation` quer dizer que a ligação ainda não foi aberta.

### Disponibilidade vista da internet (AUD-10)

Verificadores do Route 53 em várias regiões chamam o site (`/api/health`) e a
API (`/health/ready`) a cada 30 segundos e procuram `ok` na resposta. Dois
alarmes, `nhonga-<amb>-site-down` e `nhonga-<amb>-api-down`, disparam quando
o URL falha durante 2 minutos. Substituem um serviço externo como o
UptimeRobot. Em produção só existem depois de tirar a pausa.

A AWS só publica estas métricas na região **us-east-1**, por isso os alarmes
têm o seu próprio tópico lá, `nhonga-<amb>-uptime`. Subscrever o mesmo
endereço, uma vez por ambiente:

```
aws sns subscribe --region us-east-1 --protocol email \
  --topic-arn arn:aws:sns:us-east-1:<conta>:nhonga-<amb>-uptime \
  --notification-endpoint <endereço do dono>
```

Custo: cerca de US$ 0,50 por verificação por mês.

- Staging: subscrito a 7 de Dezembro de 2026.
- Produção: repetir o comando depois do primeiro `apply` de produção.

O Terraform não toca numa subscrição feita assim (não a gere), por isso não a
apaga nem a duplica.

## Painel de operações (OBS-04)

Uma página do CloudWatch com o que os alarmes vigiam. Os alarmes dizem que há
um problema; o painel mostra a forma dele.

Onde: consola AWS, região `af-south-1`, CloudWatch, Painéis,
`nhonga-<env>-operations`. É criado pelo Terraform
(`infra/terraform/modules/dashboard`) e não custa nada: o CloudWatch dá três
painéis de até 50 métricas; este tem 27.

| Quadro                         | O que mostra                                                      | Sinal de problema                                    |
| ------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------- |
| Alarmes                        | O estado de cada alarme, agora                                    | Qualquer um a vermelho                               |
| Pedidos                        | Pedidos ao balanceador, por 5 minutos                             | Queda a zero com o site no ar; pico sem explicação   |
| Erros                          | 5xx da aplicação, 5xx do balanceador, 4xx, linhas de erro da API  | 5xx que não voltam a zero                            |
| Tempo de resposta              | p50, p95 e p99, em segundos                                       | p95 acima de 2 s (é o limite do alarme)              |
| Tarefas saudáveis              | Tarefas da API e do site que respondem ao teste de saúde          | "Não saudáveis" acima de zero                        |
| CPU e memória dos serviços     | Percentagem usada pela API e pelo site                            | Acima de 85% durante 15 minutos                      |
| Base de dados                  | CPU, ligações abertas e espaço livre                              | Ligações perto de 80; espaço abaixo de 20%           |
| Firewall (WAF)                 | Pedidos permitidos, contados e bloqueados                         | "Contados" a subir: ler antes de passar a bloquear   |
| Pagamentos e códigos de acesso | Pagamentos para rever, reembolsos recusados, limite global de SMS | Qualquer valor acima de zero                         |
| Tarefas agendadas              | Execuções concluídas e tarefas que falharam                       | Nenhuma execução em 30 minutos; falhas acima de zero |

O quadro do firewall é o que a tarefa SEC-03 pede que se leia durante duas
semanas antes de passar as regras geridas para modo de bloqueio.

Para mudar o painel, editar
`infra/terraform/modules/dashboard/dashboard.json.tftpl`. Uma alteração feita
à mão na consola é desfeita pelo `apply` seguinte.

## Verificação de fora (OBS-03)

Os alarmes vivem dentro da AWS: se a região ou a conta tiverem um problema,
podem não avisar. Por isso há uma verificação feita de fora, numa conta
gratuita do UptimeRobot (verifica de 5 em 5 minutos e avisa por e-mail; o
plano gratuito permite uso comercial desde Maio de 2026).

Dois monitores do tipo HTTP(s) por ambiente:

| Monitor | Endereço                                           |
| ------- | -------------------------------------------------- |
| Site    | `https://staging.nhonga.co.mz/`                    |
| API     | `https://api-staging.nhonga.co.mz/v1/health/ready` |

Em produção, os mesmos dois com `nhonga.co.mz` e `api.nhonga.co.mz`.

O endereço da API é o teste de prontidão: responde 200 só quando a API
consegue falar com a base de dados. A conta é do dono; o endereço que recebe
os avisos não fica neste repositório.

## Erros do site e da app (OPS-06)

O site e a app não falam com o Sentry. Enviam os erros não tratados para a
API (`POST /v1/client-errors`), que os limpa (sem parâmetros de URL, e-mails
ou números longos) e os regista como erro. Chegam ao mesmo projecto do Sentry
com o nome da origem:

| Nome no Sentry | Origem                                            |
| -------------- | ------------------------------------------------- |
| `ClientWeb`    | Erro no browser de um visitante                   |
| `WebServer`    | Erro ao gerar uma página no servidor do site      |
| `ClientMobile` | Erro de JavaScript na app (`[fatal]` se a fechou) |

Limites: 5 erros distintos por página ou por arranque da app, 20 por hora por
endereço IP e 120 por minuto no total. Estes erros contam para o alarme
`*-api-error-logs` (mais de 20 linhas de erro em 5 minutos): uma versão
partida do site ou da app dispara-o.

Não cobre falhas nativas da app (fecho sem erro de JavaScript); essas vêem-se
na Play Console e no App Store Connect.
