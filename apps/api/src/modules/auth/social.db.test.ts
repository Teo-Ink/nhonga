// AUTH-10: sign in with Google/Facebook, linking, and confirming a phone.
// The provider is a fake; everything on our side runs against Postgres.
import { createHash, randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appHandoff, appUser, otpChallenge, userIdentity } from '../../db/schema/identity.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { AccountService } from './account.service.js';
import { AuthError, AuthService } from './auth.service.js';
import { SocialAuthService, appleConfigFromEnv, providerConfigFromEnv } from './social.service.js';
import { fakeApple } from '../../test/apple.js';

const CLIENT_ID = '123-abc.apps.googleusercontent.com';
const ENV = {
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: 'google-secret-0123456789',
  FACEBOOK_APP_ID: '1234567890',
  FACEBOOK_APP_SECRET: 'facebook-secret-0123456789',
  PUBLIC_WEB_URL: 'https://staging.nhonga.co.mz/',
  APPLE_CLIENT_IDS: 'mz.co.nhonga.app',
};
const apple = fakeApple();
const jwt = (claims: Record<string, unknown>) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

describe('provider configuration', () => {
  it('is off without real values, so the buttons do not show', () => {
    expect(providerConfigFromEnv('google', {})).toBeNull();
    expect(
      providerConfigFromEnv('google', {
        GOOGLE_CLIENT_ID: CLIENT_ID,
        GOOGLE_CLIENT_SECRET: 'definir-chave',
      }),
    ).toBeNull();
    expect(
      providerConfigFromEnv('google', {
        GOOGLE_CLIENT_ID: 'definir-chave',
        GOOGLE_CLIENT_SECRET: 'x'.repeat(24),
      }),
    ).toBeNull();
    expect(providerConfigFromEnv('facebook', ENV)).toEqual({
      clientId: '1234567890',
      clientSecret: 'facebook-secret-0123456789',
    });
  });
});

describe('Apple configuration', () => {
  it('is off until the app bundle id is set', () => {
    expect(appleConfigFromEnv({})).toBeNull();
    expect(appleConfigFromEnv({ APPLE_CLIENT_IDS: 'definir-depois' })).toBeNull();
    expect(appleConfigFromEnv({ APPLE_CLIENT_IDS: 'mz.co.nhonga.app' })).toEqual({
      audiences: ['mz.co.nhonga.app'],
    });
  });
});

describe.skipIf(!hasTestDb)('Google/Facebook sign-in (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let social: SocialAuthService;
  /** Who the fake Google says is signing in. */
  let person = { sub: 'g-1', name: 'Ana Macuácua', email: 'ana@example.com' };
  const unique = () => Math.random().toString(36).slice(2, 10);
  const freshPhone = () => `84${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;

  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    social = new SocialAuthService(db, auth);
    social.env = ENV;
    social.fetchImpl = async (url) => {
      if (url === 'https://appleid.apple.com/auth/keys') {
        return { status: 200, text: async () => JSON.stringify({ keys: apple.keys }) };
      }
      if (url.includes('googleapis.com/token')) {
        return {
          status: 200,
          text: async () =>
            JSON.stringify({
              id_token: jwt({
                iss: 'https://accounts.google.com',
                aud: CLIENT_ID,
                exp: Date.now() / 1000 + 600,
                nonce: 'n'.repeat(20),
                sub: person.sub,
                name: person.name,
                email: person.email,
                email_verified: true,
              }),
            }),
        };
      }
      const body = url.includes('/oauth/access_token')
        ? { access_token: 't' }
        : url.includes('/debug_token')
          ? { data: { is_valid: true, app_id: '1234567890', user_id: person.sub } }
          : { id: person.sub, name: person.name };
      return { status: 200, text: async () => JSON.stringify(body) };
    };
  });
  afterAll(async () => close());

  /** Pretend the per-number wait between two codes has passed. */
  const waitOutCooldown = (phone: string) =>
    db
      .update(otpChallenge)
      .set({ createdAt: sql`now() - interval '5 minutes'` })
      .where(eq(otpChallenge.phoneE164, `+258${phone}`));

  const complete = { code: 'c', nonce: 'n'.repeat(20), codeVerifier: 'v'.repeat(20) };
  const signInAs = (sub: string, name = 'Ana Macuácua') => {
    person = { sub, name, email: `${sub}@example.com` };
    return social.signIn('google', complete);
  };

  it('lists the configured providers and always redirects to our own address', () => {
    expect(social.providers()).toEqual(['google', 'facebook']);
    const s = social.start('google');
    const url = new URL(s.url);
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://staging.nhonga.co.mz/api/auth/social/google/callback',
    );
    expect(url.searchParams.get('state')).toBe(s.state);
    expect(s.state).not.toBe(social.start('google').state);
  });

  describe('from the mobile app (AUTH-13)', () => {
    const pkce = () => {
      const verifier = randomBytes(32).toString('base64url');
      return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
    };
    const startApp = async (sub: string, challenge: string) => {
      person = { sub, name: 'Ana Macuácua', email: 'ana@example.com' };
      return social.startAppHandoff('google', {
        code: 'provider-code',
        nonce: 'n'.repeat(20),
        codeVerifier: 'v'.repeat(43),
        appChallenge: challenge,
      });
    };

    it('the app that started the sign-in gets a session, once', async () => {
      const { verifier, challenge } = pkce();
      const { handoffCode } = await startApp(`g-${unique()}`, challenge);
      const out = await social.exchangeAppHandoff(handoffCode, verifier);
      expect(out.created).toBe(true);
      expect((await auth.session(out.sessionToken)).id).toBe(out.user.id);
      await expect(social.exchangeAppHandoff(handoffCode, verifier)).rejects.toMatchObject({
        code: 'invalid_handoff',
      });
    });

    it('stores only hashes', async () => {
      const { challenge } = pkce();
      const { handoffCode } = await startApp(`g-${unique()}`, challenge);
      const rows = await db.select().from(appHandoff);
      expect(rows.some((r) => r.codeHash === handoffCode)).toBe(false);
    });

    it('refuses another app (wrong secret), an unknown code, and an old code', async () => {
      const { challenge } = pkce();
      const { handoffCode } = await startApp(`g-${unique()}`, challenge);
      await expect(social.exchangeAppHandoff(handoffCode, pkce().verifier)).rejects.toMatchObject({
        code: 'invalid_handoff',
      });
      await expect(
        social.exchangeAppHandoff(randomBytes(32).toString('base64url'), pkce().verifier),
      ).rejects.toMatchObject({ code: 'invalid_handoff' });

      const late = pkce();
      const old = await startApp(`g-${unique()}`, late.challenge);
      await db
        .update(appHandoff)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(appHandoff.challenge, late.challenge));
      await expect(social.exchangeAppHandoff(old.handoffCode, late.verifier)).rejects.toMatchObject(
        { code: 'invalid_handoff' },
      );
    });

    it('two swaps of the same code at once give one session', async () => {
      const { verifier, challenge } = pkce();
      const { handoffCode } = await startApp(`g-${unique()}`, challenge);
      const both = await Promise.allSettled([
        social.exchangeAppHandoff(handoffCode, verifier),
        social.exchangeAppHandoff(handoffCode, verifier),
      ]);
      expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
  });

  // Sign-in standard (20 Dec 2026): the first Google sign-in opens an account
  // that can do nothing until a number is confirmed by SMS.
  it('opens a new account on the first sign-in, held until a phone is confirmed', async () => {
    const out = await signInAs(`g-${unique()}`);
    expect(out.created).toBe(true);
    expect(out.user).toMatchObject({
      phoneE164: null,
      phoneVerified: false,
      displayName: 'Ana Macuácua',
      providers: ['google'],
    });
    expect((await auth.session(out.sessionToken)).id).toBe(out.user.id);
    await expect(auth.me(out.sessionToken)).rejects.toMatchObject({ code: 'phone_required' });
    await expect(auth.requireUserId(out.sessionToken)).rejects.toMatchObject({
      code: 'phone_required',
    });
    const [row] = await db.select().from(appUser).where(eq(appUser.id, out.user.id));
    expect(row?.pendingPhoneSince).toBeInstanceOf(Date);

    const phone = freshPhone();
    const { challengeId, devCode } = await auth.requestPhoneLink(out.sessionToken, phone);
    const linked = await auth.verifyPhoneLink(out.sessionToken, challengeId, devCode ?? '');
    expect(linked.session).toBeUndefined();
    expect((await auth.me(out.sessionToken)).phoneE164).toBe(`+258${phone}`);
    const [after] = await db.select().from(appUser).where(eq(appUser.id, out.user.id));
    expect(after?.pendingPhoneSince).toBeNull();
  });

  it('signs the same person into the same account next time', async () => {
    const sub = `g-${unique()}`;
    const first = await signInAs(sub);
    const again = await signInAs(sub, 'Nome Mudado');
    expect(again.created).toBe(false);
    expect(again.user.id).toBe(first.user.id);
    expect(again.user.displayName).toBe('Ana Macuácua');
  });

  it('never joins accounts because an e-mail matches', async () => {
    const a = await signInAs(`g-${unique()}`);
    person = {
      sub: `g-${unique()}`,
      name: 'Outra Pessoa',
      email: a.user.email ?? 'ana@example.com',
    };
    const b = await social.signIn('google', complete);
    expect(b.user.id).not.toBe(a.user.id);
  });

  it('two first sign-ins at once end up as one account', async () => {
    const sub = `g-${unique()}`;
    person = { sub, name: 'Ana', email: null as unknown as string };
    const [x, y] = await Promise.all([
      social.signIn('google', complete),
      social.signIn('google', complete),
    ]);
    expect(x.user.id).toBe(y.user.id);
    const rows = await db.select().from(userIdentity).where(eq(userIdentity.subject, sub));
    expect(rows).toHaveLength(1);
  });

  it('cleans a display name that carries markup or control characters', async () => {
    const out = await signInAs(`g-${unique()}`, '  <b>Zé</b>\n\tdas   Couves ');
    expect(out.user.displayName).toBe('b Zé /b das Couves');
  });

  it('refuses a suspended account', async () => {
    const sub = `g-${unique()}`;
    const first = await signInAs(sub);
    await db.update(appUser).set({ status: 'suspended' }).where(eq(appUser.id, first.user.id));
    await expect(signInAs(sub)).rejects.toMatchObject({ code: 'not_allowed' });
  });

  describe('confirming a phone', () => {
    it('adds the number to the account, which can then sign in by SMS too', async () => {
      const g = await signInAs(`g-${unique()}`);
      const phone = freshPhone();
      const { challengeId, devCode } = await auth.requestPhoneLink(g.sessionToken, phone);
      const me = await auth.verifyPhoneLink(g.sessionToken, challengeId, devCode ?? '');
      expect(me).toMatchObject({ phoneE164: `+258${phone}`, phoneVerified: true });

      await waitOutCooldown(phone);
      const login = await auth.requestOtp(phone);
      const session = await auth.verifyOtp(login.challengeId, login.devCode ?? '');
      expect(session.user.id).toBe(g.user.id);
      expect(session.user.providers).toEqual(['google']);
    });

    it('links a new Google sign-in to the account its number already has', async () => {
      const phone = freshPhone();
      const login = await auth.requestOtp(phone);
      const owner = await auth.verifyOtp(login.challengeId, login.devCode ?? '');

      const sub = `g-${unique()}`;
      const g = await signInAs(sub);
      await waitOutCooldown(phone);
      const { challengeId, devCode } = await auth.requestPhoneLink(g.sessionToken, phone);
      const out = await auth.verifyPhoneLink(g.sessionToken, challengeId, devCode ?? '');
      expect(out).toMatchObject({ id: owner.user.id, providers: ['google'], phoneVerified: true });
      expect(out.session?.sessionToken).toBeTruthy();

      // The new session opens the number's account; the empty one is closed,
      // its session ended, and Google now opens the number's account.
      expect((await auth.me(out.session!.sessionToken)).id).toBe(owner.user.id);
      await expect(auth.session(g.sessionToken)).rejects.toMatchObject({
        code: 'unauthenticated',
      });
      const [closed] = await db.select().from(appUser).where(eq(appUser.id, g.user.id));
      expect(closed?.status).toBe('deleted');
      expect((await signInAs(sub)).user.id).toBe(owner.user.id);
    });

    it('refuses the number of another account for an account opened before the change', async () => {
      const phone = freshPhone();
      const login = await auth.requestOtp(phone);
      await auth.verifyOtp(login.challengeId, login.devCode ?? '');

      const g = await signInAs(`g-${unique()}`);
      // Accounts opened before 20 Dec 2026 have no pending_phone_since: they
      // may hold listings and messages, so they are never folded into another.
      await db.update(appUser).set({ pendingPhoneSince: null }).where(eq(appUser.id, g.user.id));
      await waitOutCooldown(phone);
      const { challengeId, devCode } = await auth.requestPhoneLink(g.sessionToken, phone);
      await expect(
        auth.verifyPhoneLink(g.sessionToken, challengeId, devCode ?? ''),
      ).rejects.toMatchObject({ code: 'phone_in_use' });
      expect((await auth.session(g.sessionToken)).phoneE164).toBeNull();
    });

    it('a code sent to confirm a number cannot be used to sign in, or the reverse', async () => {
      const g = await signInAs(`g-${unique()}`);
      const link = await auth.requestPhoneLink(g.sessionToken, freshPhone());
      await expect(auth.verifyOtp(link.challengeId, link.devCode ?? '')).rejects.toBeInstanceOf(
        AuthError,
      );
      const login = await auth.requestOtp(freshPhone());
      await expect(
        auth.verifyPhoneLink(g.sessionToken, login.challengeId, login.devCode ?? ''),
      ).rejects.toBeInstanceOf(AuthError);
      expect((await auth.session(g.sessionToken)).phoneE164).toBeNull();
      // The right code still works for what it was issued for.
      expect(
        (await auth.verifyOtp(login.challengeId, login.devCode ?? '')).user.phoneVerified,
      ).toBe(true);
    });

    it('changes the sign-in number and ends the other sessions (ACC-02)', async () => {
      const oldPhone = freshPhone();
      const first = await auth.requestOtp(oldPhone);
      const here = await auth.verifyOtp(first.challengeId, first.devCode ?? '');
      await waitOutCooldown(oldPhone);
      const second = await auth.requestOtp(oldPhone);
      const elsewhere = await auth.verifyOtp(second.challengeId, second.devCode ?? '');

      const newPhone = freshPhone();
      const { challengeId, devCode } = await auth.requestPhoneLink(here.sessionToken, newPhone);
      const me = await auth.verifyPhoneLink(here.sessionToken, challengeId, devCode ?? '');
      expect(me).toMatchObject({ id: here.user.id, phoneE164: `+258${newPhone}` });

      // This session goes on; the one opened elsewhere under the old number ends.
      expect((await auth.me(here.sessionToken)).phoneE164).toBe(`+258${newPhone}`);
      await expect(auth.me(elsewhere.sessionToken)).rejects.toMatchObject({
        code: 'unauthenticated',
      });

      // The new number opens the same account; the old one opens a new, empty one.
      await waitOutCooldown(newPhone);
      const again = await auth.requestOtp(newPhone);
      expect((await auth.verifyOtp(again.challengeId, again.devCode ?? '')).user.id).toBe(
        here.user.id,
      );
      await waitOutCooldown(oldPhone);
      const old = await auth.requestOtp(oldPhone);
      expect((await auth.verifyOtp(old.challengeId, old.devCode ?? '')).user.id).not.toBe(
        here.user.id,
      );
    });

    it('needs a session', async () => {
      await expect(auth.requestPhoneLink(null, freshPhone())).rejects.toMatchObject({
        code: 'unauthenticated',
      });
    });
  });

  describe('linking from the account page', () => {
    const phoneAccount = async () => {
      const login = await auth.requestOtp(freshPhone());
      return auth.verifyOtp(login.challengeId, login.devCode ?? '');
    };

    it('attaches Google to a phone account, and that Google then opens it', async () => {
      const p = await phoneAccount();
      const sub = `g-${unique()}`;
      person = { sub, name: 'Ana', email: 'ana@example.com' };
      const me = await social.link(p.sessionToken, 'google', complete);
      expect(me.providers).toEqual(['google']);
      expect((await signInAs(sub)).user.id).toBe(p.user.id);
    });

    it('refuses a Google account that already belongs to another Nhonga account', async () => {
      const sub = `g-${unique()}`;
      await signInAs(sub);
      const p = await phoneAccount();
      person = { sub, name: 'Ana', email: 'ana@example.com' };
      await expect(social.link(p.sessionToken, 'google', complete)).rejects.toMatchObject({
        code: 'identity_in_use',
      });
    });

    it('unlinks, but never the last way into the account', async () => {
      const g = await signInAs(`g-${unique()}`);
      await expect(social.unlink(g.sessionToken, 'google')).rejects.toMatchObject({
        code: 'last_sign_in_method',
      });

      const phone = freshPhone();
      const { challengeId, devCode } = await auth.requestPhoneLink(g.sessionToken, phone);
      await auth.verifyPhoneLink(g.sessionToken, challengeId, devCode ?? '');
      expect((await social.unlink(g.sessionToken, 'google')).providers).toEqual([]);
    });

    it('a second provider is another way in', async () => {
      const g = await signInAs(`g-${unique()}`);
      person = { sub: `f-${unique()}`, name: 'Ana', email: '' };
      expect((await social.link(g.sessionToken, 'facebook', complete)).providers).toEqual([
        'facebook',
        'google',
      ]);
      expect((await social.unlink(g.sessionToken, 'google')).providers).toEqual(['facebook']);
    });
  });

  it('deleting the account removes the link, and the data export names the providers', async () => {
    const sub = `g-${unique()}`;
    const g = await signInAs(sub);
    const account = new AccountService(db, auth);
    const exported = (await account.exportData(g.sessionToken)) as {
      account: { phone: unknown; signInProviders: unknown };
    };
    expect(exported.account).toMatchObject({ phone: null, signInProviders: ['google'] });

    await account.deleteAccount(g.sessionToken);
    expect(await db.select().from(userIdentity).where(eq(userIdentity.subject, sub))).toHaveLength(
      0,
    );
    // The same Google account can open a fresh account afterwards.
    const again = await signInAs(sub);
    expect(again.created).toBe(true);
    expect(again.user.id).not.toBe(g.user.id);
  });

  // App Store rule 4.8: Sign in with Apple beside Google on the iPhone, with
  // the same phone step as every other provider.
  describe('Sign in with Apple (iPhone app)', () => {
    const NONCE = 'apple-nonce-apple-nonce';
    const appleToken = (sub: string) =>
      apple.token({
        iss: 'https://appleid.apple.com',
        aud: 'mz.co.nhonga.app',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub,
        nonce: NONCE,
      });

    it('is offered when configured', () => {
      expect(social.appleAvailable()).toBe(true);
    });

    it('opens an account held until a phone is confirmed, then the same Apple id opens it', async () => {
      const sub = `a-${unique()}`;
      const first = await social.signInWithApple({
        identityToken: appleToken(sub),
        nonce: NONCE,
        name: 'Ana',
      });
      expect(first.created).toBe(true);
      expect(first.user).toMatchObject({ providers: ['apple'], phoneVerified: false });
      await expect(auth.me(first.sessionToken)).rejects.toMatchObject({ code: 'phone_required' });

      const phone = freshPhone();
      const { challengeId, devCode } = await auth.requestPhoneLink(first.sessionToken, phone);
      await auth.verifyPhoneLink(first.sessionToken, challengeId, devCode ?? '');
      expect((await auth.me(first.sessionToken)).phoneVerified).toBe(true);

      const again = await social.signInWithApple({ identityToken: appleToken(sub), nonce: NONCE });
      expect(again.created).toBe(false);
      expect(again.user.id).toBe(first.user.id);
    });

    it('refuses a token from another key', async () => {
      const forged = fakeApple().token({
        iss: 'https://appleid.apple.com',
        aud: 'mz.co.nhonga.app',
        exp: Math.floor(Date.now() / 1000) + 600,
        sub: 'x',
        nonce: NONCE,
      });
      await expect(
        social.signInWithApple({ identityToken: forged, nonce: NONCE }),
      ).rejects.toMatchObject({ code: 'social_failed' });
    });
  });
});
