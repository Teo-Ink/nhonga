import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appUser, otpChallenge, refreshToken } from '../../db/schema/identity.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { AuthError, AuthService } from './auth.service.js';

// SEC-01: the attempt limit and single use of a code must hold under
// concurrency, not only for sequential requests.
describe.skipIf(!hasTestDb)('AuthService.verifyOtp under concurrency (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
  });
  afterAll(async () => close());

  // A distinct number per test, so the per-number request limit never interferes.
  const freshPhone = () => `84${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

  // LEGAL-01: the consent given at sign-in is kept with its first date.
  it('records the data-transfer consent only when the box was ticked', async () => {
    const consentOf = async (id: string) =>
      (
        await db
          .select({ at: appUser.dataTransferConsentAt })
          .from(appUser)
          .where(eq(appUser.id, id))
      )[0]?.at ?? null;

    const first = await auth.requestOtp(freshPhone());
    const without = await auth.verifyOtp(first.challengeId, first.devCode ?? '');
    expect(await consentOf(without.user.id)).toBeNull();

    const second = await auth.requestOtp(freshPhone());
    const withBox = await auth.verifyOtp(second.challengeId, second.devCode ?? '', undefined, true);
    const at = await consentOf(withBox.user.id);
    expect(at).toBeInstanceOf(Date);

    await auth.recordTransferConsent(withBox.user.id);
    expect((await consentOf(withBox.user.id))?.getTime()).toBe(at!.getTime());
  });

  // AUD-68: every new sign-in with a number is a paid SMS.
  it('a session in use is renewed, up to a maximum, and one left alone ends', async () => {
    const DAY = 24 * 3600 * 1000;
    const c = await auth.requestOtp(freshPhone());
    const { sessionToken, user } = await auth.verifyOtp(c.challengeId, c.devCode ?? '');
    const mine = eq(refreshToken.userId, user.id);
    const daysLeft = async () =>
      Math.round(
        ((await db.select().from(refreshToken).where(mine))[0]!.expiresAt.getTime() - Date.now()) /
          DAY,
      );
    expect(await daysLeft()).toBe(30);

    await db
      .update(refreshToken)
      .set({ expiresAt: new Date(Date.now() + 2 * DAY) })
      .where(mine);
    await auth.me(sessionToken);
    expect(await daysLeft()).toBe(30);

    // Opened 170 days ago: only ten more, however much it is used.
    await db
      .update(refreshToken)
      .set({
        createdAt: new Date(Date.now() - 170 * DAY),
        expiresAt: new Date(Date.now() + 2 * DAY),
      })
      .where(mine);
    await auth.me(sessionToken);
    expect(await daysLeft()).toBe(10);

    await db
      .update(refreshToken)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(mine);
    await expect(auth.me(sessionToken)).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('20 wrong guesses in parallel record at most 5 attempts', async () => {
    const { challengeId, devCode } = await auth.requestOtp(freshPhone());
    const wrong = devCode === '000000' ? '111111' : '000000';

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => auth.verifyOtp(challengeId, wrong)),
    );

    const codes = results.map((r) =>
      r.status === 'rejected' && r.reason instanceof AuthError ? r.reason.code : 'other',
    );
    expect(codes.filter((c) => c === 'wrong_code')).toHaveLength(5);
    expect(codes.filter((c) => c === 'too_many_attempts')).toHaveLength(15);

    const [row] = await db
      .select({ attempts: otpChallenge.attempts })
      .from(otpChallenge)
      .where(eq(otpChallenge.id, challengeId));
    expect(row?.attempts).toBe(5);

    // Even the right code is refused once the attempts are spent.
    await expect(auth.verifyOtp(challengeId, devCode ?? '')).rejects.toMatchObject({
      code: 'too_many_attempts',
    });
  });

  it('two correct verifications in parallel create exactly one session', async () => {
    const { challengeId, devCode } = await auth.requestOtp(freshPhone());

    const results = await Promise.allSettled([
      auth.verifyOtp(challengeId, devCode ?? ''),
      auth.verifyOtp(challengeId, devCode ?? ''),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    expect(ok).toHaveLength(1);

    const userId = (ok[0] as PromiseFulfilledResult<{ user: { id: string } }>).value.user.id;
    const sessions = await db
      .select({ id: refreshToken.id })
      .from(refreshToken)
      .where(eq(refreshToken.userId, userId));
    expect(sessions).toHaveLength(1);
  });

  it('a used code cannot be reused', async () => {
    const { challengeId, devCode } = await auth.requestOtp(freshPhone());
    await auth.verifyOtp(challengeId, devCode ?? '');
    await expect(auth.verifyOtp(challengeId, devCode ?? '')).rejects.toMatchObject({
      code: 'challenge_not_found',
    });
  });
});

// SEC-02: limits counted in Postgres, so they hold across API instances.
describe.skipIf(!hasTestDb)('AuthService.requestOtp limits (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
  });
  afterAll(async () => close());

  const freshPhone = () => `85${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

  it('refuses a resend inside the cooldown, from any instance', async () => {
    const a = new AuthService(db);
    const b = new AuthService(db); // a second API task sharing the database
    const phone = freshPhone();
    await a.requestOtp(phone);
    await expect(b.requestOtp(phone)).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('caps codes per number per day', async () => {
    const phone = freshPhone();
    process.env['OTP_RESEND_COOLDOWN_SECONDS'] = '1';
    process.env['OTP_MAX_PER_NUMBER_DAY'] = '2';
    process.env['OTP_MAX_PER_NUMBER_WINDOW'] = '50';
    try {
      const auth = new AuthService(db);
      // Backdate earlier codes past the cooldown instead of sleeping.
      await auth.requestOtp(phone);
      await db.execute(
        sql`update otp_challenge set created_at = now() - interval '5 minutes' where phone_e164 = ${'+258' + phone}`,
      );
      await auth.requestOtp(phone);
      await db.execute(
        sql`update otp_challenge set created_at = now() - interval '5 minutes' where phone_e164 = ${'+258' + phone}`,
      );
      await expect(auth.requestOtp(phone)).rejects.toMatchObject({
        code: 'rate_limited',
        userMessage: expect.stringContaining('por hoje'),
      });
    } finally {
      delete process.env['OTP_RESEND_COOLDOWN_SECONDS'];
      delete process.env['OTP_MAX_PER_NUMBER_DAY'];
      delete process.env['OTP_MAX_PER_NUMBER_WINDOW'];
    }
  });

  it('trips the global hourly limit', async () => {
    process.env['OTP_MAX_GLOBAL_HOUR'] = '1';
    try {
      const auth = new AuthService(db);
      // The table already holds codes from earlier tests in the last hour.
      await expect(auth.requestOtp(freshPhone())).rejects.toMatchObject({
        code: 'rate_limited',
        userMessage: expect.stringContaining('temporariamente'),
      });
    } finally {
      delete process.env['OTP_MAX_GLOBAL_HOUR'];
    }
  });
});

// P0-05: with an allowlist, a test environment only signs in the team's numbers.
describe.skipIf(!hasTestDb)('AuthService staging allowlist (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
  });
  afterAll(async () => {
    delete process.env['OTP_DEV_ALLOWLIST'];
    await close();
  });

  it('refuses numbers outside the list and serves the ones on it', async () => {
    const allowed = `85${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
    const spaced = `+258 ${allowed.slice(0, 2)} ${allowed.slice(2, 5)} ${allowed.slice(5)}`;
    process.env['OTP_DEV_ALLOWLIST'] = `841234567, ${spaced}`;
    const auth = new AuthService(db);
    await expect(auth.requestOtp('846666666')).rejects.toMatchObject({ code: 'not_allowed' });
    const ok = await auth.requestOtp(allowed);
    expect(ok.devCode).toMatch(/^\d{6}$/);
  });
});

// The app stores' review number (STORE_REVIEW_LOGIN): fixed code, no code
// handed back, the allowlist does not apply, the attempt limit still does.
describe.skipIf(!hasTestDb)('AuthService store review login (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  const saved = {
    login: process.env['STORE_REVIEW_LOGIN'],
    allow: process.env['OTP_DEV_ALLOWLIST'],
    cooldown: process.env['OTP_RESEND_COOLDOWN_SECONDS'],
  };

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    process.env['STORE_REVIEW_LOGIN'] = '847771234:582913';
    process.env['OTP_DEV_ALLOWLIST'] = '840000001';
    process.env['OTP_RESEND_COOLDOWN_SECONDS'] = '0';
    auth = new AuthService(db);
  });
  beforeEach(async () => {
    await db.delete(otpChallenge).where(eq(otpChallenge.phoneE164, '+258847771234'));
  });
  afterAll(async () => {
    process.env['STORE_REVIEW_LOGIN'] = saved.login;
    process.env['OTP_DEV_ALLOWLIST'] = saved.allow;
    if (saved.login === undefined) delete process.env['STORE_REVIEW_LOGIN'];
    if (saved.allow === undefined) delete process.env['OTP_DEV_ALLOWLIST'];
    if (saved.cooldown === undefined) delete process.env['OTP_RESEND_COOLDOWN_SECONDS'];
    else process.env['OTP_RESEND_COOLDOWN_SECONDS'] = saved.cooldown;
    await close();
  });

  it('signs the review number in with the fixed code, without handing it back', async () => {
    const res = await auth.requestOtp('84 777 1234');
    expect(res.devCode).toBeUndefined();
    expect(res.channel).toBe('sms');
    const ok = await auth.verifyOtp(res.challengeId, '582913');
    expect(ok.sessionToken).toBeTruthy();
  });

  it('still allows only five tries per code', async () => {
    const { challengeId } = await auth.requestOtp('847771234');
    for (let i = 0; i < 5; i++) {
      await expect(auth.verifyOtp(challengeId, '000001')).rejects.toMatchObject({
        code: 'wrong_code',
      });
    }
    await expect(auth.verifyOtp(challengeId, '582913')).rejects.toMatchObject({
      code: 'too_many_attempts',
    });
  });

  it('other numbers still need the allowlist', async () => {
    await expect(auth.requestOtp('847771235')).rejects.toMatchObject({ code: 'not_allowed' });
  });
});
