import { describe, expect, it } from 'vitest';
import { createSmsSender, MockSmsSender, HttpSmsSender } from './sms.sender.js';
import {
  createPushSender,
  isExpoPushToken,
  MockPushSender,
  ExpoPushSender,
} from './push.sender.js';

describe('SMS sender factory', () => {
  it('uses the mock in demo mode', () => {
    const s = createSmsSender({
      mode: 'mock',
      gatewayUrl: 'https://x',
      gatewayToken: null,
      senderId: null,
    });
    expect(s).toBeInstanceOf(MockSmsSender);
  });
  it('uses the HTTP gateway only when live AND a URL is configured', () => {
    expect(
      createSmsSender({
        mode: 'live',
        gatewayUrl: 'https://sms',
        gatewayToken: 't',
        senderId: 'Nhonga',
      }),
    ).toBeInstanceOf(HttpSmsSender);
    // live but no URL → still mock (fails safe, never silently drops)
    expect(
      createSmsSender({ mode: 'live', gatewayUrl: null, gatewayToken: null, senderId: null }),
    ).toBeInstanceOf(MockSmsSender);
  });
  it('mock reports sent via the mock channel', async () => {
    const r = await new MockSmsSender().send('+258841234567', 'hi');
    expect(r).toEqual({ sent: true, channel: 'mock' });
  });
});

describe('push sender factory', () => {
  it('defaults to the real Expo sender', () => {
    expect(createPushSender({ mode: 'live', accessToken: null })).toBeInstanceOf(ExpoPushSender);
  });
  it('uses the mock only when explicitly disabled', () => {
    expect(createPushSender({ mode: 'mock', accessToken: null })).toBeInstanceOf(MockPushSender);
  });
});

describe('isExpoPushToken', () => {
  it('accepts valid Expo tokens', () => {
    expect(isExpoPushToken('ExponentPushToken[abc123]')).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[xyz]')).toBe(true);
  });
  it('rejects anything else', () => {
    expect(isExpoPushToken('not-a-token')).toBe(false);
    expect(isExpoPushToken('')).toBe(false);
    expect(isExpoPushToken('ExponentPushToken[]')).toBe(false);
  });
});

describe('ExpoPushSender with no valid tokens', () => {
  it('accepts nothing and makes no request', async () => {
    const r = await new ExpoPushSender(null).send(['garbage', 'also-bad'], {
      title: 't',
      body: 'b',
    });
    expect(r).toEqual({ accepted: 0, channel: 'live' });
  });
});

// AUD-70: Expo answers 200 even when a phone no longer has the app.
describe('ExpoPushSender tickets', () => {
  it('counts only the phones reached and names the ones to forget', async () => {
    const reply = {
      data: [
        { status: 'ok', id: '1' },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', details: { error: 'MessageRateExceeded' } },
      ],
    };
    const impl = (async () => new Response(JSON.stringify(reply))) as unknown as typeof fetch;
    const r = await new ExpoPushSender(null, impl).send(
      ['ExpoPushToken[a]', 'ExpoPushToken[b]', 'ExpoPushToken[c]'],
      { title: 't', body: 'b' },
    );
    expect(r).toEqual({ accepted: 1, channel: 'live', gone: ['ExpoPushToken[b]'] });
  });
});

// AUTH-12: sign-in codes by WhatsApp, and the BudgetSMS adapter.
import { BudgetSmsSender, createSmsSender as makeSms } from './sms.sender.js';
import {
  WhatsAppAlertSender,
  WhatsAppOtpSender,
  alertTemplateFromEnv,
  alertTemplatePayload,
  cleanParam,
  otpTemplatePayload,
  whatsAppConfigFromEnv,
  type WhatsAppConfig,
} from './whatsapp.sender.js';

const WA: WhatsAppConfig = {
  phoneNumberId: '1234567890',
  accessToken: 'test-token',
  template: 'codigo_de_acesso',
  language: 'pt_PT',
  apiVersion: 'v21.0',
};

import {
  WhatsAppMessageSender,
  messageTemplateFromEnv,
  messageTemplatePayload,
} from './whatsapp.sender.js';

describe('WhatsApp sign-in code', () => {
  it('is off until both the number id and the token are set', () => {
    expect(whatsAppConfigFromEnv({})).toBeNull();
    expect(
      whatsAppConfigFromEnv({
        WHATSAPP_PHONE_NUMBER_ID: '123456789',
        WHATSAPP_ACCESS_TOKEN: 'definir-depois',
      }),
    ).toBeNull();
    expect(
      whatsAppConfigFromEnv({
        WHATSAPP_PHONE_NUMBER_ID: '123456789',
        WHATSAPP_ACCESS_TOKEN: 'EAAtoken',
      }),
    ).toMatchObject({ template: 'codigo_de_acesso', language: 'pt_PT' });
  });

  it('puts the code in the body and in the copy-code button', () => {
    const p = otpTemplatePayload(WA, '+258841234567', '123456') as {
      to: string;
      template: { name: string; components: { type: string; parameters: { text: string }[] }[] };
    };
    expect(p.to).toBe('258841234567');
    expect(p.template.name).toBe('codigo_de_acesso');
    expect(p.template.components.map((c) => c.type)).toEqual(['body', 'button']);
    expect(p.template.components.every((c) => c.parameters[0]!.text === '123456')).toBe(true);
  });

  it('reports sent only when Meta returns a message id', async () => {
    const ok = (async () =>
      new Response(JSON.stringify({ messages: [{ id: 'wamid.X' }] }), {
        status: 200,
      })) as typeof fetch;
    const refused = (async () =>
      new Response(JSON.stringify({ error: { code: 131026 } }), { status: 400 })) as typeof fetch;
    const down = (async () => {
      throw new Error('network');
    }) as typeof fetch;
    expect((await new WhatsAppOtpSender(WA, ok).sendCode('+258841234567', '123456')).sent).toBe(
      true,
    );
    expect(
      (await new WhatsAppOtpSender(WA, refused).sendCode('+258841234567', '123456')).sent,
    ).toBe(false);
    expect((await new WhatsAppOtpSender(WA, down).sendCode('+258841234567', '123456')).sent).toBe(
      false,
    );
  });

  it('sends the token as a bearer header to the number endpoint', async () => {
    let seen: { url: string; auth: string | null } = { url: '', auth: null };
    const spy = (async (url: string | URL | Request, init?: RequestInit) => {
      seen = { url: String(url), auth: new Headers(init?.headers).get('authorization') };
      return new Response(JSON.stringify({ messages: [{ id: 'wamid.X' }] }), { status: 200 });
    }) as typeof fetch;
    await new WhatsAppOtpSender(WA, spy).sendCode('+258841234567', '123456');
    expect(seen.url).toBe('https://graph.facebook.com/v21.0/1234567890/messages');
    expect(seen.auth).toBe('Bearer test-token');
  });
});

describe('WhatsApp search alert (GROW-10)', () => {
  it('uses alerta_pesquisa unless turned off', () => {
    expect(alertTemplateFromEnv({})).toBe('alerta_pesquisa');
    expect(alertTemplateFromEnv({ WHATSAPP_ALERT_TEMPLATE: 'off' })).toBeNull();
    expect(alertTemplateFromEnv({ WHATSAPP_ALERT_TEMPLATE: 'outro' })).toBe('outro');
    expect(WhatsAppAlertSender.fromEnv({})).toBeNull();
  });

  it('fills count, label and the link path', () => {
    const p = alertTemplatePayload(WA, 'alerta_pesquisa', '+258841234567', {
      count: 3,
      label: 'Toyota\nem   Maputo',
      href: '/pesquisa?q=toyota',
    }) as {
      template: {
        name: string;
        language: { code: string };
        components: { type: string; parameters: { text: string }[] }[];
      };
    };
    expect(p.template.name).toBe('alerta_pesquisa');
    expect(p.template.language.code).toBe('pt_PT');
    expect(p.template.components[0]!.parameters.map((x) => x.text)).toEqual([
      '3',
      'Toyota em Maputo',
    ]);
    expect(p.template.components[1]!.parameters[0]!.text).toBe('pesquisa?q=toyota');
  });

  it('keeps long labels short', () => {
    expect(cleanParam('a'.repeat(80), 60)).toHaveLength(60);
  });

  it('reports a refused template as not sent, so SMS goes instead', async () => {
    const refused = (async () =>
      new Response(JSON.stringify({ error: { code: 132001 } }), { status: 404 })) as typeof fetch;
    const r = await new WhatsAppAlertSender(WA, 'alerta_pesquisa', refused).send('+258841234567', {
      count: 1,
      label: 'x',
      href: '/',
    });
    expect(r.sent).toBe(false);
  });
});

describe('WhatsApp new-message notice (MSG-WA)', () => {
  const env = {
    WHATSAPP_PHONE_NUMBER_ID: '123456789012',
    WHATSAPP_ACCESS_TOKEN: 'token-for-tests',
  } as NodeJS.ProcessEnv;

  it('is on by default, off on request, and mock outside production only', () => {
    expect(messageTemplateFromEnv({})).toBe('nova_mensagem');
    expect(messageTemplateFromEnv({ WHATSAPP_MESSAGE_TEMPLATE: 'off' })).toBeNull();
    expect(WhatsAppMessageSender.fromEnv({})).toBeNull();
    expect(WhatsAppMessageSender.fromEnv(env)).not.toBeNull();
    expect(WhatsAppMessageSender.fromEnv({ ...env, WHATSAPP_MESSAGE_TEMPLATE: 'off' })).toBeNull();
    expect(
      WhatsAppMessageSender.fromEnv({ WHATSAPP_MODE: 'mock', NODE_ENV: 'staging' }),
    ).not.toBeNull();
    expect(
      WhatsAppMessageSender.fromEnv({ WHATSAPP_MODE: 'mock', NODE_ENV: 'production' }),
    ).toBeNull();
  });

  it('builds the template message: who, about what, and the path for the button', () => {
    const p = messageTemplatePayload('nova_mensagem', '+258841234567', {
      from: 'Loja\nCentral',
      about: 'Toyota Runx 2008',
      href: '/mensagens/abc',
    }) as {
      to: string;
      template: {
        name: string;
        components: { type: string; parameters: { text: string }[] }[];
      };
    };
    expect(p.to).toBe('258841234567');
    expect(p.template.name).toBe('nova_mensagem');
    expect(p.template.components[0]?.parameters.map((x) => x.text)).toEqual([
      'Loja Central',
      'Toyota Runx 2008',
    ]);
    expect(p.template.components[1]?.parameters[0]?.text).toBe('mensagens/abc');
  });
});

describe('BudgetSMS adapter', () => {
  it('is chosen by SMS_PROVIDER=budgetsms in live mode', () => {
    const s = makeSms({
      mode: 'live',
      provider: 'budgetsms',
      gatewayUrl: null,
      gatewayToken: 'user:123:handle',
      senderId: 'Nhonga',
    });
    expect(s).toBeInstanceOf(BudgetSmsSender);
  });

  it('sends digits only and reads the plain-text reply', async () => {
    let url = '';
    const ok = (async (u: string | URL | Request) => {
      url = String(u);
      return new Response('OK 123456789', { status: 200 });
    }) as typeof fetch;
    const err = (async () => new Response('ERR 1001', { status: 200 })) as typeof fetch;
    const a = new BudgetSmsSender('user:123:handle', 'Nhonga', undefined, ok);
    expect(await a.send('+258841234567', 'Olá')).toEqual({ sent: true, channel: 'live' });
    const q = new URL(url).searchParams;
    expect(q.get('to')).toBe('258841234567');
    expect(q.get('username')).toBe('user');
    expect(q.get('userid')).toBe('123');
    expect(q.get('handle')).toBe('handle');
    expect(q.get('from')).toBe('Nhonga');
    const b = new BudgetSmsSender('user:123:handle', 'Nhonga', undefined, err);
    expect(await b.send('+258841234567', 'Olá')).toEqual({ sent: false, channel: 'live' });
  });
});
