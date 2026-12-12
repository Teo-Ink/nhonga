import { webUrlFor } from './social';
import { t } from './i18n';

// Sharing a listing from the app (GROW-01). Links point at the website, not
// at nhonga://: most people who receive a link on WhatsApp do not have the
// app, and the website shows them the listing (and its picture) at once.

export function listingUrl(webBase: string, slug: string): string {
  return `${webBase.replace(/\/+$/, '')}/produto/${encodeURIComponent(slug)}`;
}

/** The share picture (photo, price, place) the website draws for a listing. */
export function shareCardUrl(webBase: string, slug: string): string {
  return `${webBase.replace(/\/+$/, '')}/api/share/${encodeURIComponent(slug)}.png`;
}

export function shareMessage(title: string, price: string, url: string): string {
  return `${t('Veja este anúncio no Nhonga: «{title}» — {price}.', { title, price })}\n${url}`;
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export { webUrlFor };
