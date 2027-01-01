// BUY-01: the rules of the Compra Protegida, without a database.

export interface PurchaseRules {
  /** 'off': nobody sees it. 'simulated': the whole flow with pretend money. */
  readonly mode: 'off' | 'simulated';
  /** Nhonga's commission, in hundredths of a percent; paid by the seller. */
  readonly commissionBps: number;
  readonly maxPriceCents: number;
  readonly shipDays: number;
  /** After delivery, how many days the buyer has to check the product. */
  readonly checkDays: number;
  /** The same, when it came from another province. */
  readonly checkDaysOther: number;
  /** Sent, and no code after this long: the team looks into it. */
  readonly stuckDays: number;
  /** AUD-78: days the buyer has to send a return, then the seller to confirm it. */
  readonly returnDays: number;
  readonly categories: readonly string[];
}

const num = (raw: string | undefined, fallback: number): number => {
  const n = Number(raw);
  return raw !== undefined && raw !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
};

/**
 * There is no "live" mode on purpose: holding other people's money needs the
 * payment partner's written agreement and legal advice first. Until then any
 * other value means off.
 */
export function purchaseRules(
  env: Record<string, string | undefined> = process.env,
): PurchaseRules {
  return {
    mode: env['PROTECTED_PURCHASE'] === 'simulated' ? 'simulated' : 'off',
    commissionBps: Math.min(10_000, num(env['PROTECTED_COMMISSION_BPS'], 1000)),
    maxPriceCents: num(env['PROTECTED_MAX_MT'], 15_000) * 100,
    shipDays: num(env['PROTECTED_SHIP_DAYS'], 3),
    checkDays: num(env['PROTECTED_CHECK_DAYS'], 3),
    checkDaysOther: num(env['PROTECTED_CHECK_DAYS_OTHER'], 5),
    stuckDays: num(env['PROTECTED_STUCK_DAYS'], 14),
    returnDays: num(env['PROTECTED_RETURN_DAYS'], 7),
    categories: (env['PROTECTED_CATEGORIES'] ?? 'telemoveis,beleza,moda,electronica')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/** Days to check this purchase; further away means more time (owner, 28 Dec 2026). */
export const checkDaysFor = (rules: PurchaseRules, otherProvince: boolean): number =>
  otherProvince ? rules.checkDaysOther : rules.checkDays;

export const commissionOf = (priceCents: number, bps: number): number =>
  Math.round((priceCents * bps) / 10_000);

export interface Split {
  readonly refundCents: number;
  readonly payoutCents: number;
  readonly keptCents: number;
}

/**
 * Who gets what when `refundCents` goes back to the buyer. The commission is
 * charged on the product only, never on the carrier's fee, and only on what
 * the seller keeps: a sale undone costs no commission. A refund comes out of
 * the product first, because the carrier has been paid by then.
 */
export function split(
  priceCents: number,
  shippingCents: number,
  refundCents: number,
  bps: number,
): Split {
  const total = priceCents + shippingCents;
  const refund = Math.min(total, Math.max(0, Math.trunc(refundCents)));
  const kept = commissionOf(Math.max(0, priceCents - refund), bps);
  return { refundCents: refund, payoutCents: total - refund - kept, keptCents: kept };
}

/** The carrier's fee for this buyer, or null when the seller does not send there. */
export function shippingFor(
  l: { province: string | null; shipSameCents: number | null; shipOtherCents: number | null },
  buyerProvince: string,
): { cents: number; other: boolean } | null {
  const other = l.province !== buyerProvince;
  const cents = other ? l.shipOtherCents : l.shipSameCents;
  return cents === null ? null : { cents, other };
}

export const DISPUTE_REASONS = [
  'not_received',
  'different',
  'broken',
  'fake',
  'missing',
  'size',
] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];

/** Wrong delivery codes before the seller has to ask the team. */
export const MAX_CODE_ATTEMPTS = 10;

/** Why a listing cannot be sold with the Compra Protegida, or null. */
export function whyNot(
  l: {
    priceCents: number;
    category: string;
    vendorStatus: string;
    inStock: boolean;
    province: string | null;
  },
  rules: PurchaseRules,
): string | null {
  if (rules.mode === 'off') return 'A Compra Protegida ainda não está disponível.';
  if (l.vendorStatus !== 'active') return 'Só para lojas verificadas.';
  if (!rules.categories.includes(l.category)) return 'Ainda não está disponível nesta categoria.';
  if (l.priceCents <= 0) return 'O anúncio precisa de um preço.';
  if (l.priceCents > rules.maxPriceCents) {
    return `Só para preços até ${(rules.maxPriceCents / 100).toLocaleString('pt-PT')} MT.`;
  }
  if (!l.province) return 'Indique no anúncio onde está o artigo.';
  if (!l.inStock) return 'Este artigo está esgotado.';
  return null;
}
