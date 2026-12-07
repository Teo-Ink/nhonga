# Cache e limite de pedidos

A API guarda as respostas das listagens públicas durante 15 s e limita os
pedidos por cliente. Há duas formas de o fazer, e o código suporta ambas
(decisão e comparação em `docs/audit/DECISOES.md`, ARC-01):

- **Sem Redis (em uso, custo zero).** Cada tarefa conta e guarda em memória.
  Quando um anúncio muda, a tarefa que o escreveu avisa as outras pelo
  Postgres (`LISTEN/NOTIFY`) e todas limpam a cache de imediato.
- **Com Redis.** Um nó Valkey (compatível com Redis) no ElastiCache, por
  ambiente: um contador de pedidos (chaves `rl:…`, expiram num minuto) e uma
  cache (hash `nh:{browse}:answers`, expira em 15 s e é apagada em cada
  escrita) partilhados por todas as tarefas.

O servidor Redis só existe depois do merge do pull request da infra
(`infra/terraform/modules/cache`). Até lá, e sempre que `REDIS_URL` não
estiver definido, a API corre na primeira forma.

## Com Redis, o Redis não é obrigatório

Se estiver em baixo, a API continua a servir: o limite passa a ser contado
por tarefa e a cache é saltada. Ninguém deve ser acordado só por isto. O que
se nota: mais consultas à base de dados (a cache deixa de poupar) e avisos nos
logs.

## Ver se está a ser usado

Nos logs da API (`/ecs/nhonga-<amb>/api`):

| Linha                             | Quer dizer                                                     |
| --------------------------------- | -------------------------------------------------------------- |
| `redis_ready`                     | Ligado. Aparece no arranque e depois de cada religação         |
| `redis_off`                       | `REDIS_URL` não está definido: a contar e a guardar por tarefa |
| `redis_error …`                   | Sem ligação (no máximo uma linha por minuto)                   |
| `rate_limit_shared_unavailable …` | Um pedido foi contado só pela tarefa                           |
| `browse_cache_read_failed …`      | Uma listagem foi lida da base de dados sem passar pela cache   |

```
aws logs filter-log-events --region af-south-1 --log-group-name /ecs/nhonga-<amb>/api \
  --start-time $(($(date +%s) - 3600))000 --filter-pattern "redis_" \
  --query "events[].message" --output text
```

Uma tarefa que arrancou antes de o segredo existir não tem `REDIS_URL`: só o
recebe no deploy seguinte (a definição da tarefa é copiada da mais recente).

## Estado do nó

```
aws elasticache describe-replication-groups --region af-south-1 \
  --replication-group-id nhonga-<amb> \
  --query "ReplicationGroups[0].[Status,NodeGroups[0].PrimaryEndpoint.Address]"
```

## Mudar a palavra-passe

A palavra-passe é gerada pelo Terraform (`random_password.auth` no módulo
`cache`). Para a trocar: `terraform apply -replace=module.cache.random_password.auth`
pelo pipeline, e a seguir um deploy da API para as tarefas lerem o segredo
novo. Entre uma coisa e outra, as tarefas antigas ficam sem Redis e contam por
tarefa; não há paragem.

## Custo e tamanho

`cache.t4g.micro` (cerca de 15 a 30 USD por mês por ambiente). Guarda
contadores e algumas centenas de respostas: a memória não é o limite. Subir o
tamanho só se o CPU do nó (`EngineCPUUtilization`) passar de 60% de forma
continuada.

## Desenvolvimento e testes

- Local: `docker compose up redis` e `REDIS_URL=redis://localhost:6379`; sem
  isso a API corre igual, em memória.
- Testes: `TEST_REDIS_URL=redis://localhost:6379` liga os testes contra um
  servidor verdadeiro (no CI há um contentor); sem a variável esses testes
  são saltados e ficam os que usam um substituto em memória.
