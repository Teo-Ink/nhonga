import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { freshPhone, signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import { RetentionService, retentionPolicy } from './retention.service.js';

describe('retentionPolicy (PRIV-01)', () => {
  it('keeps everything unless a period is configured', () => {
    expect(retentionPolicy({})).toEqual({ otpDays: 0, sessionDays: 0, messageDays: 0 });
    expect(retentionPolicy({ RETAIN_OTP_DAYS: 'x', RETAIN_SESSION_DAYS: '-3' })).toEqual({
      otpDays: 0,
      sessionDays: 0,
      messageDays: 0,
    });
  });

  it('reads the periods, and never purges codes inside the sign-in limits window', () => {
    expect(
      retentionPolicy({
        RETAIN_OTP_DAYS: '30',
        RETAIN_SESSION_DAYS: '60',
        RETAIN_MESSAGES_DAYS: '365',
      }),
    ).toEqual({ otpDays: 30, sessionDays: 60, messageDays: 365 });
    expect(retentionPolicy({ RETAIN_OTP_DAYS: '1' }).otpDays).toBe(2);
  });
});

describe.skipIf(!hasTestDb)('RetentionService (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let retention: RetentionService;
  const ids = {
    otpOld: randomUUID(),
    otpNew: randomUUID(),
    convOld: randomUUID(),
    convNew: randomUUID(),
  };
  const count = async (q: ReturnType<typeof sql>): Promise<number> =>
    Number(((await db.execute(q)) as unknown as Array<{ n: number }>)[0]?.n ?? 0);

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    retention = new RetentionService(db);
  });
  afterAll(async () => {
    await db.execute(sql`delete from otp_challenge where id in (${ids.otpOld}, ${ids.otpNew})`);
    await db.execute(sql`delete from conversation where id in (${ids.convOld}, ${ids.convNew})`);
    await close();
  });

  it('deletes sign-in codes older than the period and keeps newer ones', async () => {
    for (const [id, age] of [
      [ids.otpOld, 45],
      [ids.otpNew, 5],
    ] as const) {
      await db.execute(sql`
        insert into otp_challenge (id, phone_e164, code_hash, purpose, expires_at, created_at)
        values (${id}, '+258840009999', 'x', 'login',
                now() - make_interval(days => ${age}), now() - make_interval(days => ${age}))`);
    }
    const r = await retention.purge({ otpDays: 30, sessionDays: 0, messageDays: 0 });
    expect(r.otp).toBeGreaterThanOrEqual(1);
    expect(r.sessions).toBe(0);
    expect(r.conversations).toBe(0);
    expect(
      await count(sql`select count(*)::int as n from otp_challenge where id = ${ids.otpOld}`),
    ).toBe(0);
    expect(
      await count(sql`select count(*)::int as n from otp_challenge where id = ${ids.otpNew}`),
    ).toBe(1);
  });

  it('deletes sessions long expired; a live session keeps working', async () => {
    const s = await signIn(auth, freshPhone());
    const userId = await auth.requireUserId(s.sessionToken);
    const dead = randomUUID();
    await db.execute(sql`
      insert into refresh_token (id, user_id, token_hash, family_id, expires_at)
      values (${dead}, ${userId}, ${`dead-${dead}`}, ${randomUUID()}, now() - interval '90 days')`);
    const r = await retention.purge({ otpDays: 0, sessionDays: 30, messageDays: 0 });
    expect(r.sessions).toBeGreaterThanOrEqual(1);
    expect(await count(sql`select count(*)::int as n from refresh_token where id = ${dead}`)).toBe(
      0,
    );
    await expect(auth.requireUserId(s.sessionToken)).resolves.toBe(userId);
  });

  it('conversations are purged only when a period is set, with their messages', async () => {
    const buyer = await auth.requireUserId((await signIn(auth, freshPhone())).sessionToken);
    const [vendor] = (await db.execute(sql`select id from vendor limit 1`)) as unknown as Array<{
      id: string;
    }>;
    expect(vendor, 'the test database has a shop').toBeDefined();
    if (!vendor) return;
    for (const [id, age] of [
      [ids.convOld, 400],
      [ids.convNew, 10],
    ] as const) {
      await db.execute(sql`
        insert into conversation (id, vendor_id, buyer_user_id, last_message_at, created_at)
        values (${id}, ${vendor.id}, ${buyer},
                now() - make_interval(days => ${age}), now() - make_interval(days => ${age}))`);
      await db.execute(sql`
        insert into message (id, conversation_id, sender_user_id, body)
        values (${randomUUID()}, ${id}, ${buyer}, 'Ainda está disponível?')`);
    }
    // No period: nothing goes.
    expect(
      (await retention.purge({ otpDays: 0, sessionDays: 0, messageDays: 0 })).conversations,
    ).toBe(0);
    expect(
      await count(sql`select count(*)::int as n from conversation where id = ${ids.convOld}`),
    ).toBe(1);

    const r = await retention.purge({ otpDays: 0, sessionDays: 0, messageDays: 365 });
    expect(r.conversations).toBeGreaterThanOrEqual(1);
    expect(
      await count(sql`select count(*)::int as n from conversation where id = ${ids.convOld}`),
    ).toBe(0);
    expect(
      await count(
        sql`select count(*)::int as n from message where conversation_id = ${ids.convOld}`,
      ),
    ).toBe(0);
    expect(
      await count(sql`select count(*)::int as n from conversation where id = ${ids.convNew}`),
    ).toBe(1);
  });
});
