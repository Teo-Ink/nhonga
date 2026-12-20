/**
 * Limits on sending sign-in codes (SEC-02; owner's standard of 20 Dec 2026).
 * Each SMS costs money, so besides the per-IP limit in the web BFF the API
 * enforces limits that hold across every instance, because they are counted
 * in Postgres:
 *
 *  - a minimum gap between two codes for the same number (resend cooldown);
 *  - at most 3 codes per number per hour and 10 per day;
 *  - a global cap per hour across all numbers (SMS-pumping circuit breaker);
 *  - a global cap per day (the platform's daily ceiling), with an alarm.
 *
 * Values come from the environment; defaults are the owner's standard.
 */
export interface OtpLimits {
  readonly resendCooldownSeconds: number;
  readonly perNumberPerHour: number;
  readonly perNumberPerDay: number;
  readonly globalPerHour: number;
  readonly globalPerDay: number;
}

export const DEFAULT_OTP_LIMITS: OtpLimits = {
  resendCooldownSeconds: 60,
  perNumberPerHour: 3,
  perNumberPerDay: 10,
  globalPerHour: 500,
  globalPerDay: 3000,
};

function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function otpLimitsFromEnv(env: NodeJS.ProcessEnv = process.env): OtpLimits {
  return {
    resendCooldownSeconds: positiveInt(
      env['OTP_RESEND_COOLDOWN_SECONDS'],
      DEFAULT_OTP_LIMITS.resendCooldownSeconds,
    ),
    perNumberPerHour: positiveInt(
      env['OTP_MAX_PER_NUMBER_HOUR'],
      DEFAULT_OTP_LIMITS.perNumberPerHour,
    ),
    perNumberPerDay: positiveInt(env['OTP_MAX_PER_NUMBER_DAY'], DEFAULT_OTP_LIMITS.perNumberPerDay),
    globalPerHour: positiveInt(env['OTP_MAX_GLOBAL_HOUR'], DEFAULT_OTP_LIMITS.globalPerHour),
    globalPerDay: positiveInt(env['OTP_MAX_GLOBAL_DAY'], DEFAULT_OTP_LIMITS.globalPerDay),
  };
}

export interface OtpUsage {
  /** Seconds since the last code for this number, or null if there was none. */
  readonly secondsSinceLast: number | null;
  readonly perNumberLastHour: number;
  readonly perNumberToday: number;
  readonly globalLastHour: number;
  readonly globalToday: number;
}

export type OtpLimitBreach =
  | { readonly kind: 'cooldown'; readonly retryAfterSeconds: number }
  | { readonly kind: 'per_number_hour' }
  | { readonly kind: 'per_number_day' }
  | { readonly kind: 'global_hour' }
  | { readonly kind: 'global_day' };

/** Returns the first limit the next send would break, or null if it may go ahead. */
export function checkOtpLimits(usage: OtpUsage, limits: OtpLimits): OtpLimitBreach | null {
  if (usage.globalToday >= limits.globalPerDay) return { kind: 'global_day' };
  if (usage.globalLastHour >= limits.globalPerHour) return { kind: 'global_hour' };
  if (usage.perNumberToday >= limits.perNumberPerDay) return { kind: 'per_number_day' };
  if (usage.perNumberLastHour >= limits.perNumberPerHour) return { kind: 'per_number_hour' };
  if (usage.secondsSinceLast !== null && usage.secondsSinceLast < limits.resendCooldownSeconds) {
    return {
      kind: 'cooldown',
      retryAfterSeconds: Math.ceil(limits.resendCooldownSeconds - usage.secondsSinceLast),
    };
  }
  return null;
}

export function breachMessage(b: OtpLimitBreach): string {
  switch (b.kind) {
    case 'cooldown':
      return `Aguarde ${b.retryAfterSeconds} s antes de pedir outro código.`;
    case 'per_number_hour':
      return 'Pediu códigos demasiadas vezes. Tente daqui a uma hora.';
    case 'per_number_day':
      return 'Atingiu o limite de códigos por hoje para este número. Tente amanhã.';
    case 'global_hour':
    case 'global_day':
      return 'O envio de códigos está temporariamente limitado. Tente daqui a pouco.';
  }
}
