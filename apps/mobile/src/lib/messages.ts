import { locale, t } from './i18n';
// Small rules for the messages screens, kept apart so they can be tested.

/** "14:05" today, "ontem", or "12/12" for older messages (Maputo time). */
export function whenLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const tz = 'Africa/Maputo';
  const day = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: tz });
  if (day(d) === day(now)) {
    return d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', timeZone: tz });
  }
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (day(d) === day(yesterday)) return t('ontem');
  return d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', timeZone: tz });
}

/**
 * A listing title or seller name that arrived in a link. Anyone can craft a
 * link to this screen, so the text is kept to one short line and a value that
 * carries a web address is dropped: it must not pre-write a message that sends
 * the seller somewhere else.
 */
export function linkLabel(value: string | undefined, max = 120): string | undefined {
  if (typeof value !== 'string') return undefined;
  const line = value
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!line) return undefined;
  if (
    /(https?:|www\.|:\/\/|\b[a-z0-9-]+\.(?:com|net|org|co|mz|io|ly|me|app|link|info|xyz)\b)/i.test(
      line,
    )
  ) {
    return undefined;
  }
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** The first message a buyer is offered from a listing; they can change it. */
export function firstMessage(productTitle: string | undefined): string {
  return productTitle
    ? t('Olá! O anúncio «{title}» ainda está disponível?', { title: productTitle })
    : t('Olá! Tenho interesse no seu anúncio.');
}

/** A message can be sent when it has text and fits the API's limit. */
export function canSend(body: string): boolean {
  const t = body.trim();
  return t.length > 0 && t.length <= 2000;
}
