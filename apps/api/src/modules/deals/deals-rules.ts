// AI-08 rules, free of framework imports so they can be tested directly.

/** Days an agreed or answered price stays private to the buyer. */
export const PRIVATE_PRICE_DAYS = 7;
/** Listings in the Modo IA top. */
export const TOP_SIZE = 5;
/** At most this many listings of one seller in the top, so it stays varied. */
export const TOP_PER_SELLER = 2;
/** Offers one request may send (the five of the top). */
export const MAX_OFFERS_PER_REQUEST = TOP_SIZE;

/** The month an appearance belongs to: YYYY-MM in Mozambique time (UTC+2). */
export function monthKey(at: Date = new Date()): string {
  const local = new Date(at.getTime() + 2 * 3_600_000);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Lower case, no accents, single spaces: "Chókwè " → "chokwe". */
export function foldName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface DistrictRow {
  readonly id: string;
  readonly name: string;
  readonly province: string;
}

/**
 * The district a place name refers to. Exact match first (ignoring accents and
 * case), then a district whose name contains the place or the other way round
 * ("Cidade de Xai-Xai" ↔ "Xai-Xai"). With a province, districts there win.
 */
export function matchDistrict(
  place: string | undefined,
  districts: readonly DistrictRow[],
  province?: string,
): DistrictRow | null {
  const want = place ? foldName(place) : '';
  if (want.length < 3) return null;
  const pool = province
    ? [...districts].sort(
        (a, b) => Number(b.province === province) - Number(a.province === province),
      )
    : districts;
  const exact = pool.find((d) => foldName(d.name) === want);
  if (exact) return exact;
  return (
    pool.find((d) => {
      const n = foldName(d.name);
      return n.length >= 3 && (n.includes(want) || want.includes(n));
    }) ?? null
  );
}

export interface Candidate {
  readonly vendorId: string;
}

/**
 * The top of the ranked list: in rank order, skipping sellers that may not
 * appear and keeping at most `perSeller` listings of one seller.
 */
export function pickTop<T extends Candidate>(
  ranked: readonly T[],
  mayAppear: (vendorId: string) => boolean,
  size = TOP_SIZE,
  perSeller = TOP_PER_SELLER,
): T[] {
  const out: T[] = [];
  const perVendor = new Map<string, number>();
  for (const item of ranked) {
    if (out.length >= size) break;
    if (!mayAppear(item.vendorId)) continue;
    const n = perVendor.get(item.vendorId) ?? 0;
    if (n >= perSeller) continue;
    perVendor.set(item.vendorId, n + 1);
    out.push(item);
  }
  return out;
}

/**
 * Whether an appearance earns a notice. With 30 free appearances a notice for
 * each would be noise: the seller hears at the first, every tenth, when 5 are
 * left and at the last. The Propostas page always shows the live count.
 */
export function shouldNotify(used: number, limit: number): boolean {
  return used === 1 || used === limit || used % 10 === 0 || limit - used === 5;
}

/** The notice a free seller gets after appearing in the Modo IA top. */
export function appearanceNotice(
  used: number,
  limit: number,
  planPriceLabel: string,
): { title: string; body: string } {
  const left = Math.max(0, limit - used);
  const times = used === 1 ? 'vez' : 'vezes';
  if (left > 0) {
    return {
      title: `A sua loja apareceu no Modo IA (${used} de ${limit} este mês)`,
      body: `Apareceu ${used} ${times} este mês nos 5 melhores resultados do Modo IA. Restam-lhe ${left}. Para aparecer sem limite, active Visibilidade IA por ${planPriceLabel} por mês.`,
    };
  }
  return {
    title: 'Usou as aparições grátis no Modo IA deste mês',
    body: `A sua loja apareceu ${used} ${times} nos 5 melhores resultados do Modo IA e não volta a aparecer lá até ao próximo mês. Para continuar a aparecer, active Visibilidade IA por ${planPriceLabel} por mês. Os seus anúncios continuam na pesquisa normal.`,
  };
}

/** Why an offer cannot be sent, or null when it can. */
export function offerProblem(offerCents: number, listPriceCents: number): string | null {
  if (!Number.isInteger(offerCents) || offerCents <= 0) return 'Indique quanto quer pagar.';
  if (offerCents % 100 !== 0) return 'Indique um valor em meticais, sem cêntimos.';
  if (listPriceCents <= 0) return 'Este anúncio não tem preço. Fale com o vendedor.';
  if (offerCents >= listPriceCents) {
    return 'A sua proposta tem de ser mais baixa do que o preço do anúncio.';
  }
  return null;
}

/** Why a seller's answer price cannot be sent, or null when it can. */
export function counterProblem(
  counterCents: number,
  offerCents: number,
  listPriceCents: number,
): string | null {
  if (!Number.isInteger(counterCents) || counterCents <= 0) return 'Indique o seu preço.';
  if (counterCents % 100 !== 0) return 'Indique um valor em meticais, sem cêntimos.';
  if (counterCents <= offerCents) {
    return 'O seu preço é igual ou mais baixo do que a proposta: use «Aceitar».';
  }
  if (counterCents >= listPriceCents) {
    return 'O seu preço tem de ser mais baixo do que o preço do anúncio.';
  }
  return null;
}

/** Meticais as people write them: 1 500 MT. */
export function mtLabel(cents: number): string {
  return `${Math.round(cents / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} MT`;
}

/**
 * The SMS a shop gets for a new proposal. Plain letters only: one accent makes
 * the whole SMS cost more than double, and it must fit one message (160).
 */
export function offerSmsText(offerCents: number, title: string): string {
  const plain = (v: string) =>
    v
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e]/g, '')
      .replace(/["\\^{}[\]~|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const head = `Nhonga: proposta de ${plain(mtLabel(offerCents))} por "`;
  const tail = '". Responda: https://nhonga.co.mz/vender/propostas';
  const room = 160 - head.length - tail.length;
  const name = plain(title);
  return head + (name.length > room ? `${name.slice(0, room - 3).trimEnd()}...` : name) + tail;
}
