'use client';
import { useEffect, useState } from 'react';
import { useDict } from '../i18n/DictProvider';
import { formatPrice } from '../../lib/format';
import { fill, parseMeticais, shortDate, type OfferView } from '../../lib/deals';

/**
 * "Quanto quer pagar?" on a listing (AI-08). The buyer proposes a price; the
 * seller accepts, declines or answers with their own. An agreed price is shown
 * here only to this buyer, for 7 days. The deal is still made with the seller.
 */
export function OfferBox({
  slug,
  productId,
  priceCents,
}: {
  slug: string;
  productId: string;
  priceCents: number;
}) {
  const t = useDict();
  const d = t.deals;
  const locale = t.listing.locale;
  const [offer, setOffer] = useState<OfferView | null>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    fetch(`/api/deals/offers/mine?product=${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : { offer: null }))
      .then((data: { offer?: OfferView | null }) => {
        if (live) setOffer(data.offer ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [slug]);

  if (priceCents <= 0) return null;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    const cents = parseMeticais(amount);
    if (cents === null) {
      setMsg(d.pick_one);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/deals/offers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          items: [{ productId, offerCents: cents, ...(note.trim() ? { note: note.trim() } : {}) }],
        }),
      });
      if (res.status === 401) {
        window.location.href = `/entrar?next=${encodeURIComponent(`/produto/${slug}`)}`;
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        results?: Array<{ ok: boolean; message?: string; offer?: OfferView }>;
        message?: string;
      };
      const r = data.results?.[0];
      if (res.ok && r?.ok && r.offer) {
        setOffer(r.offer);
        setOpen(false);
        setAmount('');
        setNote('');
      } else {
        setMsg(r?.message ?? data.message ?? d.offer_error);
      }
    } catch {
      setMsg(d.offer_error);
    } finally {
      setBusy(false);
    }
  }

  const date = offer?.privateUntil ? shortDate(offer.privateUntil, locale) : '';
  const status = offer
    ? offer.status === 'pending'
      ? fill(d.offer_pending, { price: formatPrice(offer.offerCents) })
      : offer.status === 'accepted'
        ? fill(d.offer_accepted, {
            price: formatPrice(offer.privatePriceCents ?? offer.offerCents),
            date,
          })
        : offer.status === 'countered'
          ? fill(d.offer_countered, {
              price: formatPrice(offer.privatePriceCents ?? offer.counterCents ?? 0),
              date,
            })
          : offer.status === 'declined'
            ? fill(d.offer_declined, { price: formatPrice(offer.offerCents) })
            : fill(d.offer_expired, { price: formatPrice(offer.counterCents ?? offer.offerCents) })
    : '';
  const agreed = offer?.status === 'accepted' || offer?.status === 'countered';
  const canAsk = !offer || offer.status === 'declined' || offer.status === 'expired';

  return (
    <div className={`offerbox ${agreed ? 'offerbox--agreed' : ''}`}>
      {offer ? (
        <p className="offerbox__status" role="status">
          {agreed ? <strong>{status}</strong> : status}
          {agreed ? <span className="offerbox__hint"> {d.offer_contact}</span> : null}
        </p>
      ) : null}
      {canAsk && !open ? (
        <button
          type="button"
          className="btn btn--ghost offerbox__open"
          onClick={() => setOpen(true)}
        >
          {offer ? d.offer_again : d.offer_button}
        </button>
      ) : null}
      {open ? (
        <form className="offerbox__form" onSubmit={send}>
          <label>
            <span>{d.your_price}</span>
            <input
              inputMode="numeric"
              value={amount}
              maxLength={14}
              required
              autoFocus
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label>
            <span>{d.offer_note}</span>
            <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </label>
          <p className="offerbox__hint">{d.offer_hint}</p>
          <div className="offerbox__actions">
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? d.sending : d.offer_send}
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setOpen(false)}>
              {d.offer_cancel}
            </button>
          </div>
          {msg ? (
            <p className="offerbox__error" role="alert">
              {msg}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
