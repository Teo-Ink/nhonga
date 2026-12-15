import { Logger } from '@nestjs/common';

/**
 * Sends a sign-in code through the WhatsApp Business Cloud API (AUTH-12), using
 * an approved *authentication* template with a copy-code button. Meta requires
 * the code twice: once for the body and once for the button.
 *
 * `sent: true` means Meta accepted the message, not that it reached the phone:
 * a number without WhatsApp is usually reported later, by webhook. That is why
 * the sign-in page always offers "send by SMS" beside it.
 */
export interface WhatsAppConfig {
  readonly phoneNumberId: string;
  readonly accessToken: string;
  /** Name of the approved authentication template. */
  readonly template: string;
  /** Template language code, e.g. pt_PT. */
  readonly language: string;
  /** Graph API version, e.g. v21.0. */
  readonly apiVersion: string;
}

export function whatsAppConfigFromEnv(env: NodeJS.ProcessEnv = process.env): WhatsAppConfig | null {
  const phoneNumberId = env['WHATSAPP_PHONE_NUMBER_ID']?.trim();
  const accessToken = env['WHATSAPP_ACCESS_TOKEN']?.trim();
  // The placeholder a new secret starts with ("definir…") means "not set yet".
  const unset = (v: string | undefined): boolean =>
    !v || /^(definir|changeme|todo|xxx|unset)/i.test(v);
  if (unset(phoneNumberId) || unset(accessToken) || !/^\d{5,20}$/.test(phoneNumberId!)) {
    return null;
  }
  return {
    phoneNumberId: phoneNumberId!,
    accessToken: accessToken!,
    template: env['WHATSAPP_OTP_TEMPLATE']?.trim() || 'codigo_de_acesso',
    language: env['WHATSAPP_OTP_LANGUAGE']?.trim() || 'pt_PT',
    apiVersion: env['WHATSAPP_API_VERSION']?.trim() || 'v21.0',
  };
}

/** The request body Meta documents for an authentication template message. */
export function otpTemplatePayload(cfg: WhatsAppConfig, toE164: string, code: string): unknown {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: toE164.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: cfg.template,
      language: { code: cfg.language },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          parameters: [{ type: 'text', text: code }],
        },
      ],
    },
  };
}

export class WhatsAppOtpSender {
  private readonly log = new Logger('WhatsApp');
  constructor(
    private readonly cfg: WhatsAppConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async sendCode(toE164: string, code: string): Promise<{ sent: boolean }> {
    const url = `https://graph.facebook.com/${this.cfg.apiVersion}/${this.cfg.phoneNumberId}/messages`;
    try {
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.cfg.accessToken}`,
        },
        body: JSON.stringify(otpTemplatePayload(this.cfg, toE164, code)),
        signal: AbortSignal.timeout(8000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: { id?: string }[];
        error?: { code?: number; message?: string };
      };
      if (!res.ok || !data.messages?.[0]?.id) {
        // Never log the number in full or the code.
        this.log.warn(
          `whatsapp_otp_failed status=${res.status} code=${data.error?.code ?? '-'} to=…${toE164.slice(-3)}`,
        );
        return { sent: false };
      }
      return { sent: true };
    } catch (e) {
      this.log.warn(`whatsapp_otp_error ${e instanceof Error ? e.name : 'unknown'}`);
      return { sent: false };
    }
  }
}

// ── Search alerts on WhatsApp (GROW-10) ─────────────────────────────────────
//
// A saved-search alert goes by WhatsApp first, through an approved *utility*
// template, and by SMS only when WhatsApp fails. The template must be created
// and approved in Meta (docs/runbooks/whatsapp-alertas.md):
//   name: alerta_pesquisa · language: pt_PT · category: UTILITY
//   body: "Há {{1}} anúncio(s) novo(s) para a sua pesquisa «{{2}}» no Nhonga."
//   button (URL): "Ver anúncios" → https://nhonga.co.mz/{{1}}
// Until it is approved Meta refuses the message and the SMS goes out as before.
// WHATSAPP_ALERT_TEMPLATE=off turns the WhatsApp step off.

export function alertTemplateFromEnv(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = env['WHATSAPP_ALERT_TEMPLATE']?.trim();
  if (v && /^(off|no|false|0)$/i.test(v)) return null;
  return v || 'alerta_pesquisa';
}

/** Meta refuses template parameters with new lines, tabs or long space runs. */
export function cleanParam(s: string, max: number): string {
  const one = s
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
}

export function alertTemplatePayload(
  cfg: WhatsAppConfig,
  template: string,
  toE164: string,
  a: { count: number; label: string; href: string },
): unknown {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: toE164.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: template,
      language: { code: 'pt_PT' },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: String(a.count) },
            { type: 'text', text: cleanParam(a.label, 60) || 'pesquisa' },
          ],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          // The template's URL is https://nhonga.co.mz/{{1}}: send the path only.
          parameters: [{ type: 'text', text: a.href.replace(/^\/+/, '') }],
        },
      ],
    },
  };
}

export class WhatsAppAlertSender {
  private readonly log = new Logger('WhatsApp');
  constructor(
    private readonly cfg: WhatsAppConfig,
    private readonly template: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  static fromEnv(env: NodeJS.ProcessEnv = process.env): WhatsAppAlertSender | null {
    const cfg = whatsAppConfigFromEnv(env);
    const template = alertTemplateFromEnv(env);
    return cfg && template ? new WhatsAppAlertSender(cfg, template) : null;
  }

  async send(
    toE164: string,
    a: { count: number; label: string; href: string },
  ): Promise<{ sent: boolean }> {
    const url = `https://graph.facebook.com/${this.cfg.apiVersion}/${this.cfg.phoneNumberId}/messages`;
    try {
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.cfg.accessToken}`,
        },
        body: JSON.stringify(alertTemplatePayload(this.cfg, this.template, toE164, a)),
        signal: AbortSignal.timeout(8000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: { id?: string }[];
        error?: { code?: number };
      };
      if (!res.ok || !data.messages?.[0]?.id) {
        this.log.warn(
          `whatsapp_alert_failed status=${res.status} code=${data.error?.code ?? '-'} to=…${toE164.slice(-3)}`,
        );
        return { sent: false };
      }
      return { sent: true };
    } catch (e) {
      this.log.warn(`whatsapp_alert_error ${e instanceof Error ? e.name : 'unknown'}`);
      return { sent: false };
    }
  }
}

// ── New-message notice on WhatsApp (MSG-WA) ─────────────────────────────────
//
// When someone writes in a Nhonga conversation, the other side can get a
// WhatsApp notice with a button that opens the conversation. Opt-in, at most
// one an hour per conversation. The text of the message never goes to Meta:
// only who wrote and about which listing. The template must be created and
// approved in Meta (docs/runbooks/whatsapp-mensagens.md):
//   name: nova_mensagem · language: pt_PT · category: UTILITY
//   body: "Nova mensagem no Nhonga: {{1}} escreveu-lhe sobre «{{2}}». Responda na conversa."
//   button (URL): "Responder" → https://nhonga.co.mz/{{1}}
// WHATSAPP_MESSAGE_TEMPLATE=off turns it off. WHATSAPP_MODE=mock (never in
// production) accepts every notice without calling Meta, for tests.

export interface MessageNotice {
  /** Who wrote: the buyer's name or the shop's. */
  from: string;
  /** The listing, or the shop when the conversation has none. */
  about: string;
  /** Path of the conversation, e.g. /mensagens/<id>. */
  href: string;
}

/** What the messaging service needs from a sender; lets tests pass their own. */
export interface MessageNoticeSender {
  send(toE164: string, n: MessageNotice): Promise<{ sent: boolean }>;
}

export function messageTemplateFromEnv(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = env['WHATSAPP_MESSAGE_TEMPLATE']?.trim();
  if (v && /^(off|no|false|0)$/i.test(v)) return null;
  return v || 'nova_mensagem';
}

export function messageTemplatePayload(
  template: string,
  toE164: string,
  n: MessageNotice,
): unknown {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: toE164.replace(/\D/g, ''),
    type: 'template',
    template: {
      name: template,
      language: { code: 'pt_PT' },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: cleanParam(n.from, 40) || 'Alguém' },
            { type: 'text', text: cleanParam(n.about, 60) || 'um anúncio' },
          ],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: '0',
          // The template's URL is https://nhonga.co.mz/{{1}}: send the path only.
          parameters: [{ type: 'text', text: n.href.replace(/^\/+/, '') }],
        },
      ],
    },
  };
}

export class WhatsAppMessageSender implements MessageNoticeSender {
  private readonly log = new Logger('WhatsApp');
  constructor(
    private readonly cfg: WhatsAppConfig,
    private readonly template: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  static fromEnv(env: NodeJS.ProcessEnv = process.env): MessageNoticeSender | null {
    const template = messageTemplateFromEnv(env);
    if (!template) return null;
    if (env['WHATSAPP_MODE'] === 'mock' && env['NODE_ENV'] !== 'production') {
      return { send: () => Promise.resolve({ sent: true }) };
    }
    const cfg = whatsAppConfigFromEnv(env);
    return cfg ? new WhatsAppMessageSender(cfg, template) : null;
  }

  async send(toE164: string, n: MessageNotice): Promise<{ sent: boolean }> {
    const url = `https://graph.facebook.com/${this.cfg.apiVersion}/${this.cfg.phoneNumberId}/messages`;
    try {
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.cfg.accessToken}`,
        },
        body: JSON.stringify(messageTemplatePayload(this.template, toE164, n)),
        signal: AbortSignal.timeout(8000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: { id?: string }[];
        error?: { code?: number };
      };
      if (!res.ok || !data.messages?.[0]?.id) {
        // Never log the number in full, the names or the listing.
        this.log.warn(
          `whatsapp_message_failed status=${res.status} code=${data.error?.code ?? '-'} to=…${toE164.slice(-3)}`,
        );
        return { sent: false };
      }
      return { sent: true };
    } catch (e) {
      this.log.warn(`whatsapp_message_error ${e instanceof Error ? e.name : 'unknown'}`);
      return { sent: false };
    }
  }
}
