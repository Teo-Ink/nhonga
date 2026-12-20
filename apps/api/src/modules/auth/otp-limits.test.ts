import { describe, expect, it } from 'vitest';
import {
  checkOtpLimits,
  DEFAULT_OTP_LIMITS,
  otpLimitsFromEnv,
  type OtpUsage,
} from './otp-limits.js';

const fresh: OtpUsage = {
  secondsSinceLast: null,
  perNumberLastHour: 0,
  perNumberToday: 0,
  globalLastHour: 0,
  globalToday: 0,
};
const L = DEFAULT_OTP_LIMITS;

describe('checkOtpLimits', () => {
  it("has the owner's standard as defaults: 3 per number per hour, 10 per day", () => {
    expect(L.perNumberPerHour).toBe(3);
    expect(L.perNumberPerDay).toBe(10);
    expect(L.globalPerDay).toBeGreaterThan(0);
  });

  it('allows a first request', () => {
    expect(checkOtpLimits(fresh, L)).toBeNull();
  });

  it('enforces the resend cooldown with the remaining wait', () => {
    expect(checkOtpLimits({ ...fresh, secondsSinceLast: 15 }, L)).toEqual({
      kind: 'cooldown',
      retryAfterSeconds: 45,
    });
    expect(checkOtpLimits({ ...fresh, secondsSinceLast: 60 }, L)).toBeNull();
  });

  it('caps codes per number per hour at 3', () => {
    expect(checkOtpLimits({ ...fresh, secondsSinceLast: 120, perNumberLastHour: 2 }, L)).toBeNull();
    expect(checkOtpLimits({ ...fresh, secondsSinceLast: 120, perNumberLastHour: 3 }, L)).toEqual({
      kind: 'per_number_hour',
    });
  });

  it('caps codes per number per day at 10', () => {
    expect(checkOtpLimits({ ...fresh, secondsSinceLast: 9000, perNumberToday: 10 }, L)).toEqual({
      kind: 'per_number_day',
    });
  });

  it('trips the global hourly breaker before the per-number limits', () => {
    expect(
      checkOtpLimits({ ...fresh, secondsSinceLast: 1, perNumberToday: 99, globalLastHour: 500 }, L),
    ).toEqual({ kind: 'global_hour' });
  });

  it('trips the daily platform cap before anything else', () => {
    expect(
      checkOtpLimits({ ...fresh, globalLastHour: 9999, globalToday: L.globalPerDay }, L),
    ).toEqual({ kind: 'global_day' });
  });
});

describe('otpLimitsFromEnv', () => {
  it('reads positive integers and falls back on bad values', () => {
    expect(
      otpLimitsFromEnv({
        OTP_RESEND_COOLDOWN_SECONDS: '30',
        OTP_MAX_PER_NUMBER_HOUR: '2',
        OTP_MAX_PER_NUMBER_DAY: 'lots',
        OTP_MAX_GLOBAL_HOUR: '-1',
        OTP_MAX_GLOBAL_DAY: '100',
      }),
    ).toEqual({
      resendCooldownSeconds: 30,
      perNumberPerHour: 2,
      perNumberPerDay: L.perNumberPerDay,
      globalPerHour: L.globalPerHour,
      globalPerDay: 100,
    });
  });
});
