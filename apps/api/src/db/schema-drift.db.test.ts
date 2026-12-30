import { getTableColumns, getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from './schema/index.js';
import type { Db } from './types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../test/pg.js';

/**
 * AUD-83: the migrations are written by hand, apart from the schema the code
 * reads. If they part ways, the code asks for a column that is not there and
 * the first request to touch it fails in production. Here every table and
 * column the code knows is looked for in a database built by the migrations.
 */
describe.skipIf(!hasTestDb)('schema and migrations agree (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
  });
  afterAll(async () => {
    await close();
  });

  it('every table and column in the schema exists in the migrated database', async () => {
    const rows = (await db.execute(sql`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public'`)) as unknown as Array<{
      table_name: string;
      column_name: string;
    }>;
    const inDb = new Set(rows.map((r) => `${r.table_name}.${r.column_name}`));
    const tables = Object.values(schema).filter((t): t is PgTable => is(t, PgTable));
    expect(tables.length).toBeGreaterThan(40);
    const missing: string[] = [];
    for (const table of tables) {
      for (const column of Object.values(getTableColumns(table))) {
        const name = `${getTableName(table)}.${column.name}`;
        if (!inDb.has(name)) missing.push(name);
      }
    }
    expect(missing).toEqual([]);
  });
});
