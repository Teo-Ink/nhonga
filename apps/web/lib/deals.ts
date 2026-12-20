// AI-08 helpers shared by the Modo IA top, the offer box and the seller's list.
import type { ProductListItem } from './api';

export interface AiTopResult {
  understood: {
    query: string;
    category?: string;
    province?: string;
    district?: { id: string; name: string };
    place?: string;
    minPriceCents?: number;
    maxPriceCents?: number;
    sort?: string;
  };
  items: ProductListItem[];
  total: number;
  configured: boolean;
}

export type OfferStatus = 'pending' | 'accepted' | 'countered' | 'declined' | 'expired';

export interface OfferView {
  id: string;
  status: OfferStatus;
  offerCents: number;
  listPriceCents: number;
  counterCents: number | null;
  privatePriceCents: number | null;
  privateUntil: string | null;
  createdAt: string;
}

export interface IncomingOffer extends OfferView {
  note: string | null;
  buyerName: string;
  product: { slug: string; title: string };
}

/** Fill {name} placeholders. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}

/** Whole meticais typed by a person ("3 000", "3.000", "3000 MT") as cents. */
export function parseMeticais(input: string): number | null {
  const digits = input
    .replace(/mt/gi, '')
    .replace(/[\s.]/g, '')
    .replace(/,\d{0,2}$/, '');
  if (!/^\d{1,11}$/.test(digits)) return null;
  const n = Number(digits);
  return n > 0 ? n * 100 : null;
}

/** The results-page address with the same filters as the AI top. */
export function searchHref(u: AiTopResult['understood']): string {
  const p = new URLSearchParams();
  if (u.query) p.set('q', u.query);
  if (u.category) p.set('category', u.category);
  if (u.province) p.set('province', u.province);
  if (u.district) p.set('district', u.district.id);
  if (u.minPriceCents) p.set('minPrice', String(u.minPriceCents));
  if (u.maxPriceCents) p.set('maxPrice', String(u.maxPriceCents));
  if (u.sort) p.set('sort', u.sort);
  return `/pesquisa?${p.toString()}`;
}

/** A starting amount for an offer: the budget the person said, when lower. */
export function suggestedOffer(priceCents: number, budgetCents?: number): string {
  if (budgetCents && budgetCents < priceCents) return String(Math.floor(budgetCents / 100));
  return '';
}

export function shortDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale === 'en' ? 'en-GB' : 'pt-PT', {
    day: 'numeric',
    month: 'long',
  });
}
