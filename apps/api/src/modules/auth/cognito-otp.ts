/**
 * Sign-in codes by SMS from Amazon Cognito (owner's decision, 20 Dec 2026).
 *
 * Nhonga has its own Cognito user pool (never shared with Bequissa or
 * Camilink), on the Essentials plan, with passwordless sign-in: the app client
 * allows `ALLOW_USER_AUTH` and the pool's first factor is `SMS_OTP`. Cognito
 * generates the code, sends the SMS ("Nhonga: o seu código é …") and checks
 * it. Nhonga keeps its own sessions: the API asks Cognito whether the code is
 * right and, when it is, issues a Nhonga session as before.
 *
 * Only this server talks to Cognito, with the admin operations (signed with
 * the API task's IAM role) and the app client's secret, so nobody can ask the
 * pool for an SMS without going through the API's limits (otp-limits.ts).
 *
 * There are no passwords: a number seen for the first time gets a Cognito
 * user without one (AdminCreateUser, no invitation message); the first correct
 * code marks the number verified there too.
 */
import { createHmac } from 'node:crypto';
import {
  AdminCreateUserCommand,
  AdminInitiateAuthCommand,
  AdminRespondToAuthChallengeCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { decodeJwtClaims } from './social-providers.js';

export interface CognitoOtpConfig {
  readonly region: string;
  readonly userPoolId: string;
  readonly clientId: string;
  readonly clientSecret: string;
}

const PLACEHOLDER = /^(definir|changeme|todo|xxx|unset)/i;

/** The Cognito settings, or null when any is missing or still a placeholder. */
export function cognitoConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): CognitoOtpConfig | null {
  const userPoolId = env['COGNITO_USER_POOL_ID']?.trim() ?? '';
  const clientId = env['COGNITO_CLIENT_ID']?.trim() ?? '';
  const clientSecret = env['COGNITO_CLIENT_SECRET']?.trim() ?? '';
  // The pool id starts with its region: "af-south-1_AbC123".
  const m = /^([a-z]{2}(?:-[a-z]+)+-\d)_[A-Za-z0-9]+$/.exec(userPoolId);
  if (!m || !clientId || !clientSecret) return null;
  if ([userPoolId, clientId, clientSecret].some((v) => PLACEHOLDER.test(v))) return null;
  return {
    region: env['COGNITO_REGION']?.trim() || m[1]!,
    userPoolId,
    clientId,
    clientSecret,
  };
}

/** SECRET_HASH that Cognito asks for when the app client has a secret. */
export function secretHash(cfg: CognitoOtpConfig, username: string): string {
  return createHmac('sha256', cfg.clientSecret)
    .update(username + cfg.clientId)
    .digest('base64');
}

export type CodeCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'wrong_code' | 'expired' | 'unavailable' };

/** What AuthService needs from the code sender; the tests use a fake. */
export interface SmsOtpSender {
  /** Sends a code to the number. Returns Cognito's session for the answer and
   *  the code's length (Cognito's sign-in codes have 8 digits). */
  start(phoneE164: string): Promise<{ session: string; codeLength: number }>;
  /** Checks a code typed by the person against the session from start(). */
  check(phoneE164: string, session: string, code: string): Promise<CodeCheck>;
}

/** Cognito refused to send, or could not be reached. */
export class SmsOtpUnavailable extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = 'SmsOtpUnavailable';
  }
}

interface SdkError {
  name?: string;
}
const errName = (e: unknown): string => (e as SdkError)?.name ?? 'Error';

type Send = (command: object) => Promise<Record<string, unknown>>;

export class CognitoSmsOtp implements SmsOtpSender {
  private readonly send: Send;

  constructor(
    private readonly cfg: CognitoOtpConfig,
    send?: Send,
  ) {
    if (send) {
      this.send = send;
    } else {
      const client = new CognitoIdentityProviderClient({ region: cfg.region });
      this.send = (command) =>
        client.send(command as never) as unknown as Promise<Record<string, unknown>>;
    }
  }

  private initiate(phoneE164: string) {
    return this.send(
      new AdminInitiateAuthCommand({
        UserPoolId: this.cfg.userPoolId,
        ClientId: this.cfg.clientId,
        AuthFlow: 'USER_AUTH',
        AuthParameters: {
          USERNAME: phoneE164,
          PREFERRED_CHALLENGE: 'SMS_OTP',
          SECRET_HASH: secretHash(this.cfg, phoneE164),
        },
      }),
    );
  }

  async start(phoneE164: string): Promise<{ session: string; codeLength: number }> {
    let res: Record<string, unknown>;
    try {
      res = await this.initiate(phoneE164);
    } catch (e) {
      if (errName(e) !== 'UserNotFoundException') {
        throw new SmsOtpUnavailable(`initiate ${errName(e)}`);
      }
      // First time this number signs in: a passwordless Cognito user, no
      // invitation SMS (the code below is the only message).
      try {
        await this.send(
          new AdminCreateUserCommand({
            UserPoolId: this.cfg.userPoolId,
            Username: phoneE164,
            UserAttributes: [{ Name: 'phone_number', Value: phoneE164 }],
            MessageAction: 'SUPPRESS',
          }),
        );
      } catch (ce) {
        // Two first requests racing: the other one created it.
        if (errName(ce) !== 'UsernameExistsException') {
          throw new SmsOtpUnavailable(`create ${errName(ce)}`);
        }
      }
      try {
        res = await this.initiate(phoneE164);
      } catch (e2) {
        throw new SmsOtpUnavailable(`initiate ${errName(e2)}`);
      }
    }
    const session = typeof res['Session'] === 'string' ? res['Session'] : '';
    if (res['ChallengeName'] !== 'SMS_OTP' || !session) {
      // Anything else (no SMS_OTP in the pool, MFA turned on for this user)
      // is a configuration problem, not something the person can fix.
      throw new SmsOtpUnavailable(`unexpected challenge ${String(res['ChallengeName'])}`);
    }
    return { session, codeLength: 8 };
  }

  async check(phoneE164: string, session: string, code: string): Promise<CodeCheck> {
    let res: Record<string, unknown>;
    try {
      res = await this.send(
        new AdminRespondToAuthChallengeCommand({
          UserPoolId: this.cfg.userPoolId,
          ClientId: this.cfg.clientId,
          ChallengeName: 'SMS_OTP',
          Session: session,
          ChallengeResponses: {
            USERNAME: phoneE164,
            SMS_OTP_CODE: code,
            SECRET_HASH: secretHash(this.cfg, phoneE164),
          },
        }),
      );
    } catch (e) {
      const name = errName(e);
      if (name === 'CodeMismatchException') return { ok: false, reason: 'wrong_code' };
      // An expired code or session, or a session Cognito has already used.
      if (name === 'ExpiredCodeException' || name === 'NotAuthorizedException') {
        return { ok: false, reason: 'expired' };
      }
      return { ok: false, reason: 'unavailable' };
    }
    return this.provesNumber(res, phoneE164) ? { ok: true } : { ok: false, reason: 'unavailable' };
  }

  /**
   * The answer comes straight from Cognito over TLS, on a request signed with
   * this server's credentials, so its id token is not re-verified; its claims
   * must still name this pool, this client and this number.
   */
  private provesNumber(res: Record<string, unknown>, phoneE164: string): boolean {
    const result = res['AuthenticationResult'] as { IdToken?: unknown } | undefined;
    const idToken = typeof result?.IdToken === 'string' ? result.IdToken : null;
    if (!idToken) return false;
    const c = decodeJwtClaims(idToken);
    if (!c) return false;
    const iss = `https://cognito-idp.${this.cfg.region}.amazonaws.com/${this.cfg.userPoolId}`;
    return (
      c['iss'] === iss &&
      c['aud'] === this.cfg.clientId &&
      c['token_use'] === 'id' &&
      c['phone_number'] === phoneE164
    );
  }
}
