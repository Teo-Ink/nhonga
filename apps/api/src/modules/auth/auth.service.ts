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
import { createSmsSender, type SmsSender } from '../notifications/sms.sender.js';
import { smsValue } from '../../config/config.schema.js';
import { WhatsAppOtpSender, whatsAppConfigFromEnv } from '../notifications/whatsapp.sender.js';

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
      // AUTH-13: WhatsApp refused the code and there is no SMS to fall back on.
      | 'whatsapp_unavailable'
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
  /** Null for an account opened with Google/Facebook that has not confirmed a
   *  number yet (AUTH-10). Selling and SMS alerts need one. */
  readonly phoneE164: string | null;
  readonly displayName: string;
  readonly email: string | null;
  readonly phoneVerified: boolean;
  /** Linked sign-in providers, e.g. ["google"]. */
  readonly providers: readonly string[];
}

export type OtpPurpose = 'login' | 'verify_phone';

export type OtpChannel = 'whatsapp' | 'sms';

export interface OtpRequestResult {
  readonly challengeId: string;
  readonly expiresInSeconds: number;
  /** How the code was sent, so the page can say where to look for it. */
  readonly channel: OtpChannel;
  /** The SMS carries this app's mark: Android hands it over without asking. */
  readonly autoRead?: boolean;
  /** Present only in mock SMS mode, so the flow is testable without a gateway. */
  readonly devCode?: string;
}

export interface VerifyResult {
  readonly sessionToken: string;
  readonly expiresAt: string;
  readonly user: AuthUser;
}

const OTP_TTL_SECONDS = 600; // 10 minutes
/** A session lasts this long after its last use, and never longer than the
 *  maximum: each new sign-in with a number is a paid SMS (AUD-68). */
const SESSION_TTL_DAYS = 30;
const SESSION_MAX_DAYS = 180;
const DAY_MS = 24 * 3600 * 1000;
const MAX_ATTEMPTS = 5;

/** Whether SMS is mocked. In mock mode we log the code and return it for testing. */
// Never mock in production, whatever SMS_MODE says (config validation also
// refuses to boot production with SMS_MODE=mock; this is a second lock).
const SMS_MOCK =
  process.env['NODE_ENV'] !== 'production' && (process.env['SMS_MODE'] ?? 'mock') !== 'live';

/**
 * Test environments (staging) with mocked SMS hand the login code back in the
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

export function otpSmsText(code: string, mark = ''): string {
  const text = `Nhonga: o seu código é ${code}. Válido 10 minutos. Não o partilhe com ninguém.`;
  return mark ? `${text}\n\n${mark}` : text;
}

/** What asked for the code, so that it can fill itself in (AUTH-15). */
export interface OtpReader {
  readonly web?: boolean;
  readonly appHash?: string;
}

/**
 * The last line of the SMS, which says who may read the code: the website
 * (`@nhonga.co.mz #123456`), or the Android app by the hash of its signature.
 * Only hashes in OTP_APP_HASHES are used: with any other, a hostile app on the
 * same phone could ask for a code and have Android hand it over silently.
 */
export function otpSmsMark(
  code: string,
  reader: OtpReader,
  env: Record<string, string | undefined> = process.env,
): { mark: string; autoRead: boolean } {
  if (reader.appHash) {
    const known = (env['OTP_APP_HASHES'] ?? '').split(/[,;\s]+/).includes(reader.appHash);
    return known ? { mark: reader.appHash, autoRead: true } : { mark: '', autoRead: false };
  }
  if (reader.web) {
    const host = /^https:\/\/([a-z0-9.-]+)\/?$/i.exec(env['PUBLIC_WEB_URL'] ?? '')?.[1];
    if (host) return { mark: `@${host} #${code}`, autoRead: false };
  }
  return { mark: '', autoRead: false };
}

@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');

  private readonly limits: OtpLimits = otpLimitsFromEnv();
  private readonly devAllowlist = parseAllowlist(process.env['OTP_DEV_ALLOWLIST']);
  private readonly storeReview = parseStoreReviewLogin(process.env['STORE_REVIEW_LOGIN']);
  private readonly sms: SmsSender = createSmsSender({
    mode: SMS_MOCK ? 'mock' : 'live',
    gatewayUrl: smsValue(process.env['SMS_GATEWAY_URL']),
    gatewayToken: smsValue(process.env['SMS_GATEWAY_TOKEN']),
    senderId: process.env['SMS_SENDER_ID'] ?? null,
    provider: process.env['SMS_PROVIDER'] ?? null,
    senderFallback: process.env['SMS_SENDER_FALLBACK'] ?? null,
  });
  /** WhatsApp is offered only when its credentials and template are set. */
  private readonly whatsapp: WhatsAppOtpSender | null = (() => {
    const cfg = whatsAppConfigFromEnv();
    return cfg ? new WhatsAppOtpSender(cfg) : null;
  })();

  /** Channels a person can ask for, in the order the page should offer them. */
  otpChannels(): OtpChannel[] {
    if (!this.whatsapp) return ['sms'];
    // Production without an SMS contract (AUTH-13): WhatsApp only, so nobody
    // is offered a channel that cannot deliver.
    return this.smsUsable ? ['whatsapp', 'sms'] : ['whatsapp'];
  }

  /** SMS can deliver a code: a real gateway, or the simulated one in tests. */
  private get smsUsable(): boolean {
    return SMS_MOCK || this.sms.live;
  }

  constructor(@Inject(DB) private readonly db: Db) {}

  async requestOtp(
    phone: string,
    purpose: OtpPurpose = 'login',
    wanted?: OtpChannel,
    reader: OtpReader = {},
  ): Promise<OtpRequestResult> {
    const phoneE164 = normaliseMzMsisdn(phone);
    if (phoneE164 === null) {
      throw new AuthError('invalid_phone', 'O número deve ter 9 dígitos e começar por 8.');
    }

    // The stores' review number: fixed code, nothing sent (see parseStoreReviewLogin).
    const review = this.storeReview?.phoneE164 === phoneE164 ? this.storeReview : null;

    // WhatsApp first when it is configured, unless the person asked for SMS.
    // Without an SMS contract, WhatsApp is the only way (AUTH-13).
    const smsWanted = wanted === 'sms' && this.smsUsable;
    let channel: OtpChannel = this.whatsapp && !smsWanted && !review ? 'whatsapp' : 'sms';

    // No SMS contract and no WhatsApp yet (AUTH-13): say so before anything is
    // stored, and point to the sign-ins that work.
    if (channel === 'sms' && !review && !SMS_MOCK && !this.sms.live) {
      throw new AuthError(
        'sms_unavailable',
        'A entrada com o número de telemóvel ainda não está disponível. Entre com Google ou Facebook.',
      );
    }

    // The allowlist guards the simulated SMS only: that is the path that hands
    // the code back in the response. A real WhatsApp message goes to the phone.
    if (
      channel === 'sms' &&
      SMS_MOCK &&
      !review &&
      this.devAllowlist.size > 0 &&
      !this.devAllowlist.has(phoneE164)
    ) {
      throw new AuthError(
        'not_allowed',
        'Este ambiente de testes só aceita números autorizados pela equipa Nhonga.',
      );
    }

    const code = review ? review.code : generateOtpCode();
    const challengeId = randomUUID();
    // Limits counted in Postgres, so they hold across every API instance (SEC-02).
    // One request at a time per number: requests sent together each saw the
    // count before the others and all got a code, each one a paid message to
    // somebody's phone (AUD-60).
    const { usage, breach } = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`otp:${phoneE164}`}))`);
      const seen = await this.otpUsage(phoneE164, tx as unknown as Db);
      const over = checkOtpLimits(seen, this.limits);
      if (over === null) {
        await tx.insert(otpChallenge).values({
          id: challengeId,
          phoneE164,
          codeHash: hashOtpCode(code),
          purpose,
          maxAttempts: MAX_ATTEMPTS,
          expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000),
        });
      }
      return { usage: seen, breach: over };
    });
    if (breach !== null) {
      if (breach.kind === 'global_hour') {
        // Stable marker for a CloudWatch metric filter and alarm (SMS pumping).
        this.log.warn(`ALERT otp_global_limit_reached count=${usage.globalLastHour}`);
      } else {
        this.log.log(`otp_limited kind=${breach.kind}`);
      }
      throw new AuthError('rate_limited', breachMessage(breach));
    }

    const { mark, autoRead } = otpSmsMark(code, reader);
    const burn = async (): Promise<void> => {
      // Nothing reached the phone: burn the challenge so it cannot be guessed.
      await this.db
        .update(otpChallenge)
        .set({ consumedAt: new Date() })
        .where(eq(otpChallenge.id, challengeId));
    };

    if (channel === 'whatsapp' && this.whatsapp) {
      const wa = await this.whatsapp.sendCode(phoneE164, code);
      if (!wa.sent) {
        // Meta refused it. With a real SMS gateway, send the same code by SMS;
        // without one, say so instead of leaving the person waiting.
        if (SMS_MOCK) {
          await burn();
          throw new AuthError(
            'sms_unavailable',
            'Não foi possível enviar o código por WhatsApp. Tente receber por SMS.',
          );
        }
        if (!this.sms.live) {
          // No SMS contract (AUTH-13): say what to do instead of failing later.
          await burn();
          throw new AuthError(
            'whatsapp_unavailable',
            'Não foi possível enviar o código por WhatsApp. Confirme que este número tem WhatsApp, ou entre com Google ou Facebook.',
          );
        }
        this.log.log('otp_fallback from=whatsapp to=sms');
        channel = 'sms';
      }
    }

    if (review) {
      this.log.log('otp_store_review code issued without SMS');
    } else if (channel === 'sms') {
      if (SMS_MOCK) {
        this.log.log(`[mock SMS] login code issued for …${phoneE164.slice(-3)}`);
      } else {
        const res = await this.sms.send(phoneE164, otpSmsText(code, mark));
        if (!res.sent || res.channel !== 'live') {
          await burn();
          throw new AuthError(
            'sms_unavailable',
            'Não foi possível enviar o SMS agora. Tente de novo dentro de alguns minutos.',
          );
        }
      }
    }
    this.log.log(`otp_sent channel=${channel}`);
    // Not a secret: how a new signing key is found and added to OTP_APP_HASHES.
    if (reader.appHash && !autoRead) this.log.log(`otp_app_hash_unknown hash=${reader.appHash}`);

    return {
      challengeId,
      expiresInSeconds: OTP_TTL_SECONDS,
      channel,
      ...(autoRead && channel === 'sms' ? { autoRead: true } : {}),
      ...(SMS_MOCK && channel === 'sms' && !review ? { devCode: code } : {}),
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
      .returning({ phoneE164: otpChallenge.phoneE164, codeHash: otpChallenge.codeHash });
    const ch = claimed[0];
    if (ch === undefined) throw await this.whyNoAttempt(challengeId);

    if (!verifyOtpCode(code.trim(), ch.codeHash)) {
      throw new AuthError('wrong_code', 'Código incorreto. Verifique e tente novamente.');
    }

    // Consume atomically: of two correct submissions racing, exactly one wins
    // and only that one gets a session.
    const consumed = await this.db
      .update(otpChallenge)
      .set({ consumedAt: sql`now()` })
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
    const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * DAY_MS);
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

  private async otpUsage(phoneE164: string, db: Db = this.db) {
    const rows = await db
      .select({
        lastAt: sql<Date | null>`max(${otpChallenge.createdAt}) filter (where ${otpChallenge.phoneE164} = ${phoneE164})`,
        inWindow: sql<number>`count(*) filter (where ${otpChallenge.phoneE164} = ${phoneE164} and ${otpChallenge.createdAt} > now() - make_interval(secs => ${OTP_TTL_SECONDS}))::int`,
        today: sql<number>`count(*) filter (where ${otpChallenge.phoneE164} = ${phoneE164} and ${otpChallenge.createdAt} > now() - interval '24 hours')::int`,
        globalHour: sql<number>`count(*) filter (where ${otpChallenge.createdAt} > now() - interval '1 hour')::int`,
      })
      .from(otpChallenge)
      .where(gt(otpChallenge.createdAt, sql`now() - interval '24 hours'`));
    const r = rows[0];
    const lastAt = r?.lastAt ? new Date(r.lastAt) : null;
    return {
      secondsSinceLast: lastAt === null ? null : (Date.now() - lastAt.getTime()) / 1000,
      perNumberInWindow: r?.inWindow ?? 0,
      perNumberToday: r?.today ?? 0,
      globalLastHour: r?.globalHour ?? 0,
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

  async me(rawToken: string | null): Promise<AuthUser> {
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

  /** The signed-in user's id, for the sibling services of this module. */
  async requireUserId(rawToken: string | null): Promise<string> {
    return this.userIdForToken(rawToken);
  }

  /** Step 1 of adding a number to an account, or changing the one it has
   *  (AUTH-10, ACC-02). */
  async requestPhoneLink(
    rawToken: string | null,
    phone: string,
    reader: OtpReader = {},
  ): Promise<OtpRequestResult> {
    await this.userIdForToken(rawToken);
    return this.requestOtp(phone, 'verify_phone', undefined, reader);
  }

  /**
   * Step 2: the code proves the number is theirs. A number that already has a
   * Nhonga account is refused: joining two accounts is not something a code
   * sent to one of them should be able to do.
   */
  async verifyPhoneLink(
    rawToken: string | null,
    challengeId: string,
    code: string,
  ): Promise<AuthUser> {
    const userId = await this.userIdForToken(rawToken);
    const phoneE164 = await this.consumeChallenge(challengeId, code, 'verify_phone');
    const inUse = () =>
      new AuthError(
        'phone_in_use',
        'Este número já tem uma conta Nhonga. Termine a sessão e entre com o número, ou use outro.',
      );
    const owner = await this.db
      .select({ id: appUser.id })
      .from(appUser)
      .where(eq(appUser.phoneE164, phoneE164))
      .limit(1);
    if (owner[0] && owner[0].id !== userId) throw inUse();
    const before = (
      await this.db
        .select({ phoneE164: appUser.phoneE164 })
        .from(appUser)
        .where(eq(appUser.id, userId))
        .limit(1)
    )[0];
    try {
      await this.db
        .update(appUser)
        .set({ phoneE164, phoneVerifiedAt: new Date(), updatedAt: new Date() })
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
    return this.me(rawToken);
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
      .select({
        userId: refreshToken.userId,
        expiresAt: refreshToken.expiresAt,
        createdAt: refreshToken.createdAt,
      })
      .from(refreshToken)
      // A suspended account has no session, even one opened before (AUD-62).
      .innerJoin(appUser, and(eq(appUser.id, refreshToken.userId), eq(appUser.status, 'active')))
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
    // Used again: it lasts another month from today, written at most once a day.
    const until = Math.min(
      Date.now() + SESSION_TTL_DAYS * DAY_MS,
      row.createdAt.getTime() + SESSION_MAX_DAYS * DAY_MS,
    );
    if (until - row.expiresAt.getTime() > DAY_MS) {
      await this.db
        .update(refreshToken)
        .set({ expiresAt: new Date(until) })
        .where(and(eq(refreshToken.tokenHash, hash), isNull(refreshToken.revokedAt)))
        .catch(() => undefined); // still signed in; the next request tries again
    }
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
