'use client';
import { useCallback, useEffect, useState } from 'react';
import { useDict } from '../i18n/DictProvider';
import { formatPrice } from '../../lib/format';
import { fill } from '../../lib/deals';
import type { Purchase } from '../../lib/purchases';
import { PhotoStrip, ProofPhotos } from './ProofPhotos';
import { sendPurchase, Sum } from './ProtectedBuy';

const REASONS = ['not_received', 'different', 'broken', 'fake', 'missing', 'size'] as const;

/** One purchase, for whichever side is looking: where it stands and what to do next. */
export function PurchasePage({ id }: { id: string }) {
  const dict = useDict();
  const t = dict.purchases;
  const [p, setP] = useState<Purchase | null>(null);
  const [state, setState] = useState<'loading' | 'signin' | 'absent' | 'error' | 'done'>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/purchases/${id}`);
      if (r.status === 401) return setState('signin');
      if (r.status === 404) return setState('absent');
      if (!r.ok) return setState('error');
      setP((await r.json()) as Purchase);
      setState('done');
    } catch {
      setState('error');
    }
  }, [id]);
  useEffect(() => void load(), [load]);

  async function act(step: string, body: unknown = {}) {
    setBusy(true);
    setError('');
    const r = await sendPurchase<Purchase>(`/${id}/${step}`, body, t.error);
    setBusy(false);
    if (r.ok) setP(r.data);
    else {
      setError(r.message);
      if (r.status === 409) void load();
    }
  }

  if (state === 'loading') return <p role="status">{t.loading}</p>;
  if (state === 'signin') {
    return (
      <a className="btn btn--primary" href={`/entrar?next=/compras/${id}`}>
        {t.sign_in}
      </a>
    );
  }
  if (state !== 'done' || !p) return <p role="alert">{state === 'absent' ? t.absent : t.error}</p>;

  const buyer = p.side === 'buyer';
  const when = (iso: string | null): string =>
    iso
      ? new Date(iso).toLocaleString(dict.listing.locale === 'en' ? 'en-GB' : 'pt-MZ', {
          dateStyle: 'short',
          timeStyle: 'short',
        })
      : '';
  const next =
    p.status === 'paid'
      ? fill(buyer ? t.next_paid_buyer : t.next_paid_seller, { date: when(p.shipBy) })
      : p.status === 'delivered'
        ? fill(buyer ? t.next_delivered_buyer : t.next_delivered_seller, {
            date: when(p.releaseAt),
          })
        : p.status === 'disputed' && p.returnRequestedAt
          ? p.returnedAt
            ? t.return_back
            : p.disputeReason === 'size'
              ? buyer
                ? t.return_size_buyer
                : t.return_size_seller
              : buyer
                ? t.return_buyer
                : t.return_seller
          : buyer
            ? t.next_buyer[p.status]
            : t.next_seller[p.status];

  const returning = p.status === 'disputed' && !!p.returnRequestedAt && !p.returnedAt;

  return (
    <article className="purchase">
      <p className="protect__test">{t.simulated}</p>
      <header className="purchase__head">
        <h1 className="dash__title">{p.product.title}</h1>
        <p className="account__muted">
          {p.reference}, {buyer ? t.bought_from : t.sold_to} {p.otherName}
        </p>
        <p className="purchase__status" role="status">
          <strong>{t.status[p.status]}</strong> {next}
          {returning && p.returnSentAt
            ? ` ${buyer ? t.return_sent_buyer : t.return_sent_seller}`
            : ''}
          {returning && p.returnDueAt
            ? ` ${fill(t.return_until, { date: when(p.returnDueAt) })}`
            : ''}
        </p>
      </header>

      {error ? (
        <p className="offerbox__error" role="alert">
          {error}
        </p>
      ) : null}

      {buyer ? (
        <BuyerSteps p={p} busy={busy} act={act} />
      ) : (
        <SellerSteps p={p} busy={busy} act={act} />
      )}

      <section className="card purchase__card">
        <h2 className="card__title">{t.details}</h2>
        <Sum price={p.priceCents} shipping={p.shippingCents} total={p.totalCents} />
        {!buyer && p.commissionCents !== null ? (
          <p>
            {fill(t.you_get, {
              commission: formatPrice(
                p.payoutCents === null
                  ? p.commissionCents
                  : p.totalCents - p.payoutCents - (p.refundCents ?? 0),
              ),
              net: formatPrice(p.payoutCents ?? p.totalCents - p.commissionCents),
            })}
          </p>
        ) : null}
        {p.refundCents ? <p>{fill(t.refunded, { amount: formatPrice(p.refundCents) })}</p> : null}
        <p>
          <strong>{t.deliver_to}</strong> {p.deliverTo}
        </p>
        {p.receiverName || p.receiverPhone ? (
          <p>
            <strong>{t.receiver}</strong>{' '}
            {[p.receiverName, p.receiverPhone].filter(Boolean).join(', ')}
          </p>
        ) : null}
        {p.shipNote ? (
          <p>
            <strong>{t.carrier}</strong> {p.shipNote}
          </p>
        ) : null}
        {p.receivedBy ? <p>{fill(t.received_by, { name: p.receivedBy })}</p> : null}
        <PhotoStrip photos={p.photos} base={`/api/purchases/${p.id}`} />
        {p.disputeText ? (
          <p>
            <strong>{t.dispute_said}</strong> {p.disputeText}
          </p>
        ) : null}
        {p.sellerAnswer ? (
          <p>
            <strong>{t.answer_said}</strong> {p.sellerAnswer}
          </p>
        ) : null}
        {p.returnNote ? (
          <p>
            <strong>{t.return_carrier}</strong> {p.returnNote}
          </p>
        ) : null}
        {p.decisionNote ? (
          <p>
            <strong>{t.decision}</strong> {p.decisionNote}
          </p>
        ) : null}
        <a href={`/produto/${p.product.slug}`}>{t.see_listing}</a>
      </section>
    </article>
  );
}

type Steps = { p: Purchase; busy: boolean; act: (step: string, body?: unknown) => Promise<void> };

function BuyerSteps({ p, busy, act }: Steps) {
  const t = useDict().purchases;
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]>('different');
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [returnNote, setReturnNote] = useState('');
  const [returnPhotos, setReturnPhotos] = useState<string[]>([]);

  if (p.status === 'awaiting_payment') {
    return (
      <div className="offerbox__actions">
        <button
          type="button"
          className="btn btn--cta"
          disabled={busy}
          onClick={() => void act('pay-simulated')}
        >
          {fill(t.pay_simulated, { total: formatPrice(p.totalCents) })}
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          disabled={busy}
          onClick={() => void act('cancel')}
        >
          {t.cancel}
        </button>
      </div>
    );
  }
  return (
    <>
      {p.deliveryCode && p.receiveToken ? (
        <section className="card purchase__card">
          <h2 className="card__title">{t.handover}</h2>
          <p>{t.code_hint}</p>
          <p className="purchase__code">{p.deliveryCode}</p>
          <p>{t.link_hint}</p>
          <ShareLink token={p.receiveToken} title={p.product.title} />
        </section>
      ) : null}
      {p.status === 'disputed' && p.returnRequestedAt && !p.returnedAt && !p.returnSentAt ? (
        <form
          className="offerbox__form"
          onSubmit={(e) => {
            e.preventDefault();
            void act('return-sent', { note: returnNote, photos: returnPhotos });
          }}
        >
          <h2 className="card__title">{t.return_send_title}</h2>
          <p>{t.return_send_hint}</p>
          <label>
            <span>{t.return_send_note}</span>
            <input
              maxLength={300}
              value={returnNote}
              onChange={(e) => setReturnNote(e.target.value)}
            />
          </label>
          <ProofPhotos
            label={t.return_send_photos}
            photos={returnPhotos}
            onChange={setReturnPhotos}
          />
          <button
            type="submit"
            className="btn btn--cta"
            disabled={busy || returnPhotos.length === 0}
          >
            {t.return_send}
          </button>
        </form>
      ) : null}
      {p.status === 'paid' ? (
        <button
          type="button"
          className="btn btn--ghost"
          disabled={busy}
          onClick={() => void act('cancel')}
        >
          {t.cancel_refund}
        </button>
      ) : null}
      {p.status === 'shipped' || p.status === 'delivered' ? (
        <div className="offerbox__actions">
          {asking ? (
            <>
              <p role="status">{t.confirm_ask}</p>
              <button
                type="button"
                className="btn btn--cta"
                disabled={busy}
                onClick={() => void act('confirm')}
              >
                {t.confirm_yes}
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setAsking(false)}>
                {t.back}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn--cta" onClick={() => setAsking(true)}>
                {t.all_good}
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                aria-expanded={disputing}
                onClick={() => setDisputing(!disputing)}
              >
                {t.problem}
              </button>
            </>
          )}
        </div>
      ) : null}
      {disputing && (p.status === 'shipped' || p.status === 'delivered') ? (
        <form
          className="offerbox__form"
          onSubmit={(e) => {
            e.preventDefault();
            void act('dispute', { reason, text, photos });
          }}
        >
          <label>
            <span>{t.what_happened}</span>
            <select value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
              {REASONS.filter((r) => r !== 'size' || p.sizeReturn).map((r) => (
                <option key={r} value={r}>
                  {t.reason[r]}
                </option>
              ))}
            </select>
          </label>
          {reason === 'size' ? <p role="status">{t.size_rule}</p> : null}
          <label>
            <span>{t.tell_us}</span>
            <textarea
              required
              minLength={10}
              maxLength={2000}
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <ProofPhotos
            label={reason === 'not_received' ? t.photos_optional : t.photos_needed}
            photos={photos}
            onChange={setPhotos}
          />
          <button
            type="submit"
            className="btn btn--primary"
            disabled={busy || (reason !== 'not_received' && photos.length === 0)}
          >
            {t.open_dispute}
          </button>
        </form>
      ) : null}
    </>
  );
}

/** The page for whoever receives it, sent by the buyer on WhatsApp. */
function ShareLink({ token, title }: { token: string; title: string }) {
  const t = useDict().purchases;
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => setLink(`${window.location.origin}/receber/${token}`), [token]);
  if (!link) return null;
  return (
    <div className="offerbox__actions">
      <a
        className="btn btn--primary"
        target="_blank"
        rel="noreferrer"
        href={`https://wa.me/?text=${encodeURIComponent(fill(t.share_text, { title, link }))}`}
      >
        {t.share_whatsapp}
      </a>
      <button
        type="button"
        className="btn btn--ghost"
        onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}
      >
        {copied ? t.copied : t.copy_link}
      </button>
    </div>
  );
}

function SellerSteps({ p, busy, act }: Steps) {
  const t = useDict().purchases;
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [text, setText] = useState('');

  if (p.status === 'paid') {
    return (
      <form
        className="offerbox__form"
        onSubmit={(e) => {
          e.preventDefault();
          void act('ship', { note, photos }).then(() => setPhotos([]));
        }}
      >
        <label>
          <span>{p.otherProvince ? t.carrier_needed : t.carrier_optional}</span>
          <input
            required={p.otherProvince}
            minLength={p.otherProvince ? 5 : undefined}
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <ProofPhotos label={t.photos_ship} photos={photos} onChange={setPhotos} />
        <div className="offerbox__actions">
          <button type="submit" className="btn btn--cta" disabled={busy || photos.length === 0}>
            {t.i_sent_it}
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={() => void act('cancel')}
          >
            {t.cannot_sell}
          </button>
        </div>
      </form>
    );
  }
  if (p.status === 'shipped') {
    return (
      <form
        className="offerbox__form"
        onSubmit={(e) => {
          e.preventDefault();
          void act('deliver', { code, photos });
        }}
      >
        <p>{t.code_ask}</p>
        <label>
          <span>{t.code}</span>
          <input
            required
            inputMode="numeric"
            autoComplete="off"
            pattern="\d{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        <ProofPhotos label={t.photos_deliver} photos={photos} onChange={setPhotos} />
        <button type="submit" className="btn btn--cta" disabled={busy || code.length !== 6}>
          {t.handed_over}
        </button>
      </form>
    );
  }
  if (p.status === 'disputed' && p.returnRequestedAt && !p.returnedAt) {
    return (
      <button
        type="button"
        className="btn btn--cta"
        disabled={busy}
        onClick={() => void act('returned')}
      >
        {t.return_done}
      </button>
    );
  }
  if (p.status === 'disputed' && !p.sellerAnswer) {
    return (
      <form
        className="offerbox__form"
        onSubmit={(e) => {
          e.preventDefault();
          void act('answer', { text, photos });
        }}
      >
        <label>
          <span>{t.your_side}</span>
          <textarea
            required
            minLength={10}
            maxLength={2000}
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <ProofPhotos label={t.photos_optional} photos={photos} onChange={setPhotos} />
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {t.answer_send}
        </button>
      </form>
    );
  }
  return null;
}
