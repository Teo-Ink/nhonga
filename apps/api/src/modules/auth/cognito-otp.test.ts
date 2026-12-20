import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CognitoSmsOtp,
  SmsOtpUnavailable,
  cognitoConfigFromEnv,
  secretHash,
  type CognitoOtpConfig,
} from './cognito-otp.js';
import { otpProviderFromEnv } from './auth.service.js';

const CFG: CognitoOtpConfig = {
  region: 'af-south-1',
  userPoolId: 'af-south-1_AbC123',
  clientId: 'client123',
  clientSecret: 'secret456',
};
const PHONE = '+258841234567';
const jwt = (claims: Record<string, unknown>) =>
  `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const idToken = (over: Record<string, unknown> = {}) =>
  jwt({
    iss: `https://cognito-idp.af-south-1.amazonaws.com/${CFG.userPoolId}`,
    aud: CFG.clientId,
    token_use: 'id',
    phone_number: PHONE,
    ...over,
  });
const awsError = (name: string) => Object.assign(new Error(name), { name });

/** A fake Cognito: records the commands, answers from a script. */
function fake(answers: ((input: Record<string, unknown>, name: string) => unknown)[]) {
  const seen: { name: string; input: Record<string, unknown> }[] = [];
  const send = async (command: object) => {
    const name = command.constructor.name;
    const input = (command as { input: Record<string, unknown> }).input;
    seen.push({ name, input });
    const next = answers.shift();
    if (!next) throw new Error(`unexpected ${name}`);
    const out = next(input, name);
    if (out instanceof Error) throw out;
    return out as Record<string, unknown>;
  };
  return { send, seen };
}

describe('Cognito configuration', () => {
  it('is on only with a pool id, a client id and a real secret', () => {
    expect(cognitoConfigFromEnv({})).toBeNull();
    expect(
      cognitoConfigFromEnv({
        COGNITO_USER_POOL_ID: 'af-south-1_AbC123',
        COGNITO_CLIENT_ID: 'client123',
        COGNITO_CLIENT_SECRET: 'definir-depois',
      }),
    ).toBeNull();
    expect(
      cognitoConfigFromEnv({
        COGNITO_USER_POOL_ID: 'not-a-pool',
        COGNITO_CLIENT_ID: 'client123',
        COGNITO_CLIENT_SECRET: 'secret456',
      }),
    ).toBeNull();
    expect(
      cognitoConfigFromEnv({
        COGNITO_USER_POOL_ID: 'af-south-1_AbC123',
        COGNITO_CLIENT_ID: 'client123',
        COGNITO_CLIENT_SECRET: 'secret456',
      }),
    ).toEqual(CFG);
  });

  it('never simulates codes in production', () => {
    const cognito = {
      COGNITO_USER_POOL_ID: 'af-south-1_AbC123',
      COGNITO_CLIENT_ID: 'client123',
      COGNITO_CLIENT_SECRET: 'secret456',
    };
    expect(otpProviderFromEnv({ NODE_ENV: 'production' })).toBe('none');
    expect(otpProviderFromEnv({ NODE_ENV: 'production', OTP_PROVIDER: 'mock' })).toBe('none');
    expect(otpProviderFromEnv({ NODE_ENV: 'production', ...cognito })).toBe('cognito');
    expect(otpProviderFromEnv({ NODE_ENV: 'staging' })).toBe('mock');
    expect(otpProviderFromEnv({ NODE_ENV: 'staging', ...cognito })).toBe('cognito');
    expect(otpProviderFromEnv({ NODE_ENV: 'staging', OTP_PROVIDER: 'mock', ...cognito })).toBe(
      'mock',
    );
  });

  it('computes the SECRET_HASH Cognito expects', () => {
    const expected = createHmac('sha256', 'secret456').update(`${PHONE}client123`).digest('base64');
    expect(secretHash(CFG, PHONE)).toBe(expected);
  });
});

describe('CognitoSmsOtp.start', () => {
  it('asks for an SMS_OTP sign-in by USER_AUTH and returns the session', async () => {
    const f = fake([() => ({ ChallengeName: 'SMS_OTP', Session: 'sess-1' })]);
    const r = await new CognitoSmsOtp(CFG, f.send).start(PHONE);
    expect(r).toEqual({ session: 'sess-1', codeLength: 8 });
    expect(f.seen[0]).toMatchObject({
      name: 'AdminInitiateAuthCommand',
      input: {
        UserPoolId: CFG.userPoolId,
        ClientId: CFG.clientId,
        AuthFlow: 'USER_AUTH',
        AuthParameters: {
          USERNAME: PHONE,
          PREFERRED_CHALLENGE: 'SMS_OTP',
          SECRET_HASH: secretHash(CFG, PHONE),
        },
      },
    });
  });

  it('creates a passwordless user, with no invitation SMS, for a new number', async () => {
    const f = fake([
      () => awsError('UserNotFoundException'),
      () => ({}),
      () => ({ ChallengeName: 'SMS_OTP', Session: 'sess-2' }),
    ]);
    expect((await new CognitoSmsOtp(CFG, f.send).start(PHONE)).session).toBe('sess-2');
    expect(f.seen.map((s) => s.name)).toEqual([
      'AdminInitiateAuthCommand',
      'AdminCreateUserCommand',
      'AdminInitiateAuthCommand',
    ]);
    expect(f.seen[1]!.input).toEqual({
      UserPoolId: CFG.userPoolId,
      Username: PHONE,
      UserAttributes: [{ Name: 'phone_number', Value: PHONE }],
      MessageAction: 'SUPPRESS',
    });
    expect(f.seen[1]!.input).not.toHaveProperty('TemporaryPassword');
  });

  it('carries on when another request created the user first', async () => {
    const f = fake([
      () => awsError('UserNotFoundException'),
      () => awsError('UsernameExistsException'),
      () => ({ ChallengeName: 'SMS_OTP', Session: 'sess-3' }),
    ]);
    expect((await new CognitoSmsOtp(CFG, f.send).start(PHONE)).session).toBe('sess-3');
  });

  it('fails clearly when Cognito refuses or answers something else', async () => {
    await expect(
      new CognitoSmsOtp(CFG, fake([() => awsError('LimitExceededException')]).send).start(PHONE),
    ).rejects.toBeInstanceOf(SmsOtpUnavailable);
    await expect(
      new CognitoSmsOtp(
        CFG,
        fake([() => ({ ChallengeName: 'SELECT_CHALLENGE', Session: 's' })]).send,
      ).start(PHONE),
    ).rejects.toBeInstanceOf(SmsOtpUnavailable);
  });
});

describe('CognitoSmsOtp.check', () => {
  const ok = () => ({ AuthenticationResult: { IdToken: idToken() } });

  it('accepts the code when Cognito signs the number in', async () => {
    const f = fake([ok]);
    expect(await new CognitoSmsOtp(CFG, f.send).check(PHONE, 'sess', '12345678')).toEqual({
      ok: true,
    });
    expect(f.seen[0]).toMatchObject({
      name: 'AdminRespondToAuthChallengeCommand',
      input: {
        ChallengeName: 'SMS_OTP',
        Session: 'sess',
        ChallengeResponses: {
          USERNAME: PHONE,
          SMS_OTP_CODE: '12345678',
          SECRET_HASH: secretHash(CFG, PHONE),
        },
      },
    });
  });

  it('maps a wrong, expired or used code', async () => {
    const check = (name: string) =>
      new CognitoSmsOtp(CFG, fake([() => awsError(name)]).send).check(PHONE, 's', '1');
    expect(await check('CodeMismatchException')).toEqual({ ok: false, reason: 'wrong_code' });
    expect(await check('ExpiredCodeException')).toEqual({ ok: false, reason: 'expired' });
    expect(await check('NotAuthorizedException')).toEqual({ ok: false, reason: 'expired' });
    expect(await check('InternalErrorException')).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('refuses tokens for another number, client or pool', async () => {
    for (const over of [
      { phone_number: '+258849999999' },
      { aud: 'another-client' },
      { iss: 'https://cognito-idp.af-south-1.amazonaws.com/af-south-1_Other' },
      { token_use: 'access' },
    ]) {
      const f = fake([() => ({ AuthenticationResult: { IdToken: idToken(over) } })]);
      expect(await new CognitoSmsOtp(CFG, f.send).check(PHONE, 's', '1')).toEqual({
        ok: false,
        reason: 'unavailable',
      });
    }
  });
});
