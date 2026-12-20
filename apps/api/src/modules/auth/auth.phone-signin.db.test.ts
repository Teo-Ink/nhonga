// Sign-in standard (owner's decision, 20 Dec 2026): every account has a phone
// confirmed by an SMS code from Amazon Cognito. Cognito is a fake here (it
// "sends" 8-digit codes and checks them); everything on our side runs against
// Postgres.
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { appUser, otpChallenge, refreshToken } from '../../db/schema/identity.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { newSessionToken } from './auth-crypto.js';
import { AuthService } from './auth.service.js';
import type { CodeCheck, SmsOtpSender } from './cognito-otp.js';

/** A stand-in for the Cognito pool. */
class FakeCognito implements SmsOtpSender {
  readonly sent: { phone: string; code: string; session: string }[] = [];
  failNext = false;
  async start(phone: string): Promise<{ session: string; codeLength: number }> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('LimitExceededException');
    }
    const code = String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    const session = `sess-${randomUUID()}`;
    this.sent.push({ phone, code, session });
    return { session, codeLength: 8 };
  }
  async check(phone: string, session: string, code: string): Promise<CodeCheck> {
    const s = this.sent.find((x) => x.session === session);
    if (!s || s.phone !== phone) return { ok: false, reason: 'expired' };
    return s.code === code ? { ok: true } : { ok: false, reason: 'wrong_code' };
  }
  codeFor(phone: string): string {
    return [...this.sent].reverse().find((x) => x.phone === `+258${phone}`)!.code;
  }
}

describe.skipIf(!hasTestDb)('sign-in by phone with Cognito SMS (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let cognito: FakeCognito;
  const freshPhone = () => `86${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

  /** A service as production runs it: Cognito configured, nothing simulated. */
  const service = (env: Record<string, string> = {}): AuthService => {
    vi.stubEnv('COGNITO_USER_POOL_ID', 'af-south-1_Test123');
    vi.stubEnv('COGNITO_CLIENT_ID', 'client123');
    vi.stubEnv('COGNITO_CLIENT_SECRET', 'secret456');
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const auth = new AuthService(db);
    auth.otpSender = cognito;
    return auth;
  };

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => close());

  beforeAll(() => {
    cognito = new FakeCognito();
  });

  /** Pretend the minimum gap between two codes has passed. */
  const waitOutCooldown = (phone: string) =>
    db
      .update(otpChallenge)
      .set({ createdAt: sql`created_at - interval '2 minutes'` })
      .where(eq(otpChallenge.phoneE164, `+258${phone}`));

  it('signs up a new number: Cognito sends an 8-digit code, nothing is handed back', async () => {
    const auth = service();
    const phone = freshPhone();
    const r = await auth.requestOtp(phone);
    expect(r).toMatchObject({ channel: 'sms', codeLength: 8 });
    expect(r).not.toHaveProperty('devCode');
    expect(cognito.sent.at(-1)?.phone).toBe(`+258${phone}`);

    // Cognito's session is kept for the answer; the code never is.
    const [row] = await db.select().from(otpChallenge).where(eq(otpChallenge.id, r.challengeId));
    expect(row).toMatchObject({ provider: 'cognito', codeHash: '' });
    expect(row?.providerSession).toMatch(/^sess-/);

    const s = await auth.verifyOtp(r.challengeId, cognito.codeFor(phone));
    expect(s.user).toMatchObject({ phoneE164: `+258${phone}`, phoneVerified: true });
    expect((await auth.me(s.sessionToken)).id).toBe(s.user.id);
    const [used] = await db.select().from(otpChallenge).where(eq(otpChallenge.id, r.challengeId));
    expect(used?.providerSession).toBeNull();
  });

  it('signs an existing number into the same account', async () => {
    const auth = service();
    const phone = freshPhone();
    const first = await auth.requestOtp(phone);
    const a = await auth.verifyOtp(first.challengeId, cognito.codeFor(phone));
    await waitOutCooldown(phone);
    const second = await auth.requestOtp(phone);
    const b = await auth.verifyOtp(second.challengeId, cognito.codeFor(phone));
    expect(b.user.id).toBe(a.user.id);
    expect(b.sessionToken).not.toBe(a.sessionToken);
  });

  it('refuses a wrong code, then still takes the right one', async () => {
    const auth = service();
    const phone = freshPhone();
    const r = await auth.requestOtp(phone);
    await expect(auth.verifyOtp(r.challengeId, '00000000')).rejects.toMatchObject({
      code: 'wrong_code',
    });
    const s = await auth.verifyOtp(r.challengeId, cognito.codeFor(phone));
    expect(s.user.phoneVerified).toBe(true);
    await expect(auth.verifyOtp(r.challengeId, cognito.codeFor(phone))).rejects.toMatchObject({
      code: 'challenge_not_found',
    });
  });

  it('accepts only Mozambican numbers', async () => {
    const auth = service();
    const before = cognito.sent.length;
    for (const n of ['+27821234567', '+351912345678', '0712345678', '82123']) {
      await expect(auth.requestOtp(n)).rejects.toMatchObject({ code: 'invalid_phone' });
    }
    expect(cognito.sent.length).toBe(before);
  });

  it('says so, and burns the challenge, when Cognito cannot send', async () => {
    const auth = service();
    cognito.failNext = true;
    const phone = freshPhone();
    await expect(auth.requestOtp(phone)).rejects.toMatchObject({ code: 'sms_unavailable' });
    const rows = await db
      .select()
      .from(otpChallenge)
      .where(eq(otpChallenge.phoneE164, `+258${phone}`));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.consumedAt).toBeInstanceOf(Date);
  });

  it('never hands the code back, even outside production', async () => {
    const auth = service({ NODE_ENV: 'staging' });
    const r = await auth.requestOtp(freshPhone());
    expect(r).not.toHaveProperty('devCode');
  });

  describe('limits', () => {
    /** Earlier requests for a number, `minutesAgo` each. */
    const history = (phone: string, minutesAgo: number[]) =>
      db.insert(otpChallenge).values(
        minutesAgo.map((m) => ({
          id: randomUUID(),
          phoneE164: `+258${phone}`,
          codeHash: '',
          purpose: 'login',
          provider: 'cognito',
          expiresAt: new Date(Date.now() - m * 60_000 + 600_000),
          createdAt: new Date(Date.now() - m * 60_000),
        })),
      );

    it('allows 3 codes per number per hour', async () => {
      const auth = service();
      const phone = freshPhone();
      await history(phone, [50, 30]);
      await expect(auth.requestOtp(phone)).resolves.toMatchObject({ channel: 'sms' });
      await waitOutCooldown(phone);
      const sent = cognito.sent.length;
      await expect(auth.requestOtp(phone)).rejects.toMatchObject({
        code: 'rate_limited',
        userMessage: expect.stringMatching(/uma hora/),
      });
      expect(cognito.sent.length).toBe(sent);
    });

    it('allows 10 codes per number per day', async () => {
      const auth = service();
      const phone = freshPhone();
      await history(phone, [1300, 1200, 1100, 1000, 900, 800, 700, 600, 500, 400]);
      await expect(auth.requestOtp(phone)).rejects.toMatchObject({
        code: 'rate_limited',
        userMessage: expect.stringMatching(/hoje/),
      });
    });

    it('stops every code at the daily platform cap and logs the alarm marker', async () => {
      const auth = service({ OTP_MAX_GLOBAL_DAY: '1' });
      const warn = vi.spyOn(
        (auth as unknown as { log: { warn: (m: string) => void } }).log,
        'warn',
      );
      await history(freshPhone(), [5]);
      await expect(auth.requestOtp(freshPhone())).rejects.toMatchObject({ code: 'rate_limited' });
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^ALERT otp_daily_cap_reached/));
    });
  });

  describe('existing accounts (nothing is deleted)', () => {
    it('a number never confirmed is asked to confirm it, and signing in by SMS does', async () => {
      const auth = service();
      const phone = freshPhone();
      const id = randomUUID();
      await db.insert(appUser).values({ id, phoneE164: `+258${phone}`, displayName: 'Antigo' });
      const token = newSessionToken();
      await db.insert(refreshToken).values({
        id: randomUUID(),
        userId: id,
        tokenHash: token.hash,
        familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 86_400_000),
      });

      await expect(auth.me(token.raw)).rejects.toMatchObject({ code: 'phone_required' });
      expect((await auth.session(token.raw)).phoneVerified).toBe(false);

      const r = await auth.requestOtp(phone);
      const s = await auth.verifyOtp(r.challengeId, cognito.codeFor(phone));
      expect(s.user).toMatchObject({ id, phoneVerified: true, displayName: 'Antigo' });
      expect((await auth.me(token.raw)).id).toBe(id);
    });

    it('an account with no number confirms one through the phone step', async () => {
      const auth = service();
      const id = randomUUID();
      await db.insert(appUser).values({ id, phoneE164: null, displayName: 'Só Google' });
      const token = newSessionToken();
      await db.insert(refreshToken).values({
        id: randomUUID(),
        userId: id,
        tokenHash: token.hash,
        familyId: randomUUID(),
        expiresAt: new Date(Date.now() + 86_400_000),
      });
      await expect(auth.requireUserId(token.raw)).rejects.toMatchObject({
        code: 'phone_required',
      });

      const phone = freshPhone();
      const r = await auth.requestPhoneLink(token.raw, phone);
      expect(r.codeLength).toBe(8);
      const me = await auth.verifyPhoneLink(token.raw, r.challengeId, cognito.codeFor(phone));
      expect(me).toMatchObject({ id, phoneE164: `+258${phone}`, phoneVerified: true });
      expect(await auth.requireUserId(token.raw)).toBe(id);
    });
  });
});
