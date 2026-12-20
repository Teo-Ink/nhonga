'use client';
import { usePathname } from 'next/navigation';
import { useDict } from '../i18n/DictProvider';
import { PhoneConfirm } from './PhoneConfirm';
import { useSession } from './SessionProvider';

/** Pages a person may read before confirming a number (the rules they agree to). */
const OPEN_PATHS = ['/privacidade', '/termos', '/ajuda', '/entrar'];

/**
 * Every Nhonga account has a phone number confirmed by SMS (sign-in standard,
 * 20 Dec 2026). A person signed in with Google or Facebook whose account has
 * none yet, or an older account never confirmed, is asked for it here, over
 * every page, before using the account. The API refuses everything else with
 * `phone_required` until then. Nothing is deleted; signing out is always open.
 */
export function PhoneGate() {
  const t = useDict().phoneGate;
  const { user, loading, signOut } = useSession();
  const path = usePathname() ?? '/';
  if (loading || !user || user.phoneVerified) return null;
  if (OPEN_PATHS.some((p) => path === p || path.startsWith(`${p}/`))) return null;
  return (
    <div className="phonegate" role="dialog" aria-modal="true" aria-labelledby="phonegate-title">
      <div className="phonegate__panel">
        <PhoneConfirm title={t.title} body={t.body} headingId="phonegate-title" />
        <button
          type="button"
          className="btn btn--ghost phonegate__out"
          onClick={() => void signOut()}
        >
          {t.sign_out}
        </button>
      </div>
    </div>
  );
}
