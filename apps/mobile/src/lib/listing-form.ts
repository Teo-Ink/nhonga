import { t } from './i18n';
// The rules of the "Publicar anúncio" form, free of React and Expo imports so
// they can be unit-tested with Node alone. The screen (app/publicar.tsx) holds
// the state and draws the four steps; everything it decides is decided here.
// The steps and the fields are the website's (UX-16): photos, what it is,
// price and place, then contact and publish.

/** Categories a person can publish in, in the order the website offers them. */
export const SELL_CATEGORIES: readonly { slug: string; label: string }[] = [
  { slug: 'viaturas', label: 'Viaturas' },
  { slug: 'imoveis', label: 'Imóveis' },
  { slug: 'empregos', label: 'Empregos' },
  { slug: 'servicos', label: 'Serviços' },
  { slug: 'eventos', label: 'Eventos' },
  { slug: 'moda', label: 'Moda' },
  { slug: 'electronica', label: 'Eletrónica' },
  { slug: 'telemoveis', label: 'Telemóveis' },
  { slug: 'casa', label: 'Casa e Cozinha' },
  { slug: 'alimentacao', label: 'Alimentação' },
  { slug: 'beleza', label: 'Beleza e Saúde' },
];

export const CONDITIONS = ['Novo', 'Usado como novo', 'Usado'] as const;
export const STEP_NAMES = [
  'Fotos',
  'O que está a vender?',
  'Preço e local',
  'Contacto e publicar',
] as const;
export const LAST_STEP = 4;
/** Photos a free shop may add; the server has the final say (plan limits). */
export const MAX_PHOTOS = 8;
/** Longest side of a photo after it is made smaller on the phone. */
export const PHOTO_MAX_SIDE = 1600;
/**
 * The API accepts 12 MB per request. The photos travel inside it as text, so
 * the form stops a little before that and asks for fewer photos, instead of
 * letting the upload fail after minutes on a slow connection.
 */
export const MAX_UPLOAD_CHARS = 11_000_000;

export type PriceMode = 'price' | 'agree' | 'free';

export interface ListingDraft {
  title: string;
  category: string;
  description: string;
  /** As typed: digits grouped with dots ("8.500"). */
  price: string;
  priceMode: PriceMode;
  negotiable: boolean;
  condition: string;
  province: string;
  districtId: string;
  /** Category fields: key → short text. */
  attrs: Record<string, string>;
  shopName: string;
}

export const EMPTY_DRAFT: ListingDraft = {
  title: '',
  category: '',
  description: '',
  price: '',
  priceMode: 'price',
  negotiable: false,
  condition: '',
  province: '',
  districtId: '',
  attrs: {},
  shopName: '',
};

/** "8500" → "8.500": digits only, grouped the way prices are written here. */
export function groupThousands(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** The typed price in meticais, or NaN when it is not a number. */
export function parsePrice(raw: string): number {
  const cleaned = raw.replace(/[.\s]/g, '').replace(',', '.');
  return cleaned === '' ? NaN : Number(cleaned);
}

/** Jobs and services may be published without a photo. */
export function needsPhotos(category: string): boolean {
  return category !== 'empregos' && category !== 'servicos';
}

/** "Estado" (new or used) makes no sense for a job, a service or a house. */
export function hasCondition(category: string): boolean {
  return category !== '' && needsPhotos(category) && category !== 'imoveis';
}

function priceValid(d: ListingDraft): boolean {
  if (d.priceMode !== 'price') return true;
  const n = parsePrice(d.price);
  return Number.isFinite(n) && n > 0;
}

/** What each step needs before "Continuar" moves on. */
export function stepValid(step: number, d: ListingDraft, needsShopName: boolean): boolean {
  if (step === 2) return d.title.trim().length >= 3 && d.category !== '';
  if (step === 3) return priceValid(d) && d.districtId !== '';
  if (step === 4) return !needsShopName || d.shopName.trim().length >= 2;
  return true;
}

/** The first step that still misses something, or null when all is filled in. */
export function firstInvalidStep(d: ListingDraft, needsShopName: boolean): number | null {
  for (const n of [2, 3, 4]) if (!stepValid(n, d, needsShopName)) return n;
  return null;
}

/** What a step is missing, in words, for the line under the button. */
export function stepProblem(step: number, d: ListingDraft, needsShopName: boolean): string {
  if (stepValid(step, d, needsShopName)) return '';
  if (step === 2) return t('Indique o título (3 letras ou mais) e a categoria.');
  if (step === 3) return t('Indique o preço, a província e o distrito.');
  return t('Dê um nome à sua loja (2 letras ou mais).');
}

export interface ListingPayload {
  title: string;
  category: string;
  description: string;
  priceCents: number;
  stock: number;
  photos: string[];
  districtId: string;
  attributes: Record<string, string>;
  shopName?: string;
}

/** What the API receives. The same shape the website sends. */
export function buildListing(
  d: ListingDraft,
  photos: readonly string[],
  needsShopName: boolean,
): ListingPayload {
  const attributes: Record<string, string> = {};
  for (const [k, v] of Object.entries(d.attrs)) if (v.trim() !== '') attributes[k] = v.trim();
  if (hasCondition(d.category) && d.condition) attributes['Estado'] = d.condition;
  if (d.priceMode === 'price' && d.negotiable) attributes['Negociável'] = 'Sim';
  if (d.priceMode === 'agree') attributes['Preço'] = 'A combinar';
  if (d.priceMode === 'free') attributes['Preço'] = 'Grátis';
  const shopName = d.shopName.trim();
  return {
    title: d.title.trim(),
    category: d.category,
    description: d.description.trim(),
    priceCents: d.priceMode === 'price' ? Math.round(parsePrice(d.price) * 100) : 0,
    stock: 1,
    photos: [...photos],
    districtId: d.districtId,
    attributes,
    ...(needsShopName && shopName ? { shopName } : {}),
  };
}

/** True while the photos together still fit in one request. */
export function photosFit(photos: readonly string[]): boolean {
  let total = 0;
  for (const p of photos) total += p.length;
  return total <= MAX_UPLOAD_CHARS;
}

/**
 * The size to ask for so the longest side is at most `max`. Only one side is
 * given, the other follows in proportion. Null = already small enough.
 */
export function shrinkTo(
  width: number,
  height: number,
  max = PHOTO_MAX_SIDE,
): { width: number } | { height: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  if (Math.max(width, height) <= max) return null;
  return width >= height ? { width: max } : { height: max };
}

/** Set or clear one category field. */
export function withAttr(
  attrs: Record<string, string>,
  key: string,
  value: string,
): Record<string, string> {
  const out = { ...attrs };
  if (value.trim() === '') delete out[key];
  else out[key] = value;
  return out;
}

/**
 * The category fields to keep when the category changes: only the
 * neighbourhood, which is about the place and not about the item.
 */
export function keepPlace(attrs: Record<string, string>): Record<string, string> {
  return attrs['Bairro'] ? { Bairro: attrs['Bairro'] } : {};
}

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

/**
 * A draft read back from the phone. Only the fields this form wrote are kept,
 * each cut to the length the API accepts, so a damaged file cannot break the
 * screen. Photos are not part of a draft.
 */
export function parseDraft(raw: string | null): ListingDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const attrs: Record<string, string> = {};
    if (v.attrs && typeof v.attrs === 'object' && !Array.isArray(v.attrs)) {
      for (const [k, val] of Object.entries(v.attrs as Record<string, unknown>).slice(0, 40)) {
        if (typeof val === 'string' && k.length <= 40) attrs[k] = val.slice(0, 120);
      }
    }
    const mode = v.priceMode;
    const category = str(v.category, 64);
    return {
      title: str(v.title, 140),
      category: SELL_CATEGORIES.some((c) => c.slug === category) ? category : '',
      description: str(v.description, 4000),
      price: groupThousands(str(v.price, 20)),
      priceMode: mode === 'agree' || mode === 'free' ? mode : 'price',
      negotiable: v.negotiable === true,
      condition: (CONDITIONS as readonly string[]).includes(str(v.condition, 40))
        ? str(v.condition, 40)
        : '',
      province: str(v.province, 8),
      districtId: str(v.districtId, 64),
      attrs,
      shopName: str(v.shopName, 80),
    };
  } catch {
    return null;
  }
}

/** The step a saved draft was on (1 to 4); 1 when the file does not say. */
export function parseDraftStep(raw: string | null): number {
  if (!raw) return 1;
  try {
    const v = JSON.parse(raw) as { step?: unknown } | null;
    const n = v && typeof v === 'object' ? v.step : undefined;
    return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= LAST_STEP ? n : 1;
  } catch {
    return 1;
  }
}

const PHOTO_PREFIX = 'data:image/jpeg;base64,';

/**
 * Photos read back from the phone: only what this form wrote (JPEG data
 * URLs), at most the number a listing takes, and only while they still fit
 * in one request.
 */
export function parsePhotos(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    const out: string[] = [];
    for (const p of v) {
      if (typeof p !== 'string' || !p.startsWith(PHOTO_PREFIX)) continue;
      if (out.length >= MAX_PHOTOS || !photosFit([...out, p])) break;
      out.push(p);
    }
    return out;
  } catch {
    return [];
  }
}

/** True when nothing has been typed, so there is nothing worth keeping. */
export function isEmptyDraft(d: ListingDraft): boolean {
  return (
    d.title.trim() === '' &&
    d.category === '' &&
    d.description.trim() === '' &&
    d.price === '' &&
    d.districtId === '' &&
    d.shopName.trim() === ''
  );
}

export type PublishProblem =
  'signin' | 'phone' | 'daily' | 'plan' | 'photos' | 'invalid' | 'offline';

/**
 * Why publishing failed and what to tell the seller. The server's own
 * sentence is used when it has one for this case (limits name the number);
 * otherwise a plain one from here.
 */
export function publishProblem(
  status: number,
  code: string | undefined,
  message: string | undefined,
): { kind: PublishProblem; text: string } {
  const said = message && message.length <= 300 ? message : '';
  if (status === 0) {
    return {
      kind: 'offline',
      text: t('Sem ligação à internet. O anúncio está guardado neste telemóvel; tente outra vez.'),
    };
  }
  if (status === 401) return { kind: 'signin', text: t('Entre na sua conta para publicar.') };
  if (status === 413) {
    return {
      kind: 'photos',
      text: t('As fotos são demasiado pesadas. Retire uma e tente outra vez.'),
    };
  }
  if (status === 429) {
    return {
      kind: 'daily',
      text: said || t('Chegou ao limite de anúncios por dia. Tente amanhã.'),
    };
  }
  if (status === 403 && code === 'phone_required') {
    return { kind: 'phone', text: said || t('Confirme o seu número de telefone para publicar.') };
  }
  if (status === 403) {
    return { kind: 'plan', text: said || t('O seu plano não permite publicar este anúncio.') };
  }
  if (status === 400 || status === 422) {
    return { kind: 'invalid', text: said || t('Há um campo por corrigir. Reveja o anúncio.') };
  }
  return { kind: 'offline', text: t('Não foi possível publicar agora. Tente outra vez.') };
}
