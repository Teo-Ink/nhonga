'use client';
import { useEffect, useState } from 'react';

/**
 * BUY-05: the Compra Protegida is switched on listing by listing, so a shop
 * with many listings had none with the buy button. Here it is turned on for
 * every listing that can have it, and the seller is told why the others cannot.
 */
export function ProtectAll() {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [same, setSame] = useState('0');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    enabled: number;
    already: number;
    skipped: { title: string; why: string }[];
  } | null>(null);

  useEffect(() => {
    void fetch('/api/purchases/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { info?: unknown } | null) => setAvailable(Boolean(d?.info)))
      .catch(() => setAvailable(false));
  }, []);

  if (!available) return null;

  const mt = (v: string): number => Math.round(Number(v.replace(',', '.')) * 100);

  async function save() {
    const shipSameCents = mt(same);
    const shipOtherCents = other.trim() === '' ? null : mt(other);
    if (
      !Number.isFinite(shipSameCents) ||
      shipSameCents < 0 ||
      (shipOtherCents !== null && (!Number.isFinite(shipOtherCents) || shipOtherCents < 0))
    ) {
      setError('Escreva o valor do envio em meticais, por exemplo 150.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/purchases/switch-all', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ shipSameCents, shipOtherCents }),
      });
      const data = (await res.json().catch(() => null)) as
        (NonNullable<typeof done> & { detail?: string; message?: string }) | null;
      if (!res.ok || typeof data?.enabled !== 'number') {
        setError(data?.detail ?? data?.message ?? 'Não foi possível ligar. Tente de novo.');
        return;
      }
      setDone({ enabled: data.enabled, already: data.already, skipped: data.skipped ?? [] });
    } catch {
      setError('Sem ligação. Verifique a rede e tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card protectall">
      <h2 className="card__title">Compra Protegida em todos os anúncios</h2>
      <p className="profile__hint">
        Com ela, o anúncio ganha o botão «Comprar com proteção»: o comprador paga pelo Nhonga e o
        dinheiro é seu depois da entrega. Hoje liga-se anúncio a anúncio; aqui liga em todos os que
        a podem ter.
      </p>
      {!open && !done ? (
        <button type="button" className="btn btn--ghost" onClick={() => setOpen(true)}>
          Ligar em todos
        </button>
      ) : null}
      {open && !done ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="profile__two">
            <label className="field">
              <span className="field__label">Envio na sua província (MT)</span>
              <input
                className="field__input"
                inputMode="decimal"
                value={same}
                onChange={(e) => setSame(e.target.value)}
              />
            </label>
            <label className="field">
              <span className="field__label">Envio para outras províncias (MT)</span>
              <input
                className="field__input"
                inputMode="decimal"
                placeholder="Vazio: não envio"
                value={other}
                onChange={(e) => setOther(e.target.value)}
              />
            </label>
          </div>
          {error ? (
            <p className="profile__bad" role="alert">
              {error}
            </p>
          ) : null}
          <div className="profile__actions">
            <button type="submit" className="btn btn--cta" disabled={busy}>
              {busy ? 'A ligar…' : 'Ligar nos anúncios elegíveis'}
            </button>
          </div>
        </form>
      ) : null}
      {done ? (
        <div role="status">
          <p>
            {done.enabled === 1 ? 'Ligada em 1 anúncio.' : `Ligada em ${done.enabled} anúncios.`}
            {done.already > 0 ? ` Já estava ligada em ${done.already}.` : ''}
          </p>
          {done.skipped.length > 0 ? (
            <>
              <p className="profile__hint">Estes ficaram de fora:</p>
              <ul>
                {done.skipped.map((k, i) => (
                  <li key={i}>
                    {k.title}: {k.why}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
