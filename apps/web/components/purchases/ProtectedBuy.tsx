'use client';
import { useEffect, useState } from 'react';
import { useDict } from '../i18n/DictProvider';
import { formatPrice } from '../../lib/format';
import { fill, parseMeticais } from '../../lib/deals';
import { shippingTo, type ListingOffer, type Purchase } from '../../lib/purchases';

interface Province {
  code: string;
  name: string;
}

/**
 * "Comprar com proteção" on a listing (BUY-01). A choice, not a rule: the
 * contact buttons above stay as they are. Shows nothing while it is off or the
 * seller does not use it; the seller sees the switch instead.
 */
export function ProtectedBuy({ slug }: { slug: string }) {
  const t = useDict().purchases;
  const [offer, setOffer] = useState<ListingOffer | null>(null);
  const [provinces, setProvinces] = useState<Province[]>([]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await fetch(`/api/purchases/offer?product=${encodeURIComponent(slug)}`);
        const o = r.ok ? ((await r.json()) as { offer: ListingOffer | null }).offer : null;
        if (!live || !o || (!o.available && !o.owner)) return;
        const p = await fetch('/api/provinces');
        const list = p.ok ? ((await p.json()) as Province[] | { items: Province[] }) : [];
        if (!live) return;
        setProvinces(Array.isArray(list) ? list : list.items);
        setOffer(o);
      } catch {
        /* the listing works without it */
      }
    })();
    return () => {
      live = false;
    };
  }, [slug]);

  if (!offer) return null;
  return (
    <section className="protect" aria-labelledby="protect-title">
      <h2 id="protect-title" className="protect__title">
        {t.title}
      </h2>
      {offer.simulated ? <p className="protect__test">{t.simulated}</p> : null}
      {offer.owner ? (
        <Switch slug={slug} offer={offer} owner={offer.owner} />
      ) : (
        <Buy slug={slug} offer={offer} provinces={provinces} />
      )}
    </section>
  );
}

async function send<T>(
  path: string,
  body: unknown,
  fallback: string,
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  try {
    const res = await fetch(`/api/purchases${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as T & { detail?: string; message?: string };
    if (res.ok) return { ok: true, data };
    return { ok: false, status: res.status, message: data.detail ?? data.message ?? fallback };
  } catch {
    return { ok: false, status: 0, message: fallback };
  }
}
export { send as sendPurchase };

function Buy({
  slug,
  offer,
  provinces,
}: {
  slug: string;
  offer: ListingOffer;
  provinces: Province[];
}) {
  const t = useDict().purchases;
  const [open, setOpen] = useState(false);
  const [province, setProvince] = useState('');
  const [place, setPlace] = useState('');
  const [other, setOther] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shipping = province ? shippingTo(offer, province) : null;
  const total = shipping === null ? null : offer.priceCents + shipping;

  async function buy(e: React.FormEvent) {
    e.preventDefault();
    if (total === null) return;
    setBusy(true);
    setError('');
    const r = await send<Purchase>(
      '',
      {
        product: slug,
        province,
        deliverTo: place,
        totalCents: total,
        ...(other ? { receiver: { name, phone } } : {}),
      },
      t.error,
    );
    if (r.ok) {
      window.location.href = `/compras/${r.data.id}`;
      return;
    }
    if (r.status === 401) {
      window.location.href = `/entrar?next=${encodeURIComponent(`/produto/${slug}`)}`;
      return;
    }
    setError(r.message);
    setBusy(false);
  }

  return (
    <>
      <p className="protect__why">{t.why}</p>
      <ul className="protect__points">
        <li>{t.point_held}</li>
        <li>{fill(t.point_check, { days: offer.checkDays, far: offer.checkDaysOther })}</li>
        <li>{t.point_dispute}</li>
      </ul>
      {!open ? (
        <button type="button" className="btn btn--cta" onClick={() => setOpen(true)}>
          {t.buy}
        </button>
      ) : (
        <form className="offerbox__form" onSubmit={buy}>
          <label>
            <span>{t.province}</span>
            <select required value={province} onChange={(e) => setProvince(e.target.value)}>
              <option value="">{t.choose}</option>
              {provinces.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{t.place}</span>
            <input
              required
              minLength={5}
              maxLength={300}
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            />
          </label>
          <label className="protect__check">
            <input type="checkbox" checked={other} onChange={(e) => setOther(e.target.checked)} />
            <span>{t.other_receives}</span>
          </label>
          {other ? (
            <>
              <label>
                <span>{t.receiver_name}</span>
                <input
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                <span>{t.receiver_phone}</span>
                <input
                  required
                  inputMode="tel"
                  maxLength={20}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
              <p className="offerbox__hint">{t.receiver_hint}</p>
            </>
          ) : null}
          {province && shipping === null ? (
            <p className="offerbox__error" role="alert">
              {t.no_shipping}
            </p>
          ) : null}
          {total !== null && shipping !== null ? (
            <Sum price={offer.priceCents} shipping={shipping} total={total} />
          ) : null}
          <p className="offerbox__hint">{t.shared}</p>
          <div className="offerbox__actions">
            <button type="submit" className="btn btn--cta" disabled={busy || total === null}>
              {busy ? t.wait : t.continue}
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setOpen(false)}>
              {t.back}
            </button>
          </div>
          {error ? (
            <p className="offerbox__error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      )}
    </>
  );
}

/** Product, carrier and total, always together. */
export function Sum({
  price,
  shipping,
  total,
}: {
  price: number;
  shipping: number;
  total: number;
}) {
  const t = useDict().purchases;
  return (
    <dl className="protect__sum">
      <div>
        <dt>{t.price}</dt>
        <dd>{formatPrice(price)}</dd>
      </div>
      <div>
        <dt>{t.shipping}</dt>
        <dd>{shipping === 0 ? t.included : formatPrice(shipping)}</dd>
      </div>
      <div className="protect__total">
        <dt>{t.total}</dt>
        <dd>{formatPrice(total)}</dd>
      </div>
    </dl>
  );
}

/** "" = does not send there; "0" = included. */
const fee = (raw: string): number | null =>
  raw.trim() === '' ? null : raw.trim() === '0' ? 0 : parseMeticais(raw);
const shown = (cents: number | null): string => (cents === null ? '' : String(cents / 100));

function Switch({
  slug,
  offer,
  owner,
}: {
  slug: string;
  offer: ListingOffer;
  owner: { enabled: boolean; blocked: string | null };
}) {
  const t = useDict().purchases;
  const [on, setOn] = useState(owner.enabled);
  const [same, setSame] = useState(shown(offer.shipSameCents));
  const [other, setOther] = useState(shown(offer.shipOtherCents));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(enabled: boolean) {
    setBusy(true);
    setNote(null);
    const r = await send<{ enabled: boolean }>(
      '/switch',
      { product: slug, enabled, shipSameCents: fee(same), shipOtherCents: fee(other) },
      t.error,
    );
    setBusy(false);
    if (r.ok) {
      setOn(r.data.enabled);
      setNote({ ok: true, text: r.data.enabled ? t.switch_saved : t.switch_off_done });
    } else setNote({ ok: false, text: r.message });
  }

  if (owner.blocked && !on) return <p className="protect__why">{owner.blocked}</p>;
  return (
    <form
      className="offerbox__form"
      onSubmit={(e) => {
        e.preventDefault();
        void save(true);
      }}
    >
      <p className="protect__why">
        {fill(t.switch_intro, {
          percent: offer.commissionPercent,
          days: offer.shipDays,
          check: offer.checkDays,
          far: offer.checkDaysOther,
        })}
      </p>
      <label>
        <span>{t.fee_same}</span>
        <input
          inputMode="numeric"
          maxLength={9}
          value={same}
          onChange={(e) => setSame(e.target.value)}
        />
      </label>
      <label>
        <span>{t.fee_other}</span>
        <input
          inputMode="numeric"
          maxLength={9}
          value={other}
          onChange={(e) => setOther(e.target.value)}
        />
      </label>
      <p className="offerbox__hint">{t.fee_hint}</p>
      <div className="offerbox__actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {on ? t.switch_save : t.switch_on}
        </button>
        {on ? (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={() => void save(false)}
          >
            {t.switch_off}
          </button>
        ) : null}
      </div>
      {note ? (
        <p
          className={note.ok ? 'offerbox__hint' : 'offerbox__error'}
          role={note.ok ? 'status' : 'alert'}
        >
          {note.text}
        </p>
      ) : null}
    </form>
  );
}
