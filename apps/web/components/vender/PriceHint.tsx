'use client';
import { useEffect, useState } from 'react';
import { formatPrice } from '../../lib/format';

interface Hint {
  count: number;
  lowCents: number;
  midCents: number;
  highCents: number;
}

// GROW-06: what similar listings ask, under the price field. Waits until the
// seller stops typing the title, and shows nothing when there are too few.
export function PriceHint({
  category,
  title,
  onUse,
  t,
}: {
  category: string;
  title: string;
  onUse: (cents: number) => void;
  t: { hint: string; use: string };
}) {
  const [hint, setHint] = useState<Hint | null>(null);

  useEffect(() => {
    setHint(null);
    if (!category || title.trim().length < 3) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      const qs = new URLSearchParams({ category, title: title.trim() });
      void fetch(`/api/price-hint?${qs}`, { signal: ctl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<{ hint: Hint | null }>) : null))
        .then((d) => setHint(d?.hint ?? null))
        .catch(() => {});
    }, 400);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [category, title]);

  if (!hint) return null;
  const text = t.hint
    .replace('{n}', String(hint.count))
    .replace('{low}', formatPrice(hint.lowCents))
    .replace('{high}', formatPrice(hint.highCents))
    .replace('{mid}', formatPrice(hint.midCents));
  return (
    <p className="pricehint" role="status">
      <span>{text}</span>{' '}
      <button type="button" className="pricehint__use" onClick={() => onUse(hint.midCents)}>
        {t.use.replace('{mid}', formatPrice(hint.midCents))}
      </button>
    </p>
  );
}
