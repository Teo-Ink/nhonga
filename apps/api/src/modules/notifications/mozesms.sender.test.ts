import { describe, expect, it } from 'vitest';
import { otpSmsText } from '../auth/auth.service.js';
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

  it('uses the default name while "Nhonga" is not approved', async () => {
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
