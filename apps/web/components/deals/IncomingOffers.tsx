'use client';
import { useEffect, useState } from 'react';
import { useDict } from '../i18n/DictProvider';
import { formatPrice } from '../../lib/format';
import { fill, parseMeticais, shortDate, type IncomingOffer } from '../../lib/deals';

interface AiStatus {
  used: number;
  limit: number;
  unlimited: boolean;
  via: 'pro' | 'ai' | null;
  until: string | null;
  priceCents: number;
}

type Load<T> =
  { state: 'loading' } | { state: 'signin' } | { state: 'error' } | { state: 'done'; v: T };

/** The seller's Modo IA appearances this month (AI-08). */
export function AiStatusCard() {
  const t = useDict();
  const d = t.deals;
  const [s, setS] = useState<AiStatus | null>(null);
  useEffect(() => {
    fetch('/api/deals/ai-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((v: AiStatus | null) => setS(v && typeof v.used === 'number' ? v : null))
      .catch(() => {});
  }, []);
  if (!s) return null;
  const left = Math.max(0, s.limit - s.used);
  return (
    <section className="card aistatus" aria-labelledby="aistatus-title">
      <h2 id="aistatus-title" className="card__title">
        {d.ai_card_title}
      </h2>
      {s.unlimited ? (
        <p>
          {s.via === 'pro'
            ? d.ai_card_unlimited_pro
            : fill(d.ai_card_unlimited_ai, {
                date: s.until ? shortDate(s.until, t.listing.locale) : '',
              })}
        </p>
      ) : (
        <>
          <p>
            {fill(d.ai_card_used, { used: s.used, limit: s.limit })}{' '}
            {left > 0 ? fill(d.ai_card_left, { left }) : d.ai_card_none_left}
          </p>
          <meter
            className="aistatus__meter"
            min={0}
            max={s.limit}
            value={Math.min(s.used, s.limit)}
          />
          <a className="btn btn--primary" href="/vender/planos#visibilidade-ia">
            {fill(d.ai_card_cta, { price: formatPrice(s.priceCents) })}
          </a>
        </>
      )}
    </section>
  );
}

/** Price offers on the seller's listings, with accept, decline and answer (AI-08). */
export function IncomingOffers() {
  const t = useDict();
  const d = t.deals;
  const locale = t.listing.locale;
  const [load, setLoad] = useState<Load<IncomingOffer[]>>({ state: 'loading' });
  const [counter, setCounter] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch('/api/deals/offers/incoming')
      .then(async (r) => {
        if (r.status === 401) return setLoad({ state: 'signin' });
        const data = (await r.json()) as { items?: IncomingOffer[] };
        setLoad(r.ok && data.items ? { state: 'done', v: data.items } : { state: 'error' });
      })
      .catch(() => setLoad({ state: 'error' }));
  }, []);

  async function respond(o: IncomingOffer, action: 'accept' | 'decline' | 'counter') {
    let body: { action: string; counterCents?: number } = { action };
    if (action === 'counter') {
      const cents = parseMeticais(counter[o.id] ?? '');
      if (cents === null) {
        setErrors((e) => ({ ...e, [o.id]: d.counter_label }));
        return;
      }
      body = { action, counterCents: cents };
    }
    setBusy(o.id);
    setErrors((e) => ({ ...e, [o.id]: '' }));
    try {
      const res = await fetch(`/api/deals/offers/${encodeURIComponent(o.id)}/respond`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<IncomingOffer> & {
        message?: string;
      };
      if (!res.ok) {
        setErrors((e) => ({ ...e, [o.id]: data.message ?? d.respond_error }));
        return;
      }
      setOpen(null);
      setLoad((cur) =>
        cur.state === 'done'
          ? { state: 'done', v: cur.v.map((x) => (x.id === o.id ? { ...x, ...data } : x)) }
          : cur,
      );
    } catch {
      setErrors((e) => ({ ...e, [o.id]: d.respond_error }));
    } finally {
      setBusy(null);
    }
  }

  if (load.state === 'loading') return <p className="account__muted">{d.loading}</p>;
  if (load.state === 'signin') {
    return (
      <p>
        <a
          className="btn btn--primary"
          href={`/entrar?next=${encodeURIComponent('/vender/propostas')}`}
        >
          {t.deals.sign_in}
        </a>
      </p>
    );
  }
  if (load.state === 'error') return <p role="alert">{d.respond_error}</p>;
  if (load.v.length === 0) return <p className="account__muted">{d.incoming_none}</p>;

  const statusText = (o: IncomingOffer): string => {
    const date = o.privateUntil ? shortDate(o.privateUntil, locale) : '';
    switch (o.status) {
      case 'pending':
        return d.status_pending;
      case 'accepted':
        return fill(d.status_accepted, { price: formatPrice(o.offerCents), date });
      case 'countered':
        return fill(d.status_countered, { price: formatPrice(o.counterCents ?? 0), date });
      case 'declined':
        return d.status_declined;
      default:
        return d.status_expired;
    }
  };

  return (
    <ul className="offers">
      {load.v.map((o) => (
        <li key={o.id} className={`offers__item offers__item--${o.status}`}>
          <a className="offers__title" href={`/produto/${o.product.slug}`}>
            {o.product.title}
          </a>
          <p className="offers__line">
            {fill(d.incoming_from, {
              name: o.buyerName,
              offer: formatPrice(o.offerCents),
              price: formatPrice(o.listPriceCents),
            })}
          </p>
          {o.note ? <p className="offers__note">«{o.note}»</p> : null}
          <p className="offers__status">{statusText(o)}</p>
          {o.status === 'pending' ? (
            <div className="offers__actions">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                disabled={busy === o.id}
                onClick={() => void respond(o, 'accept')}
              >
                {d.accept}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={busy === o.id}
                onClick={() => setOpen(open === o.id ? null : o.id)}
                aria-expanded={open === o.id}
              >
                {d.counter}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={busy === o.id}
                onClick={() => void respond(o, 'decline')}
              >
                {d.decline}
              </button>
            </div>
          ) : null}
          {open === o.id ? (
            <form
              className="offers__counter"
              onSubmit={(e) => {
                e.preventDefault();
                void respond(o, 'counter');
              }}
            >
              <label>
                <span>{d.counter_label}</span>
                <input
                  inputMode="numeric"
                  maxLength={14}
                  autoFocus
                  value={counter[o.id] ?? ''}
                  onChange={(e) => setCounter((c) => ({ ...c, [o.id]: e.target.value }))}
                />
              </label>
              <button type="submit" className="btn btn--primary btn--sm" disabled={busy === o.id}>
                {d.counter_send}
              </button>
            </form>
          ) : null}
          {errors[o.id] ? (
            <p className="offers__error" role="alert">
              {errors[o.id]}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
