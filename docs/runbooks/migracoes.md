# Runbook — Migrações da base de dados (DB-01)

As migrações correm no arranque de cada tarefa da API
(`apps/api/scripts/migrate.mjs`), antes de o tráfego chegar. Num deploy, as
tarefas novas e as antigas servem pedidos **ao mesmo tempo** durante alguns
minutos, e um rollback volta a pôr o código antigo a correr contra o esquema
novo. Por isso, uma migração só é segura se o código da versão anterior
continuar a funcionar depois de ela correr.

## A regra: expandir, depois contrair

Uma mudança de esquema que retira ou altera algo faz-se em **dois deploys**,
nunca num só.

1. **Expandir** (deploy N). Só acrescenta: tabela nova, coluna nova (nullable
   ou com `DEFAULT`), índice novo, constraint nova como `NOT VALID`. O código
   de N escreve no sítio novo e no antigo, e lê do antigo ou do novo com
   fallback.
2. **Migrar os dados** (dentro de N ou num passo à parte), em lotes, sem
   bloquear a tabela.
3. **Contrair** (deploy N+1, depois de N estar estável em produção e de já
   não haver rollback para N-1). Só agora se apaga a coluna antiga, se põe
   `NOT NULL`, se valida a constraint ou se renomeia.

### O que conta como "contrair"

| Operação                                           | Porquê                                           |
| -------------------------------------------------- | ------------------------------------------------ |
| `DROP TABLE`, `DROP COLUMN`                        | o código antigo ainda lê ou escreve              |
| `RENAME` de tabela ou coluna                       | é um drop + add para o código antigo             |
| `ALTER COLUMN … TYPE`                              | reescreve a tabela e pode partir o código antigo |
| `ALTER COLUMN … SET NOT NULL`                      | o código antigo pode inserir sem a coluna        |
| `ADD COLUMN … NOT NULL` sem `DEFAULT`              | idem                                             |
| constraint ou índice único mais apertado           | o código antigo pode escrever linhas que falham  |
| `TRUNCATE`, `DELETE`/`UPDATE` sem `WHERE` limitado | perda de dados sem volta                         |

Retirar uma restrição (`DROP NOT NULL`, `DROP CONSTRAINT`, alargar um
`CHECK`) é expandir: o código antigo continua válido.

### Como se marca uma contracção

Um ficheiro em `apps/api/drizzle/` que contenha uma das operações acima tem de
ter, numa linha de comentário, a referência ao deploy que fez a expansão:

```sql
-- contract: expand em 0034 (PR #101), em produção desde 2027-01-12
ALTER TABLE "app_user" DROP COLUMN "legacy_phone";
```

O teste `apps/api/src/db/migration-rule.test.ts` falha no CI se uma migração
nova tiver uma dessas operações sem esse comentário. As migrações até à
`0031` foram escritas antes da regra e ficam de fora.

## Tabelas grandes

- Índices: `CREATE INDEX CONCURRENTLY` (fora de transacção: ficheiro próprio
  nas migrações manuais).
- Chaves estrangeiras e `CHECK`: criar como `NOT VALID` e validar noutro
  passo (`VALIDATE CONSTRAINT` não bloqueia escritas).
- Preencher dados: em lotes de alguns milhares de linhas, nunca um `UPDATE`
  à tabela inteira.
- Pôr `SET lock_timeout = '5s'` no início de uma migração que precise de um
  lock exclusivo, para falhar depressa em vez de pôr o site em fila.

## Lista para quem revê um PR com migração

- [ ] A migração só acrescenta? Se não, tem o comentário `-- contract:` e a
      expansão já está em produção?
- [ ] O código da versão **anterior** funciona com o esquema novo (rollback)?
- [ ] O código **novo** funciona com o esquema antigo durante o arranque
      (as tarefas novas migram antes de servir, mas as antigas continuam)?
- [ ] Colunas novas são nullable ou têm `DEFAULT`?
- [ ] Há algum lock longo (reescrita de tabela, índice sem `CONCURRENTLY`,
      validação de constraint numa tabela grande)?
- [ ] A migração pode correr duas vezes sem erro (`IF NOT EXISTS`,
      `IF EXISTS`)?
- [ ] Os testes com base de dados passam contra uma base criada do zero **e**
      contra uma base com dados da versão anterior?
- [ ] Se algo correr mal: está escrito no PR como se desfaz (migração inversa
      ou restauro, `backups-restauro.md`)?

## Se uma migração falhar em produção

1. A tarefa nova não arranca (o `migrate.mjs` sai com erro) e o ECS mantém as
   antigas a servir. O site não cai.
2. Ler o erro nos logs da tarefa (`migrate: FAILED: …`).
3. Corrigir com uma migração **nova** (nunca editar uma que já correu em
   algum ambiente) e fazer novo deploy.
4. Se a migração correu a meio e deixou o esquema inconsistente, seguir
   `backups-restauro.md` (restauro para um instante antes do deploy).
