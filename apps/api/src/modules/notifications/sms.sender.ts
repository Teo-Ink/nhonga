import { Logger } from '@nestjs/common';

export interface SmsResult {
  /** True when the gateway accepted the message (always true in mock mode). */
  sent: boolean;
  /** 'mock' when logged only; 'live' when posted to a real gateway. */
  channel: 'mock' | 'live';
}

export interface SmsSender {
  /** True when messages really leave for a gateway (not the mock). */
  readonly live: boolean;
  send(toE164: string, message: string): Promise<SmsResult>;
}

/**
 * Logs the message and returns it as "sent" — the demo default, matching the
 * auth OTP mock. No real SMS leaves the machine.
 */
export class MockSmsSender implements SmsSender {
  readonly live = false;
  private readonly log = new Logger('SMS');
  send(toE164: string, message: string): Promise<SmsResult> {
    this.log.log(`[mock SMS] to ${toE164}: ${message}`);
    return Promise.resolve({ sent: true, channel: 'mock' });
  }
}

/**
 * Posts to a generic JSON HTTP SMS gateway: `POST <url>` with
 * `{ to, message }` and a Bearer token. Most Mozambican/African gateways accept
 * this shape or are a thin adapter away; swap the body mapping for a specific
 * provider when a contract is signed. Failures are swallowed to `sent:false` so
 * a gateway outage never breaks the triggering action.
 */
export class HttpSmsSender implements SmsSender {
  readonly live = true;
  private readonly log = new Logger('SMS');
  constructor(
    private readonly url: string,
    private readonly token: string | null,
    private readonly sender: string | null,
  ) {}

  async send(toE164: string, message: string): Promise<SmsResult> {
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (this.token) headers['authorization'] = `Bearer ${this.token}`;
      const res = await fetch(this.url, {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers,
        body: JSON.stringify({
          to: toE164,
          message,
          ...(this.sender ? { from: this.sender } : {}),
        }),
      });
      if (!res.ok) {
        this.log.warn(`sms_failed provider=generic status=${res.status} to=…${toE164.slice(-3)}`);
        return { sent: false, channel: 'live' };
      }
      return { sent: true, channel: 'live' };
    } catch (e) {
      this.log.warn(`sms_error provider=generic ${e instanceof Error ? e.name : 'unknown'}`);
      return { sent: false, channel: 'live' };
    }
  }
}

/**
 * BudgetSMS (AUTH-12): `GET https://api.budgetsms.net/sendsms/` with the
 * account's username, userid and handle. The reply is plain text, "OK <id>" or
 * "ERR <code>". SMS_GATEWAY_TOKEN carries the three values as
 * `username:userid:handle`, so they live in one secret.
 */
export class BudgetSmsSender implements SmsSender {
  readonly live = true;
  private readonly log = new Logger('SMS');
  constructor(
    private readonly credentials: string,
    private readonly sender: string | null,
    private readonly url = 'https://api.budgetsms.net/sendsms/',
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(toE164: string, message: string): Promise<SmsResult> {
    const [username = '', userid = '', handle = ''] = this.credentials.split(':');
    const qs = new URLSearchParams({
      username,
      userid,
      handle,
      msg: message,
      from: this.sender ?? 'Nhonga',
      to: toE164.replace(/\D/g, ''),
    });
    try {
      const res = await this.fetchImpl(`${this.url}?${qs.toString()}`, {
        signal: AbortSignal.timeout(8000),
      });
      const text = (await res.text()).trim();
      if (!res.ok || !text.startsWith('OK')) {
        // "ERR 1001" and the like: the code says what is wrong, without secrets.
        this.log.warn(`sms_failed provider=budgetsms reply=${text.slice(0, 16)}`);
        return { sent: false, channel: 'live' };
      }
      return { sent: true, channel: 'live' };
    } catch (e) {
      this.log.warn(`sms_error provider=budgetsms ${e instanceof Error ? e.name : 'unknown'}`);
      return { sent: false, channel: 'live' };
    }
  }
}

/** Below this many meticais the prepaid credit is worth an alarm. */
const LOW_BALANCE_MT = 200;

/** One SMS holds 160 plain characters but only 70 with á, ó or —, and each
 *  part is paid: send the same words without the accents. */
export function plainSms(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...');
}

/** What the gateway said, for the log: short, one line, without long numbers. */
function safeReason(error: unknown): string {
  if (typeof error !== 'string' || error.trim() === '') return 'none';
  return error
    .replace(/\s+/g, ' ')
    .replace(/[A-Za-z0-9_-]{24,}/g, '…')
    .replace(/\d{5,}/g, '…')
    .slice(0, 120);
}

/**
 * MozeSMS (AUTH-14), prepaid and for Mozambican networks only.
 * SMS_GATEWAY_TOKEN carries `apiKey:apiSecret`, so both live in one secret.
 * One attempt: a slow answer may have been delivered, and a repeat is charged.
 */
export class MozeSmsSender implements SmsSender {
  readonly live = true;
  private readonly log = new Logger('SMS');
  constructor(
    private readonly credentials: string,
    private readonly sender: string | null,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly url = 'https://api.mozesms.com/sms/send',
    private readonly fallbackSender: string | null = null,
  ) {}

  async send(toE164: string, message: string): Promise<SmsResult> {
    const phone = toE164.replace(/\D/g, '');
    // MozeSMS charges for numbers it cannot reach, so they stop here.
    if (!/^2588[2-7]\d{7}$/.test(phone)) {
      this.log.warn('sms_failed provider=mozesms reason=not_mozambican');
      return { sent: false, channel: 'live' };
    }
    const text = plainSms(message);
    let r = await this.post(phone, text, this.sender);
    // The name "Nhonga" needs approval. Until then MozeSMS refuses it before
    // charging: the code goes out under a name the account already has
    // (SMS_SENDER_FALLBACK). With no name at all MozeSMS answers 403.
    if (r === 'sender_refused') {
      this.log.warn('sms_sender_refused provider=mozesms');
      r = await this.post(phone, text, this.fallbackSender);
    }
    return { sent: r === 'sent', channel: 'live' };
  }

  private async post(
    phone: string,
    message: string,
    sender: string | null,
  ): Promise<'sent' | 'failed' | 'sender_refused'> {
    const cut = this.credentials.indexOf(':');
    try {
      const res = await this.fetchImpl(this.url, {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.credentials.slice(0, cut),
          'x-api-secret': this.credentials.slice(cut + 1),
        },
        body: JSON.stringify({ phone, message, ...(sender ? { sender_id: sender } : {}) }),
      });
      const raw = await res.text();
      let body: {
        success?: unknown;
        error?: unknown;
        data?: { status?: unknown; remaining_balance?: unknown };
      } = {};
      try {
        body = (JSON.parse(raw) ?? {}) as typeof body;
      } catch {
        // Not JSON: treated as a refusal below.
      }
      const refused = /^(fail|falh|expired|cancel|reject)/i.test(String(body.data?.status ?? ''));
      if (!res.ok || body.success !== true || refused) {
        if (sender && res.status !== 402 && /sender|remetente/i.test(raw)) return 'sender_refused';
        // Stable markers for the CloudWatch filter: with no credit nobody signs in.
        if (res.status === 402) this.log.warn('ALERT sms_low_balance balance=0');
        this.log.warn(
          `sms_failed provider=mozesms status=${res.status} reason=${safeReason(body.error)}`,
        );
        return 'failed';
      }
      const balance = Number(body.data?.remaining_balance ?? Number.NaN);
      if (balance < LOW_BALANCE_MT) {
        this.log.warn(`ALERT sms_low_balance balance=${Math.floor(balance)}`);
      }
      return 'sent';
    } catch (e) {
      this.log.warn(`sms_error provider=mozesms ${e instanceof Error ? e.name : 'unknown'}`);
      return 'failed';
    }
  }
}

/**
 * Pick the live gateway only when SMS_MODE=live. SMS_PROVIDER chooses the
 * adapter: `mozesms`, `budgetsms`, or `generic` (JSON POST to SMS_GATEWAY_URL, the default).
 */
export function createSmsSender(opts: {
  mode: string;
  gatewayUrl: string | null;
  gatewayToken: string | null;
  senderId: string | null;
  provider?: string | null;
  /** An approved name to use while senderId is refused (MozeSMS). */
  senderFallback?: string | null;
}): SmsSender {
  if (opts.mode === 'live' && opts.provider === 'budgetsms' && opts.gatewayToken) {
    return new BudgetSmsSender(opts.gatewayToken, opts.senderId, opts.gatewayUrl ?? undefined);
  }
  if (opts.mode === 'live' && opts.provider === 'mozesms') {
    return opts.gatewayToken?.includes(':')
      ? new MozeSmsSender(
          opts.gatewayToken,
          opts.senderId,
          undefined,
          undefined,
          opts.senderFallback?.trim() || null,
        )
      : new MockSmsSender(); // no key yet: `live` is false, so SMS is not offered
  }
  if (opts.mode === 'live' && opts.gatewayUrl) {
    return new HttpSmsSender(opts.gatewayUrl, opts.gatewayToken, opts.senderId);
  }
  return new MockSmsSender();
}
