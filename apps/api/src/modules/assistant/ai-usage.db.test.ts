import type { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfig } from '../../config/config.schema.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { AssistantService } from './assistant.service.js';

// AUD-65: the monthly ceiling on AI spending survives a restart.
describe.skipIf(!hasTestDb)('AssistantService monthly ceiling (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    await db.execute(sql`delete from ai_usage_month`);
  });
  afterAll(async () => {
    await db.execute(sql`delete from ai_usage_month`);
    await close();
  });

  const start = async () => {
    const values: Record<string, unknown> = {
      assistantApiKey: 'sk-ant-test',
      assistantModel: 'm',
      assistantRatePerMin: 100,
      assistantMonthlyTokenCap: 1000,
    };
    const config = { get: (k: string) => values[k] } as unknown as ConfigService<AppConfig, true>;
    const svc = new AssistantService(config, db);
    let calls = 0;
    (svc as unknown as { provider: unknown }).provider = {
      complete: async () => {
        calls += 1;
        return { text: 'ok', usage: { inputTokens: 600, outputTokens: 0 } };
      },
    };
    await svc.onModuleInit();
    return { svc, calls: () => calls };
  };

  it('a new task starts from what the month already spent', async () => {
    const one = await start();
    await one.svc.judge('s', 'a');
    await one.svc.judge('s', 'b');
    await expect
      .poll(async () => {
        const [r] = (await db.execute(sql`select tokens from ai_usage_month`)) as unknown as Array<{
          tokens: string;
        }>;
        return Number(r?.tokens);
      })
      .toBe(1200);

    const two = await start();
    expect(await two.svc.judge('s', 'c')).toBeNull();
    expect(two.calls()).toBe(0);
  });
});
