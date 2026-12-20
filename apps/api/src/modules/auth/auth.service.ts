import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { normaliseMzMsisdn } from '@nhonga/shared';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { appUser, otpChallenge, refreshToken, userIdentity } from '../../db/schema/identity.js';
import { referral } from '../../db/schema/referrals.js';
import {
  generateOtpCode,
  hashOtpCode,
  hashSessionToken,
  newSessionToken,
  verifyOtpCode,
} from './auth-crypto.js';
import { breachMessage, checkOtpLimits, otpLimitsFromEnv, type OtpLimits } from './otp-limits.js';
import {
  CognitoSmsOtp,
  SmsOtpUnavailable,
  cognitoConfigFromEnv,
  type SmsOtpSender,
} from './cognito-otp.js';

export class AuthError extends Error {
  constructor(
    readonly code:
      | 'invalid_phone'
      | 'invalid_handoff'
      | 'rate_limited'
      | 'challenge_not_found'
      | 'expired'
      | 'too_many_attempts'
      | 'wrong_code'
      | 'unauthenticated'
      | 'not_allowed'
      | 'sms_unavailable'
      // AUTH-10: Google/Facebook sign-in and adding a phone to an account.
      | 'phone_in_use'
      | 'phone_required'
      | 'not_available'
      | 'provider_unavailable'
      | 'social_failed'
      | 'identity_in_use'
      | 'already_linked'
      | 'last_sign_in_method',
    readonly userMessage: string,
  ) {
    super(`${code}: ${userMessage}`);
    this.name = 'AuthError';
  }
}

export interface AuthUser {
  readonly id: string;
  /** Null for an account opened with Google/Facebook/Apple that has not
   *  confirmed a number yet. Such an account can do nothing else until it does
   *  (sign-in standard of 20 Dec 2026). */
  readonly phoneE164: string | null;
  readonly displayName: string;
  readonly email: string | null;
  readonly phoneVerified: boolean;
  /** Linked sign-in providers, e.g. ["google"]. */
  readonly providers: readonly string[];
}

export type OtpPurpose = 'login' | 'verify_phone';

/** Codes go by SMS only. WhatsApp is for alerts and notices, never for codes. */
export type OtpChannel = 'sms';

export interface OtpRequestResult {
  readonly challengeId: string;
  readonly expiresInSeconds: number;
  /** How the code was sent, so the page can say where to look for it. */
  readonly channel: OtpChannel;
  /** Digits in the code: 8 from Cognito, 6 from the simulated sender. */
  readonly codeLength: number;
  /** Present only in mock mode, so the flow is testable without Cognito. */
  readonly devCode?: string;
}

export interface VerifyResult {
  readonly sessionToken: string;
  readonly expiresAt: string;
  readonly user: AuthUser;
}

/** Confirming a number can move the person to the account that number already
 *  has (a Google/Facebook/Apple sign-in linked to it): then a new session comes
 *  back and replaces the one in use. */
export type PhoneLinkResult = AuthUser & {
  readonly session?: { readonly sessionToken: string; readonly expiresAt: string };
};

const OTP_TTL_SECONDS = 600; // 10 minutes; the Cognito pool's session lasts as long
const SESSION_TTL_DAYS = 7;
const MAX_ATTEMPTS = 5;

export const PHONE_REQUIRED_MESSAGE =
  'Confirme o seu número de telemóvel por SMS para continuar a usar a conta.';

/**
 * Where sign-in codes come from:
 *  - 'cognito': Amazon Cognito sends the SMS and checks the code (production,
 *    and staging once its pool is set up);
 *  - 'mock': the API makes the code and hands it back in the response, for a
 *    developer's machine, CI and staging without Cognito. Never in production,
 *    whatever the environment says (config validation also refuses to boot
 *    production without Cognito; this is a second lock).
 * OTP_PROVIDER=mock forces the mock outside production even with Cognito set.
 */
export function otpProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): 'cognito' | 'mock' | 'none' {
  const production = env['NODE_ENV'] === 'production';
  const cognito = cognitoConfigFromEnv(env) !== null;
  if (!production && (env['OTP_PROVIDER'] ?? '').trim().toLowerCase() === 'mock') return 'mock';
  if (cognito) return 'cognito';
  return production ? 'none' : 'mock';
}

/**
 * Test environments with simulated codes hand the login code back in the
 * response, which lets anyone sign in as any number. OTP_DEV_ALLOWLIST limits
 * that to the team's own numbers (P0-05): any other number is refused before a
 * code exists. Empty = no restriction, for a developer's own machine.
 */
export function parseAllowlist(raw: string | undefined): ReadonlySet<string> {
  const out = new Set<string>();
  for (const part of (raw ?? '').split(/[,;]+/)) {
    const n = normaliseMzMsisdn(part);
    if (n !== null) out.add(n);
  }
  return out;
}

/**
 * The app stores' review teams sign in with one test number and a fixed code
 * (STORE_REVIEW_LOGIN = "841234567:123456", a secret the owner sets). That
 * number gets no SMS and skips the test-environment allowlist; every limit
 * and the five attempts per code still apply. Anything else, including the
 * placeholder, turns it off.
 */
export function parseStoreReviewLogin(
  raw: string | undefined,
): { phoneE164: string; code: string } | null {
  const m = /^\s*([+\d\s]+):(\d{6})\s*$/.exec(raw ?? '');
  if (!m) return null;
  const phoneE164 = normaliseMzMsisdn(m[1]!);
  const code = m[2]!;
  // A code anyone would try first is no code.
  if (phoneE164 === null || /^(\d)\1{5}$/.test(code) || code === '123456') return null;
  return { phoneE164, code };
}

/** The SMS text, set in the Cognito pool (infra/terraform/modules/cognito):
 *  Portuguese, and it names the platform. Kept here for the docs and tests. */
export const OTP_SMS_TEMPLATE = 'Nhonga: o seu código é {####}';

@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');

  private readonly limits: OtpLimits = otpLimitsFromEnv();
  private readonly devAllowlist = parseAllowlist(process.env['OTP_DEV_ALLOWLIST']);
  private readonly storeReview = parseStoreReviewLogin(process.env['STORE_REVIEW_LOGIN']);
  private readonly provider = otpProviderFromEnv();
  /** Cognito, when configured. Replaced in tests with a fake. */
  otpSender: SmsOtpSender | null = (() => {
    const cfg = cognitoConfigFromEnv();
    return cfg && this.provider === 'cognito' ? new CognitoSmsOtp(cfg) : null;
  })();

  /** Channels a person can ask for: SMS only (kept for older app versions). */
  otpChannels(): OtpChannel[] {
    return ['sms'];
  }

  private get mock(): boolean {
    return this.provider === 'mock' && process.env['NODE_ENV'] !== 'production';
  }

  constructor(@Inject(DB) private readonly db: Db) {}

  async requestOtp(phone: string, purpose: OtpPurpose = 'login'): Promise<OtpRequestResult> {
    // Mozambican mobile numbers only (+258 8x): normaliseMzMsisdn refuses
    // every other country, so no code is ever sent abroad.
    const phoneE164 = normaliseMzMsisdn(phone);
    if (phoneE164 === null) {
      throw new AuthError('invalid_phone', 'O número deve ter 9 dígitos e começar por 8.');
    }

    // The stores' review number: fixed code, nothing sent (see parseStoreReviewLogin).
    const review = this.storeReview?.phoneE164 === phoneE164 ? this.storeReview : null;

    // The allowlist guards the simulated codes only: that is the path that
    // hands the code back in the response.
    if (this.mock && !review && this.devAllowlist.size > 0 && !this.devAllowlist.has(phoneE164)) {
      throw new AuthError(
        'not_allowed',
        'Este ambiente de testes só aceita números autorizados pela equipa Nhonga.',
      );
    }

    // Limits counted in Postgres, so they hold across every API instance (SEC-02).
    const usage = await this.otpUsage(phoneE164);
    const breach = checkOtpLimits(usage, this.limits);
    if (breach !== null) {
      if (breach.kind === 'global_hour') {
        // Stable marker for a CloudWatch metric filter and alarm (SMS pumping).
        this.log.warn(`ALERT otp_global_limit_reached count=${usage.globalLastHour}`);
      } else if (breach.kind === 'global_day') {
        // The platform's daily ceiling (CloudWatch alarm "otp-daily-cap").
        this.log.warn(`ALERT otp_daily_cap_reached count=${usage.globalToday}`);
      } else {
        this.log.log(`otp_limited kind=${breach.kind}`);
      }
      throw new AuthError('rate_limited', breachMessage(breach));
    }

    const challengeId = randomUUID();
    const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);

    // Review number and simulated codes: the API's own code, hashed.
    if (review || this.mock) {
      const code = review ? review.code : generateOtpCode();
      await this.db.insert(otpChallenge).values({
        id: challengeId,
        phoneE164,
        codeHash: hashOtpCode(code),
        purpose,
        provider: 'local',
        maxAttempts: MAX_ATTEMPTS,
        expiresAt,
      });
      this.log.log(
        review
          ? 'otp_store_review code issued without SMS'
          : `[mock SMS] login code issued for …${phoneE164.slice(-3)}`,
      );
      return {
        challengeId,
        expiresInSeconds: OTP_TTL_SECONDS,
        channel: 'sms',
        codeLength: 6,
        ...(this.mock && !review ? { devCode: code } : {}),
      };
    }

    // Real SMS from Cognito. The row is written first, so the limits count
    // every attempt to send, even one Cognito refuses.
    const unavailable = () =>
      new AuthError(
        'sms_unavailable',
        'Não foi possível enviar o SMS agora. Tente de novo dentro de alguns minutos.',
      );
    await this.db.insert(otpChallenge).values({
      id: challengeId,
      phoneE164,
      codeHash: '',
      purpose,
      provider: 'cognito',
      maxAttempts: MAX_ATTEMPTS,
      expiresAt,
    });
    const burn = () =>
      this.db
        .update(otpChallenge)
        .set({ consumedAt: new Date() })
        .where(eq(otpChallenge.id, challengeId));
    if (!this.otpSender) {
      await burn();
      this.log.error('otp_unavailable Cognito is not configured');
      throw unavailable();
    }
    let sent: { session: string; codeLength: number };
    try {
      sent = await this.otpSender.start(phoneE164);
    } catch (e) {
      await burn();
      this.log.warn(`otp_send_failed ${e instanceof SmsOtpUnavailable ? e.message : 'error'}`);
      throw unavailable();
    }
    await this.db
      .update(otpChallenge)
      .set({ providerSession: sent.session })
      .where(eq(otpChallenge.id, challengeId));
    this.log.log('otp_sent channel=sms provider=cognito');
    return {
      challengeId,
      expiresInSeconds: OTP_TTL_SECONDS,
      channel: 'sms',
      codeLength: sent.codeLength,
    };
  }

  /**
   * Checks a code and consumes its challenge; returns the phone it proves.
   * A challenge only works for the purpose it was issued for, so a code sent
   * to confirm a number can never be turned into a sign-in, or the reverse.
   */
  private async consumeChallenge(
    challengeId: string,
    code: string,
    purpose: OtpPurpose,
  ): Promise<string> {
    // Claim one attempt atomically BEFORE checking the code (SEC-01). Concurrent
    // guesses each need their own row update, so at most max_attempts of them
    // ever get to compare a code, however many arrive at once.
    const claimed = await this.db
      .update(otpChallenge)
      .set({ attempts: sql`${otpChallenge.attempts} + 1` })
      .where(
        and(
          eq(otpChallenge.id, challengeId),
          eq(otpChallenge.purpose, purpose),
          sql`${otpChallenge.attempts} < ${otpChallenge.maxAttempts}`,
          isNull(otpChallenge.consumedAt),
          gt(otpChallenge.expiresAt, sql`now()`),
        ),
      )
      .returning({
        phoneE164: otpChallenge.phoneE164,
        codeHash: otpChallenge.codeHash,
        provider: otpChallenge.provider,
        providerSession: otpChallenge.providerSession,
      });
    const ch = claimed[0];
    if (ch === undefined) throw await this.whyNoAttempt(challengeId);

    const typed = code.trim();
    if (ch.provider === 'cognito') {
      if (!this.otpSender || !ch.providerSession) {
        throw new AuthError('expired', 'O código expirou. Peça um novo.');
      }
      const r = await this.otpSender.check(ch.phoneE164, ch.providerSession, typed);
      if (!r.ok) {
        if (r.reason === 'wrong_code') {
          throw new AuthError('wrong_code', 'Código incorreto. Verifique e tente novamente.');
        }
        // Cognito will not take another answer for this session.
        await this.db
          .update(otpChallenge)
          .set({ consumedAt: sql`now()` })
          .where(eq(otpChallenge.id, challengeId));
        if (r.reason === 'expired')
          throw new AuthError('expired', 'O código expirou. Peça um novo.');
        throw new AuthError(
          'sms_unavailable',
          'Não foi possível confirmar o código agora. Peça um novo dentro de alguns minutos.',
        );
      }
    } else if (!verifyOtpCode(typed, ch.codeHash)) {
      throw new AuthError('wrong_code', 'Código incorreto. Verifique e tente novamente.');
    }

    // Consume atomically: of two correct submissions racing, exactly one wins
    // and only that one gets a session.
    const consumed = await this.db
      .update(otpChallenge)
      .set({ consumedAt: sql`now()`, providerSession: null })
      .where(and(eq(otpChallenge.id, challengeId), isNull(otpChallenge.consumedAt)))
      .returning({ id: otpChallenge.id });
    if (consumed.length === 0) {
      throw new AuthError('challenge_not_found', 'Este código já foi usado. Comece de novo.');
    }
    return ch.phoneE164;
  }

  async verifyOtp(
    challengeId: string,
    code: string,
    referralCode?: string,
    transferConsent = false,
  ): Promise<VerifyResult> {
    const phoneE164 = await this.consumeChallenge(challengeId, code, 'login');
    const { user, created } = await this.upsertUser(phoneE164);
    const session = await this.issueSession(user);
    if (transferConsent) await this.recordTransferConsent(user.id);

    // Referral attribution happens once, only for a brand-new account. Never let
    // it break sign-in.
    if (created && referralCode) {
      await this.recordReferral(user.id, referralCode).catch((e) =>
        this.log.warn(`referral attribution failed: ${e instanceof Error ? e.message : e}`),
      );
    }
    return session;
  }

  /**
   * The person agreed that their data is handled outside Mozambique (LEGAL-01).
   * The first date is the one kept: agreeing again changes nothing.
   */
  async recordTransferConsent(userId: string): Promise<void> {
    await this.db
      .update(appUser)
      .set({ dataTransferConsentAt: sql`coalesce(${appUser.dataTransferConsentAt}, now())` })
      .where(eq(appUser.id, userId));
  }

  /** Opens a session for a user who has just proved who they are. */
  async issueSession(user: AuthUser): Promise<VerifyResult> {
    const token = newSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 3600 * 1000);
    await this.db.insert(refreshToken).values({
      id: randomUUID(),
      userId: user.id,
      tokenHash: token.hash,
      familyId: randomUUID(),
      deviceLabel: 'web',
      expiresAt,
    });
    return { sessionToken: token.raw, expiresAt: expiresAt.toISOString(), user };
  }

  private async otpUsage(phoneE164: string) {
    const rows = await this.db
      .select({
        lastAt: sql<Date | null>`max(${otpChallenge.createdAt}) filter (where ${otpChallenge.phoneE164} = ${phoneE164})`,
        lastHour: sql<number>`count(*) filter (where ${otpChallenge.phoneE164} = ${phoneE164} and ${otpChallenge.createdAt} > now() - interval '1 hour')::int`,
        today: sql<number>`count(*) filter (where ${otpChallenge.phoneE164} = ${phoneE164})::int`,
        globalHour: sql<number>`count(*) filter (where ${otpChallenge.createdAt} > now() - interval '1 hour')::int`,
        globalDay: sql<number>`count(*)::int`,
      })
      .from(otpChallenge)
      .where(gt(otpChallenge.createdAt, sql`now() - interval '24 hours'`));
    const r = rows[0];
    const lastAt = r?.lastAt ? new Date(r.lastAt) : null;
    return {
      secondsSinceLast: lastAt === null ? null : (Date.now() - lastAt.getTime()) / 1000,
      perNumberLastHour: r?.lastHour ?? 0,
      perNumberToday: r?.today ?? 0,
      globalLastHour: r?.globalHour ?? 0,
      globalToday: r?.globalDay ?? 0,
    };
  }

  /** Explains why no attempt could be claimed, for the user-facing message. */
  private async whyNoAttempt(challengeId: string): Promise<AuthError> {
    const rows = await this.db
      .select({
        attempts: otpChallenge.attempts,
        maxAttempts: otpChallenge.maxAttempts,
        expiresAt: otpChallenge.expiresAt,
        consumedAt: otpChallenge.consumedAt,
      })
      .from(otpChallenge)
      .where(eq(otpChallenge.id, challengeId))
      .limit(1);
    const ch = rows[0];
    if (ch === undefined) {
      return new AuthError('challenge_not_found', 'Pedido de código inválido. Comece de novo.');
    }
    if (ch.consumedAt !== null) {
      return new AuthError('challenge_not_found', 'Este código já foi usado. Comece de novo.');
    }
    if (ch.attempts >= ch.maxAttempts) {
      return new AuthError('too_many_attempts', 'Demasiadas tentativas. Peça um novo código.');
    }
    return new AuthError('expired', 'O código expirou. Peça um novo.');
  }

  /**
   * The signed-in user, who must have a confirmed number (sign-in standard of
   * 20 Dec 2026). Every feature resolves the user through here, so an account
   * without one (opened with Google/Facebook/Apple, or older) can do nothing
   * until it confirms one: `phone_required`.
   */
  async me(rawToken: string | null): Promise<AuthUser> {
    const user = await this.session(rawToken);
    if (!user.phoneVerified) throw new AuthError('phone_required', PHONE_REQUIRED_MESSAGE);
    return user;
  }

  /**
   * The signed-in user, with or without a confirmed number. Only for what such
   * an account may still do: see itself, confirm a number, link or unlink a
   * provider, agree to the terms, download or delete its data, sign out.
   */
  async session(rawToken: string | null): Promise<AuthUser> {
    const userId = await this.userIdForToken(rawToken);
    const rows = await this.db
      .select()
      .from(appUser)
      .where(and(eq(appUser.id, userId), eq(appUser.status, 'active')))
      .limit(1);
    const u = rows[0];
    if (u === undefined) throw new AuthError('unauthenticated', 'Sessão inválida.');
    return toAuthUser(u, await this.providersOf(u.id));
  }

  private async providersOf(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ provider: userIdentity.provider })
      .from(userIdentity)
      .where(eq(userIdentity.userId, userId));
    return rows.map((r) => r.provider).sort();
  }

  /** The signed-in user's id; the account must have a confirmed number. */
  async requireUserId(rawToken: string | null): Promise<string> {
    return (await this.me(rawToken)).id;
  }

  /** The signed-in user's id, confirmed number or not (see session()). */
  async sessionUserId(rawToken: string | null): Promise<string> {
    return (await this.session(rawToken)).id;
  }

  /** Step 1 of adding a number to an account, or changing the one it has
   *  (AUTH-10, ACC-02). */
  async requestPhoneLink(rawToken: string | null, phone: string): Promise<OtpRequestResult> {
    await this.session(rawToken);
    return this.requestOtp(phone, 'verify_phone');
  }

  /**
   * Step 2: the code proves the number is theirs.
   *
   * When the number already has a Nhonga account:
   *  - an account just opened with Google/Facebook/Apple (pending_phone_since
   *    set, nothing in it yet, since it could do nothing without a number) is
   *    folded into the number's account: its provider is linked there, it is
   *    closed, and a session for the number's account comes back;
   *  - any other account is refused, as before: joining two accounts that
   *    both have a history is not something one code should do.
   */
  async verifyPhoneLink(
    rawToken: string | null,
    challengeId: string,
    code: string,
  ): Promise<PhoneLinkResult> {
    const userId = await this.userIdForToken(rawToken);
    const phoneE164 = await this.consumeChallenge(challengeId, code, 'verify_phone');
    const inUse = () =>
      new AuthError(
        'phone_in_use',
        'Este número já tem uma conta Nhonga. Termine a sessão e entre com o número, ou use outro.',
      );
    const owner = (
      await this.db
        .select({ id: appUser.id, status: appUser.status })
        .from(appUser)
        .where(eq(appUser.phoneE164, phoneE164))
        .limit(1)
    )[0];
    const before = (
      await this.db
        .select({ phoneE164: appUser.phoneE164, pendingPhoneSince: appUser.pendingPhoneSince })
        .from(appUser)
        .where(eq(appUser.id, userId))
        .limit(1)
    )[0];
    if (owner && owner.id !== userId) {
      if (before?.pendingPhoneSince == null || before.phoneE164 !== null) throw inUse();
      return this.foldIntoPhoneAccount(userId, owner);
    }
    try {
      await this.db
        .update(appUser)
        .set({
          phoneE164,
          phoneVerifiedAt: new Date(),
          pendingPhoneSince: null,
          updatedAt: new Date(),
        })
        .where(eq(appUser.id, userId));
    } catch (e) {
      // Two accounts confirming the same number at once: the unique index decides.
      if ((e as { code?: string }).code === '23505') throw inUse();
      throw e;
    }
    // The sign-in number changed (ACC-02): every other session ends, so a
    // phone or browser still signed in under the old number is signed out.
    // This session stays, since it is the one that just proved the new number.
    if (before?.phoneE164 && before.phoneE164 !== phoneE164 && rawToken) {
      await this.db
        .update(refreshToken)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(refreshToken.userId, userId),
            isNull(refreshToken.revokedAt),
            ne(refreshToken.tokenHash, hashSessionToken(rawToken)),
          ),
        );
      this.log.log(`phone_changed user=${userId}`);
    }
    return this.session(rawToken);
  }

  /** See verifyPhoneLink: the provider moves to the number's account. */
  private async foldIntoPhoneAccount(
    pendingId: string,
    owner: { id: string; status: string },
  ): Promise<PhoneLinkResult> {
    if (owner.status !== 'active') {
      throw new AuthError(
        'not_allowed',
        'Esta conta está suspensa. Contacte o apoio da Nhonga se acha que é um engano.',
      );
    }
    await this.db.transaction(async (tx) => {
      const mine = await tx
        .select({ provider: userIdentity.provider })
        .from(userIdentity)
        .where(eq(userIdentity.userId, pendingId));
      const theirs = new Set(
        (
          await tx
            .select({ provider: userIdentity.provider })
            .from(userIdentity)
            .where(eq(userIdentity.userId, owner.id))
        ).map((r) => r.provider),
      );
      if (mine.some((m) => theirs.has(m.provider))) {
        throw new AuthError(
          'identity_in_use',
          'Este número já tem uma conta Nhonga ligada a outra conta deste serviço. Entre com o número.',
        );
      }
      await tx
        .update(userIdentity)
        .set({ userId: owner.id })
        .where(eq(userIdentity.userId, pendingId));
      const consent = (
        await tx
          .select({ at: appUser.dataTransferConsentAt })
          .from(appUser)
          .where(eq(appUser.id, pendingId))
      )[0]?.at;
      if (consent) {
        await tx
          .update(appUser)
          .set({
            dataTransferConsentAt: sql`coalesce(${appUser.dataTransferConsentAt}, ${consent})`,
          })
          .where(eq(appUser.id, owner.id));
      }
      // The empty account is closed, not erased (it never held anything).
      await tx
        .update(appUser)
        .set({
          status: 'deleted',
          deletedAt: new Date(),
          pendingPhoneSince: null,
          updatedAt: new Date(),
        })
        .where(eq(appUser.id, pendingId));
      await tx
        .update(refreshToken)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshToken.userId, pendingId), isNull(refreshToken.revokedAt)));
    });
    this.log.log(`provider_linked_to_phone_account from=${pendingId} to=${owner.id}`);
    const user = toAuthUser(
      (await this.db.select().from(appUser).where(eq(appUser.id, owner.id)).limit(1))[0]!,
      await this.providersOf(owner.id),
    );
    const s = await this.issueSession(user);
    return { ...user, session: { sessionToken: s.sessionToken, expiresAt: s.expiresAt } };
  }

  async logout(rawToken: string | null): Promise<void> {
    if (!rawToken) return;
    await this.db
      .update(refreshToken)
      .set({ revokedAt: new Date() })
      .where(eq(refreshToken.tokenHash, hashSessionToken(rawToken)));
  }

  private async userIdForToken(rawToken: string | null): Promise<string> {
    if (!rawToken) throw new AuthError('unauthenticated', 'Inicie sessão para continuar.');
    const hash = hashSessionToken(rawToken);
    const rows = await this.db
      .select({ userId: refreshToken.userId })
      .from(refreshToken)
      .where(
        and(
          eq(refreshToken.tokenHash, hash),
          isNull(refreshToken.revokedAt),
          gt(refreshToken.expiresAt, new Date()),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (row === undefined)
      throw new AuthError('unauthenticated', 'Sessão expirada. Inicie sessão.');
    return row.userId;
  }

  private async upsertUser(phoneE164: string): Promise<{ user: AuthUser; created: boolean }> {
    const existing = await this.db
      .select()
      .from(appUser)
      .where(and(eq(appUser.phoneE164, phoneE164), isNull(appUser.deletedAt)))
      .limit(1);
    if (existing[0]) {
      if (existing[0].status !== 'active') {
        throw new AuthError(
          'not_allowed',
          'Esta conta está suspensa. Contacte o apoio da Nhonga se acha que é um engano.',
        );
      }
      if (existing[0].phoneVerifiedAt === null) {
        await this.db
          .update(appUser)
          .set({ phoneVerifiedAt: new Date() })
          .where(eq(appUser.id, existing[0].id));
      }
      return {
        user: toAuthUser(
          { ...existing[0], phoneVerifiedAt: existing[0].phoneVerifiedAt ?? new Date() },
          await this.providersOf(existing[0].id),
        ),
        created: false,
      };
    }

    const id = randomUUID();
    const displayName = `Cliente ${phoneE164.slice(-4)}`;
    await this.db
      .insert(appUser)
      .values({ id, phoneE164, displayName, phoneVerifiedAt: new Date(), status: 'active' })
      .onConflictDoNothing({ target: appUser.phoneE164 });
    const rows = await this.db
      .select()
      .from(appUser)
      .where(eq(appUser.phoneE164, phoneE164))
      .limit(1);
    // onConflictDoNothing means a race could find an existing row — treat a row
    // whose id matches the one we generated as the freshly created account.
    return { user: toAuthUser(rows[0]!, []), created: rows[0]!.id === id };
  }

  // ── Referrals (H) ─────────────────────────────────────────────────
  /** Referral attribution for a brand-new account. Never breaks a sign-in. */
  async attributeReferral(userId: string, code: string): Promise<void> {
    await this.recordReferral(userId, code).catch((e) =>
      this.log.warn(`referral attribution failed: ${e instanceof Error ? e.message : e}`),
    );
  }

  /** The short invite code for a user id: the first UUID block, uppercased. */
  private static codeForUser(id: string): string {
    return id.replace(/-/g, '').slice(0, 8).toUpperCase();
  }

  /** Attribute a new signup to the referrer the code resolves to. The reward
   *  comes later, when the friend publishes (GROW-08, referral-rewards.ts). */
  private async recordReferral(referredUserId: string, rawCode: string): Promise<void> {
    const code = rawCode
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 8)
      .toLowerCase();
    if (code.length !== 8) return;
    // The code is the first UUID segment — match a user whose id starts with it.
    const referrer = (
      await this.db
        .select({ id: appUser.id })
        .from(appUser)
        .where(sql`replace(${appUser.id}::text, '-', '') like ${`${code}%`}`)
        .limit(1)
    )[0];
    if (!referrer || referrer.id === referredUserId) return;
    await this.db
      .insert(referral)
      .values({
        id: randomUUID(),
        referrerUserId: referrer.id,
        referredUserId,
        code: code.toUpperCase(),
        rewardPoints: 0,
        status: 'joined',
      })
      .onConflictDoNothing({ target: referral.referredUserId });
  }

  /** A signed-in user's referral stats (as a referrer). */
  async referralSummary(rawToken: string | null): Promise<{
    code: string;
    friends: number;
    sellers: number;
    highlights: number;
    rewarded: number;
    pointsEarned: number;
  }> {
    const userId = await this.userIdForToken(rawToken);
    const rows = await this.db
      .select({ status: referral.status, points: referral.rewardPoints, at: referral.rewardedAt })
      .from(referral)
      .where(eq(referral.referrerUserId, userId));
    const highlights = rows.filter((r) => r.status === 'rewarded' && r.at !== null).length;
    return {
      code: AuthService.codeForUser(userId),
      friends: rows.length,
      sellers: rows.filter((r) => r.status === 'earned' || (r.status === 'rewarded' && r.at))
        .length,
      highlights,
      rewarded: rows.filter((r) => r.status === 'rewarded').length,
      // Points given to sign-ups before GROW-08.
      pointsEarned: rows.reduce((n, r) => n + (r.points ?? 0), 0),
    };
  }
}

export function toAuthUser(
  u: {
    id: string;
    phoneE164: string | null;
    displayName: string;
    email: string | null;
    phoneVerifiedAt: Date | null;
  },
  providers: readonly string[],
): AuthUser {
  return {
    id: u.id,
    phoneE164: u.phoneE164,
    displayName: u.displayName,
    email: u.email,
    phoneVerified: u.phoneE164 !== null && u.phoneVerifiedAt !== null,
    providers,
  };
}
