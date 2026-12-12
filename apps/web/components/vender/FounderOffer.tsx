'use client';
import { useEffect, useState } from 'react';
import { IconStar } from '../icons';

interface Status {
  slots: number;
  taken: number;
  days: number;
  endsAt: string;
  open: boolean;
  mine: number | null;
  refusal: 'closed' | 'full' | 'already' | 'no_listing' | null;
}

const ENDS = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-MZ', { day: 'numeric', month: 'long', year: 'numeric' });

// "Loja fundadora" (GROW-09): the launch offer for the first shops. Shown on
// the plans page and the seller dashboard; hides itself once it is over for
// everyone and the shop is not a founder.
export function FounderOffer({ compact = false }: { compact?: boolean }) {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/founders', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<Status>) : null))
      .then(setS)
      .catch(() => setS(null));
  }, []);

  async function claim() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/founders/claim', { method: 'POST' });
      if (res.status === 401) {
        window.location.href = `/entrar?next=${encodeURIComponent(window.location.pathname)}`;
        return;
      }
      const data = (await res.json().catch(() => null)) as
        (Status & { message?: string; detail?: string }) | null;
      if (!res.ok) setError(data?.detail ?? data?.message ?? 'Não foi possível. Tente de novo.');
      else setS(data);
    } catch {
      setError('Sem ligação. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  if (!s) return null;
  if (s.mine === null && !s.open) return null;
  const left = Math.max(0, s.slots - s.taken);
  const months = Math.round(s.days / 30);

  return (
    <aside className={`founder ${compact ? 'founder--compact' : ''}`} aria-labelledby="founder-t">
      <span className="founder__mark" aria-hidden="true">
        <IconStar width={22} height={22} />
      </span>
      <div className="founder__body">
        {s.mine !== null ? (
          <>
            <h2 className="founder__title" id="founder-t">
              Loja fundadora nº {s.mine}
            </h2>
            <p className="founder__text">
              Obrigado por estar connosco desde o início. A sua loja tem Pro Loja e o selo de
              fundadora para sempre.
            </p>
          </>
        ) : (
          <>
            <h2 className="founder__title" id="founder-t">
              Seja uma Loja fundadora: {months} meses de Pro Loja grátis
            </h2>
            <p className="founder__text">
              Para as primeiras {s.slots} lojas, até {ENDS(s.endsAt)}: anúncios sem limite (até 15
              em Viaturas e Imóveis), 10 destaques e um selo numerado na sua loja, para sempre.{' '}
              <strong>{left === 1 ? 'Resta 1 lugar.' : `Restam ${left} lugares.`}</strong>
            </p>
            {s.refusal === 'no_listing' ? (
              <p className="founder__text">
                Publique o seu primeiro anúncio e volte aqui.{' '}
                <a href="/vender/novo">Publicar anúncio</a>
              </p>
            ) : (
              <button
                type="button"
                className="btn btn--cta founder__btn"
                disabled={busy}
                onClick={() => void claim()}
              >
                Quero ser Loja fundadora
              </button>
            )}
            {error ? (
              <p className="profile__bad" role="alert">
                {error}
              </p>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}
