'use client';
import { useCallback, useEffect, useState } from 'react';
import { parseMeticais } from '../../lib/deals';
import type { PhotoRef } from '../../lib/purchases';

interface Dispute {
  reference: string;
  product: { title: string; slug: string };
  buyerName: string;
  buyerPhone: string | null;
  receiverName: string | null;
  receiverPhone: string | null;
  receivedBy: string | null;
  shopName: string;
  shopSlug: string;
  imei: string | null;
  listing: {
    description: string;
    attributes: Record<string, string>;
    photos: string[];
  } | null;
  priceCents: number;
  shippingCents: number;
  totalCents: number;
  shipNote: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  disputedAt: string | null;
  disputeReason: string | null;
  disputeText: string | null;
  sellerAnswer: string | null;
  returnRequestedAt: string | null;
  returnDueAt?: string | null;
  returnSentAt?: string | null;
  returnNote?: string | null;
  returnedAt: string | null;
  photos: PhotoRef[];
}

const REASON: Record<string, string> = {
  not_received: 'Não recebeu',
  different: 'Diferente do anúncio',
  broken: 'Avariado ou partido',
  fake: 'Falso',
  missing: 'Falta alguma coisa',
  size: 'O tamanho não serve',
  team: 'Enviado pelo sistema para a equipa ver',
};
/** The buyer has the product, so it can go back. */
const GOES_BACK = new Set(['different', 'broken', 'fake', 'missing', 'size']);
const STEP = {
  sent: 'No envio',
  received: 'Na entrega',
  dispute: 'Do comprador',
  answer: 'Do vendedor',
  return: 'Envio da devolução',
};
const mt = (cents: number): string => `${(cents / 100).toLocaleString('pt-MZ')} MT`;
const when = (iso: string | null): string =>
  iso
    ? new Date(iso).toLocaleString('pt-MZ', { dateStyle: 'short', timeStyle: 'short' })
    : 'ainda não';

/** Compra Protegida disputes: the proof from both sides, and who gets the money (BUY-01). */
export function Disputes() {
  const [items, setItems] = useState<Dispute[] | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch('/api/staff/disputes', { cache: 'no-store' }).catch(() => null);
    if (r?.ok) setItems((await r.json()) as Dispute[]);
    else setNote({ ok: false, text: 'Não foi possível carregar as disputas.' });
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <p className="profile__hint">
          Compra Protegida: o dinheiro está parado. Veja as provas dos dois lados antes de decidir.
          A decisão fecha a compra e não pode ser desfeita.
        </p>
        {note ? (
          <p
            className={note.ok ? 'profile__ok' : 'profile__bad'}
            role={note.ok ? 'status' : 'alert'}
          >
            {note.text}
          </p>
        ) : null}
      </div>
      {items === null && !note ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Não há disputas por decidir.</p> : null}
      {items?.map((d) => (
        <One
          key={d.reference}
          d={d}
          onDone={(text) => {
            setNote({ ok: true, text });
            void load();
          }}
        />
      ))}
    </div>
  );
}

function One({ d, onDone }: { d: Dispute; onDone: (text: string) => void }) {
  const [back, setBack] = useState('');
  const [why, setWhy] = useState('');
  const [asking, setAsking] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function ask(cents: number | null) {
    setError('');
    if (why.trim().length < 10) return setError('Explique a decisão: as duas partes vão lê-la.');
    if (cents === null || cents > d.totalCents) {
      return setError(`Indique um valor até ${mt(d.totalCents)}.`);
    }
    setAsking(cents);
  }

  async function askBack() {
    setBusy(true);
    setError('');
    const r = await fetch(`/api/staff/disputes/${d.reference}/return`, { method: 'POST' }).catch(
      () => null,
    );
    setBusy(false);
    if (r?.ok) return onDone(`Devolução pedida em ${d.reference}. Os dois lados foram avisados.`);
    const p = (await r?.json().catch(() => null)) as { detail?: string; message?: string } | null;
    setError(p?.detail ?? p?.message ?? 'Não foi possível concluir. Tente de novo.');
  }

  async function decide() {
    setBusy(true);
    const r = await fetch(`/api/staff/disputes/${d.reference}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refundCents: asking, note: why }),
    }).catch(() => null);
    setBusy(false);
    if (r?.ok) return onDone(`Disputa ${d.reference} decidida.`);
    const p = (await r?.json().catch(() => null)) as { detail?: string; message?: string } | null;
    setAsking(null);
    setError(p?.detail ?? p?.message ?? 'Não foi possível concluir. Tente de novo.');
  }

  return (
    <article className="card profile__card staff__item">
      <header className="staff__itemhead">
        <strong>{d.reference}</strong>
        <span>{REASON[d.disputeReason ?? ''] ?? d.disputeReason}</span>
        <time dateTime={d.disputedAt ?? ''}>{when(d.disputedAt)}</time>
      </header>
      <p>
        <a href={`/produto/${d.product.slug}`}>{d.product.title}</a>, {mt(d.priceCents)}, envio{' '}
        {mt(d.shippingCents)}
      </p>
      <p className="staff__who">
        Comprador: {d.buyerName}, {d.buyerPhone ?? 'sem número'}. Loja:{' '}
        <a href={`/loja/${d.shopSlug}`}>{d.shopName}</a>
        {d.receiverName ? `. Recebe: ${d.receiverName}, ${d.receiverPhone}` : ''}
      </p>
      <p>
        Enviado: {when(d.shippedAt)}
        {d.shipNote ? ` (${d.shipNote})` : ''}. Entrega confirmada: {when(d.deliveredAt)}
        {d.receivedBy ? `, por ${d.receivedBy}` : ''}.
      </p>
      <p className="staff__body">
        <strong>Problema:</strong> {d.disputeText}
        {d.imei ? (
          <>
            <br />
            <strong>IMEI do anúncio:</strong> {d.imei}
          </>
        ) : null}
      </p>
      {d.listing ? (
        <details>
          <summary>O anúncio no dia da compra</summary>
          <p className="staff__body">{d.listing.description || 'Sem descrição.'}</p>
          <p>
            {Object.entries(d.listing.attributes)
              .map(([k, v]) => `${k}: ${v}`)
              .join(', ')}
          </p>
          <ul className="proof__list">
            {d.listing.photos.map((src) => (
              <li key={src}>
                <a href={src} target="_blank" rel="noreferrer">
                  <img src={src} alt="Fotografia do anúncio" loading="lazy" />
                </a>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="staff__body">
        <strong>Vendedor:</strong> {d.sellerAnswer ?? 'ainda não respondeu'}
      </p>
      {d.photos.length > 0 ? (
        <ul className="proof__list">
          {d.photos.map((p) => (
            <li key={p.id}>
              <a href={`/api/purchases/admin/photos/${p.id}`} target="_blank" rel="noreferrer">
                <img
                  src={`/api/purchases/admin/photos/${p.id}`}
                  alt={STEP[p.step]}
                  loading="lazy"
                />
              </a>
              <span>
                {STEP[p.step]}, {when(p.at)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Sem fotografias.</p>
      )}
      {d.returnRequestedAt ? (
        <p>
          <strong>Devolução:</strong> pedida em {when(d.returnRequestedAt)}.{' '}
          {d.returnedAt
            ? `O vendedor tem o produto desde ${when(d.returnedAt)}.`
            : d.returnSentAt
              ? `O comprador registou o envio em ${when(d.returnSentAt)}${d.returnNote ? ` (${d.returnNote})` : ''}; o vendedor ainda não confirmou.`
              : 'O comprador ainda não registou o envio.'}
          {!d.returnedAt && d.returnDueAt ? ` Prazo deste passo: ${when(d.returnDueAt)}.` : ''}
        </p>
      ) : GOES_BACK.has(d.disputeReason ?? '') ? (
        <div>
          <p className="profile__hint">
            {d.disputeReason === 'size'
              ? `Tamanho que não serve: o comprador devolve sem uso e paga o portador. Depois de o vendedor confirmar, devolva só o preço do produto (${mt(d.priceCents)}).`
              : 'Se a falha é do vendedor e o produto deve voltar, peça a devolução antes de decidir. O vendedor paga o portador; o dinheiro continua parado.'}
          </p>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={() => void askBack()}
          >
            Pedir a devolução do produto
          </button>
        </div>
      ) : null}
      <label className="field">
        <span className="field__label">Decisão e motivo (as duas partes lêem)</span>
        <textarea
          className="field__input"
          rows={3}
          maxLength={2000}
          value={why}
          onChange={(e) => setWhy(e.target.value)}
        />
      </label>
      {asking === null ? (
        <>
          <div className="profile__actions">
            <button type="button" className="btn btn--cta" onClick={() => ask(d.totalCents)}>
              Devolver tudo ao comprador
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => ask(0)}>
              Pagar ao vendedor
            </button>
          </div>
          <label className="field">
            <span className="field__label">Ou devolver só uma parte (MT)</span>
            <input
              className="field__input"
              inputMode="numeric"
              maxLength={9}
              value={back}
              onChange={(e) => setBack(e.target.value)}
            />
          </label>
          <button type="button" className="btn btn--ghost" onClick={() => ask(parseMeticais(back))}>
            Devolver esta parte
          </button>
        </>
      ) : (
        <div className="profile__actions">
          <p role="status">
            Devolver {mt(asking)} ao comprador e dar o resto ao vendedor, menos a comissão?
          </p>
          <button
            type="button"
            className="btn btn--cta"
            disabled={busy}
            onClick={() => void decide()}
          >
            Sim, decidir
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={() => setAsking(null)}
          >
            Voltar
          </button>
        </div>
      )}
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
    </article>
  );
}
