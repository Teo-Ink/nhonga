import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { otpSmsMark, otpSmsText } from '../auth/auth.service.js';
import { createSmsSender, MozeSmsSender, plainSms } from './sms.sender.js';

type Seen = { url: string; headers: Headers; body: Record<string, string> };
function gateway(...replies: Array<[number, unknown]>) {
  const seen: Seen[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({
      url: String(url),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, string>,
    });
    const [status, body] = replies[seen.length - 1]!;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as typeof fetch;
  return { seen, impl };
}
const OK = { success: true, data: { status: 'enviado', remaining_balance: 900 } };
const TO = '+258841234567';

describe('MozeSMS (AUTH-14)', () => {
  it('sends the key in headers and the number without the plus', async () => {
    const g = gateway([200, OK]);
    expect(await new MozeSmsSender('k:s', 'Nhonga', g.impl).send(TO, 'Olá')).toEqual({
      sent: true,
      channel: 'live',
    });
    expect(g.seen[0]!.url).toBe('https://api.mozesms.com/sms/send');
    expect(g.seen[0]!.headers.get('x-api-key')).toBe('k');
    expect(g.seen[0]!.headers.get('x-api-secret')).toBe('s');
    expect(g.seen[0]!.body).toEqual({ phone: '258841234567', message: 'Ola', sender_id: 'Nhonga' });
  });

  it('uses the approved name while "Nhonga" is refused', async () => {
    const g = gateway([403, { success: false, error: 'Sender ID não aprovado' }], [200, OK]);
    const sms = new MozeSmsSender('k:s', 'Nhonga', g.impl, undefined, 'ESHOP');
    expect((await sms.send(TO, 'x')).sent).toBe(true);
    expect(g.seen.map((s) => s.body['sender_id'])).toEqual(['Nhonga', 'ESHOP']);
  });

  it('without an approved name, tries with no name', async () => {
    const g = gateway([400, { success: false, error: 'Sender ID não aprovado' }], [200, OK]);
    expect((await new MozeSmsSender('k:s', 'Nhonga', g.impl).send(TO, 'x')).sent).toBe(true);
    expect(g.seen[1]!.body).not.toHaveProperty('sender_id');
  });

  it('never repeats a send that failed for another reason', async () => {
    for (const reply of [
      [402, { success: false }],
      [500, 'oops'],
      [200, { success: false }],
      [200, { success: true, data: { status: 'falhou' } }],
    ] as Array<[number, unknown]>) {
      const g = gateway(reply);
      expect((await new MozeSmsSender('k:s', 'Nhonga', g.impl).send(TO, 'x')).sent).toBe(false);
      expect(g.seen).toHaveLength(1);
    }
  });

  it('logs why it was refused, without numbers or keys', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const secret = 'abcdefghijklmnopqrstuvwxyz0123';
    const g = gateway([403, { success: false, error: `Conta bloqueada 258841234567 ${secret}` }]);
    await new MozeSmsSender(`k:${secret}`, null, g.impl).send(TO, 'x');
    const line = String(warn.mock.calls.at(-1)?.[0]);
    expect(line).toBe('sms_failed provider=mozesms status=403 reason=Conta bloqueada … …');
    warn.mockRestore();
  });

  it('does not pay for numbers it cannot reach', async () => {
    const g = gateway();
    for (const to of ['+351912345678', '+25821123456', '+258811234567']) {
      expect((await new MozeSmsSender('k:s', null, g.impl).send(to, 'x')).sent).toBe(false);
    }
    expect(g.seen).toHaveLength(0);
  });

  it('the sign-in code fits in one SMS', () => {
    const text = plainSms(otpSmsText('123456'));
    expect(text).toContain('123456');
    expect(text).toMatch(/^[\x20-\x7e]{1,160}$/);
  });

  // AUTH-15: the last line lets the website or the app read the code.
  it('ends with the mark of who asked, and still fits in one SMS', () => {
    const env = { PUBLIC_WEB_URL: 'https://staging.nhonga.co.mz', OTP_APP_HASHES: 'FA+9qCX9VSu' };
    const web = otpSmsMark('123456', { web: true }, env);
    expect(web).toEqual({ mark: '@staging.nhonga.co.mz #123456', autoRead: false });
    const app = otpSmsMark('123456', { appHash: 'FA+9qCX9VSu' }, env);
    expect(app).toEqual({ mark: 'FA+9qCX9VSu', autoRead: true });
    for (const { mark } of [web, app]) {
      const text = plainSms(otpSmsText('123456', mark));
      expect(text.split('\n').at(-1)).toBe(mark);
      expect(text).toMatch(/^[\n\x20-\x7e]{1,140}$/); // Google reads 140 at most
    }
  });

  it('never marks the SMS for an app it does not know', () => {
    for (const env of [{}, { OTP_APP_HASHES: '' }, { OTP_APP_HASHES: 'FA+9qCX9VSu' }]) {
      expect(otpSmsMark('123456', { appHash: 'AAAAAAAAAAA' }, env)).toEqual({
        mark: '',
        autoRead: false,
      });
    }
  });

  it('is offered only with a key', () => {
    const make = (gatewayToken: string | null) =>
      createSmsSender({
        mode: 'live',
        gatewayUrl: null,
        gatewayToken,
        senderId: null,
        provider: 'mozesms',
      });
    expect(make('k:s')).toBeInstanceOf(MozeSmsSender);
    expect(make(null).live).toBe(false);
  });
});
