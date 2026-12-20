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

/**
 * Pick the live gateway only when SMS_MODE=live. SMS_PROVIDER chooses the
 * adapter: `budgetsms`, or `generic` (JSON POST to SMS_GATEWAY_URL, the default).
 */
export function createSmsSender(opts: {
  mode: string;
  gatewayUrl: string | null;
  gatewayToken: string | null;
  senderId: string | null;
  provider?: string | null;
}): SmsSender {
  if (opts.mode === 'live' && opts.provider === 'budgetsms' && opts.gatewayToken) {
    return new BudgetSmsSender(opts.gatewayToken, opts.senderId, opts.gatewayUrl ?? undefined);
  }
  if (opts.mode === 'live' && opts.gatewayUrl) {
    return new HttpSmsSender(opts.gatewayUrl, opts.gatewayToken, opts.senderId);
  }
  return new MockSmsSender();
}
