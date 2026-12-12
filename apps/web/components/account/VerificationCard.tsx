'use client';
import { useState } from 'react';
import { IconShield } from '../icons';
import type { Dictionary } from '../../lib/i18n/index';

export interface Verification {
  state: 'none' | 'requested' | 'verified' | 'declined';
  reason: string | null;
}

// The seller's side of the "Vendedor verificado" selo (GROW-02): what it
// means, how the team checks, and the request button. The decision is made by
// the team in the staff console.
export function VerificationCard({
  initial,
  t,
}: {
  initial: Verification;
  t: Dictionary['profile'];
}) {
  const [v, setV] = useState<Verification>(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function ask() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch('/api/profile/shop/verification', { method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      const shop = (await res.json()) as { verification: Verification };
      setV(shop.verification);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card profile__card verifycard" id="verificacao">
      <h2 className="card__title verifycard__title">
        <IconShield width={22} height={22} aria-hidden /> {t.verify_title}
      </h2>
      {v.state === 'verified' ? (
        <p className="profile__ok" role="status">
          {t.verify_done}
        </p>
      ) : (
        <>
          <p className="profile__hint">{t.verify_body}</p>
          {v.state === 'requested' ? (
            <p className="profile__ok" role="status">
              {t.verify_requested}
            </p>
          ) : null}
          {v.state === 'declined' ? (
            <p className="profile__bad">
              {t.verify_declined} {v.reason}
            </p>
          ) : null}
          {v.state === 'none' || v.state === 'declined' ? (
            <div className="profile__actions">
              <button
                type="button"
                className="btn btn--cta"
                disabled={busy}
                onClick={() => void ask()}
              >
                {v.state === 'declined' ? t.verify_again : t.verify_btn}
              </button>
              {failed ? (
                <span className="profile__bad" role="alert">
                  {t.verify_failed}
                </span>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
