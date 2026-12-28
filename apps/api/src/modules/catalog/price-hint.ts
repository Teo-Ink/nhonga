// Help with the price (GROW-06): while a seller writes a listing, the form
// shows what similar listings ask, so the price is realistic and sells.
//
// "Similar" is the same category (and the categories under it) with the
// words of the title. With too few matches the rarer words are dropped, one
// at a time; with fewer than MIN_SAMPLE matches nothing is shown rather than
// a misleading range.

export const MIN_SAMPLE = 5;

/** The words to try, most specific set first: all of them, then fewer. */
export function wordSets(tokens: readonly string[]): string[][] {
  const words = [...new Set(tokens)].filter((w) => w.length >= 3 && !/^\d+$/.test(w));
  // Longer words are usually the more specific ones (marca, modelo).
  const ranked = [...words].sort((a, b) => b.length - a.length).slice(0, 4);
  const sets: string[][] = [];
  for (let n = ranked.length; n >= 1; n--) sets.push(ranked.slice(0, n));
  return sets;
}

/** The value at fraction p of sorted numbers (linear interpolation). */
export function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return Math.round(sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo));
}

/** Rounds a price the way people write them: 18 437 → 18 500. */
export function roundPrice(cents: number): number {
  const mt = cents / 100;
  const step =
    mt >= 1_000_000 ? 10_000 : mt >= 100_000 ? 5_000 : mt >= 10_000 ? 500 : mt >= 1_000 ? 50 : 10;
  return Math.max(step, Math.round(mt / step) * step) * 100;
}

export interface PriceHint {
  count: number;
  lowCents: number;
  midCents: number;
  highCents: number;
}

export function hintFrom(prices: readonly number[]): PriceHint | null {
  const p = prices.filter((x) => x > 0).sort((a, b) => a - b);
  if (p.length < MIN_SAMPLE) return null;
  return {
    count: p.length,
    lowCents: roundPrice(quantile(p, 0.25)),
    midCents: roundPrice(quantile(p, 0.5)),
    highCents: roundPrice(quantile(p, 0.75)),
  };
}

export type PriceVerdict = 'very_low' | 'good' | 'normal' | 'high';
export interface PriceCheck {
  verdict: PriceVerdict;
  count: number;
  lowCents: number;
  highCents: number;
}

/**
 * How a price compares with similar listings (TRUST-02). A price far below the
 * rest is a warning, not a bargain: it is the commonest sign of a scam.
 */
export function checkPrice(priceCents: number, hint: PriceHint | null): PriceCheck | null {
  if (!hint || priceCents <= 0) return null;
  const { count, lowCents, midCents, highCents } = hint;
  const verdict: PriceVerdict =
    priceCents < lowCents * 0.7
      ? 'very_low'
      : priceCents <= midCents * 0.97
        ? 'good'
        : priceCents <= highCents
          ? 'normal'
          : 'high';
  return { verdict, count, lowCents, highCents };
}
