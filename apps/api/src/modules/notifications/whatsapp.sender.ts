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
