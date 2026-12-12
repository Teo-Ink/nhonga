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
