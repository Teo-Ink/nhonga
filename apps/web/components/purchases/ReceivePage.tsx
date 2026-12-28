'use client';
import { useEffect, useState } from 'react';
import { useDict } from '../i18n/DictProvider';
import { fill } from '../../lib/deals';
import type { Receiving } from '../../lib/purchases';
import { PhotoStrip, ProofPhotos } from './ProofPhotos';
import { sendPurchase } from './ProtectedBuy';

/** For whoever receives the parcel: no account, no price, one photo and one tap. */
export function ReceivePage({ token }: { token: string }) {
  const t = useDict().purchases;
  const [r, setR] = useState<Receiving | null>(null);
  const [state, setState] = useState<'loading' | 'absent' | 'error' | 'done'>('loading');
  const [name, setName] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`/api/purchases/receive/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) return setState(res.status === 404 ? 'absent' : 'error');
        const data = (await res.json()) as Receiving;
        setR(data);
        setName(data.receiverName ?? '');
        setState('done');
      })
      .catch(() => setState('error'));
  }, [token]);

  if (state === 'loading') return <p role="status">{t.loading}</p>;
  if (state !== 'done' || !r) {
    return <p role="alert">{state === 'absent' ? t.link_dead : t.error}</p>;
  }
  return (
    <article className="purchase">
      <h1 className="dash__title">{r.title}</h1>
      <p className="account__muted">{fill(t.sent_by, { name: r.shopName })}</p>
      {r.shipNote ? (
        <p>
          <strong>{t.carrier}</strong> {r.shipNote}
        </p>
      ) : null}
      <PhotoStrip photos={r.photos} base={`/api/purchases/receive/${token}`} />
      {r.status === 'waiting' ? <p role="status">{t.receive_waiting}</p> : null}
      {r.status === 'received' ? <p role="status">{t.receive_done}</p> : null}
      {r.status === 'ready' ? (
        <form
          className="offerbox__form"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            setError('');
            void sendPurchase<Receiving>(`/receive/${token}`, { name, photos }, t.error).then(
              (x) => {
                setBusy(false);
                if (x.ok) setR(x.data);
                else setError(x.message);
              },
            );
          }}
        >
          <p>{t.receive_intro}</p>
          <label>
            <span>{t.your_name}</span>
            <input
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <ProofPhotos label={t.photos_receive} photos={photos} onChange={setPhotos} />
          <button type="submit" className="btn btn--cta" disabled={busy || photos.length === 0}>
            {busy ? t.wait : t.i_have_it}
          </button>
          {error ? (
            <p className="offerbox__error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </article>
  );
}
