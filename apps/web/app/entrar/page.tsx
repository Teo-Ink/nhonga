'use client';
import { IS_DEMO } from '../../lib/demo';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isValidMzMsisdn } from '@nhonga/shared';
import { pt } from '../../lib/i18n/pt';
import { IconGoogle, IconFacebook, IconChevronLeft } from '../../components/icons';
import { useSession } from '../../components/auth/SessionProvider';
import { Logo } from '../../components/Logo';

// Sign in / register with the phone number (SMS code), Google or Facebook.
// The Google/Facebook buttons appear only for providers that are configured
// on the server; each is a plain link to our own /api/auth/social/... route,
// which sends the browser to the provider (AUTH-10).
type Step = 'phone' | 'code';

/** The API's minimum gap between two codes for one number. */
const RESEND_SECONDS = 60;

export default function AuthPage() {
  const t = pt.auth;
  const router = useRouter();
  const { refresh, user, loading } = useSession();

  // After sign-in, continue to `?next=` (internal paths only) or the account.
  const destination = (): string => {
    if (typeof window === 'undefined') return '/conta';
    const next = new URLSearchParams(window.location.search).get('next');
    return next && next.startsWith('/') && !next.startsWith('//') ? next : '/conta';
  };

  // Already signed in? Skip the form and go straight to the destination.
  useEffect(() => {
    if (!loading && user) router.replace(destination());
  }, [loading, user, router]);

  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [devCode, setDevCode] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [providers, setProviders] = useState<string[]>([]);
  // How the code can be sent here, and how the last one was sent (AUTH-12).
  const [channels, setChannels] = useState<string[]>(['sms']);
  const [sentBy, setSentBy] = useState<'whatsapp' | 'sms'>('sms');
  // Seconds until another code may be asked for (the API enforces the same gap).
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (wait <= 0) return;
    const id = window.setTimeout(() => setWait((n) => n - 1), 1000);
    return () => window.clearTimeout(id);
  }, [wait]);
  const [next, setNext] = useState('/conta');

  useEffect(() => {
    setNext(destination());
    const erro = new URLSearchParams(window.location.search).get('erro');
    if (erro === 'suspensa') setError(t.social_suspended);
    else if (erro) setError(t.social_failed);
    fetch('/api/auth/social/providers')
      .then((r) => r.json())
      .then((d: { providers?: string[] }) => setProviders(d.providers ?? []))
      .catch(() => setProviders([]));
    fetch('/api/auth/channels')
      .then((r) => r.json())
      .then((d: { channels?: string[] }) => setChannels(d.channels?.length ? d.channels : ['sms']))
      .catch(() => setChannels(['sms']));
  }, []);
  const hasWhatsApp = channels.includes('whatsapp');
  const socialHref = (provider: string) =>
    `/api/auth/social/${provider}/start?next=${encodeURIComponent(next)}`;

  const phoneValid = isValidMzMsisdn(phone);

  async function requestCode(e: React.SyntheticEvent, channel?: 'whatsapp' | 'sms') {
    e.preventDefault();
    setError('');
    if (!phoneValid) {
      setError(t.phone_invalid);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone, ...(channel ? { channel } : {}) }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        challengeId?: string;
        channel?: 'whatsapp' | 'sms';
        devCode?: string;
        message?: string;
        detail?: string;
      };
      if (!res.ok || !data.challengeId) {
        setError(data.detail ?? data.message ?? t.error_generic);
        return;
      }
      setChallengeId(data.challengeId);
      setDevCode(data.devCode ?? '');
      setSentBy(data.channel ?? 'sms');
      setCode('');
      setWait(RESEND_SECONDS);
      setStep('code');
    } catch {
      setError(t.error_generic);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (code.trim().length !== 6) {
      setError(t.code_required);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId, code: code.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { user?: unknown; message?: string };
      if (!res.ok || !data.user) {
        setError(data.message ?? t.error_generic);
        return;
      }
      await refresh();
      router.push(destination());
    } catch {
      setError(t.error_generic);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth onb">
      {/* Focused sign-in page (UX-14): the site header and footer are hidden
          here (see ux.css); a brand band carries the logo and the title, and
          the card sits over its lower edge. */}
      <div className="onb__band">
        <a className="onb__brand" href="/">
          <Logo variant="auto" label={pt.common.brand} />
        </a>
        <h1 className="onb__title">{t.otp_title}</h1>
        <ol className="onb__steps" aria-label={t.steps_label}>
          <li aria-current={step === 'phone' ? 'step' : undefined}>{t.step_1}</li>
          <li aria-current={step === 'code' ? 'step' : undefined}>{t.step_2}</li>
        </ol>
        {/* DESIGN-03: what an account is for, beside the form. */}
        <ul className="onb__perks">
          <li>Publique anúncios grátis, em minutos</li>
          <li>Guarde favoritos e pesquisas</li>
          <li>Fale com vendedores por mensagem</li>
        </ul>
      </div>
      <div className="auth__card onb__card">
        {step === 'phone' ? (
          <>
            {providers.length > 0 ? (
              <>
                <div className="auth__social">
                  {providers.includes('google') ? (
                    <a className="social-btn social-btn--google" href={socialHref('google')}>
                      <IconGoogle />
                      <span>{t.google}</span>
                    </a>
                  ) : null}
                  {providers.includes('facebook') ? (
                    <a className="social-btn social-btn--facebook" href={socialHref('facebook')}>
                      <IconFacebook />
                      <span>{t.facebook}</span>
                    </a>
                  ) : null}
                </div>
                <div className="auth__divider" role="separator">
                  <span>{t.phone_or}</span>
                </div>
              </>
            ) : null}
            <p className="auth__subtitle onb__lead">
              {hasWhatsApp ? t.otp_subtitle_wa : t.otp_subtitle}
            </p>
            <form onSubmit={requestCode} noValidate>
              <label className="field">
                <span className="field__label">{t.phone_label}</span>
                <input
                  className="field__input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t.phone_ph}
                  inputMode="tel"
                  autoComplete="tel"
                  aria-invalid={error !== '' && !phoneValid}
                  autoFocus
                />
                <span className="field__hint">{t.phone_hint}</span>
              </label>
              {error ? (
                <p className="field__error" role="alert">
                  {error}
                </p>
              ) : null}
              <button type="submit" className="btn btn--cta auth__submit" disabled={busy}>
                {busy ? t.sending : hasWhatsApp ? t.send_code_wa : t.send_code}
              </button>
              {hasWhatsApp ? (
                <button
                  type="button"
                  className="auth__method-toggle"
                  onClick={(e) => requestCode(e, 'sms')}
                  disabled={busy}
                >
                  {t.send_code_sms}
                </button>
              ) : null}
              {providers.length > 0 ? <p className="auth__legal">{t.social_note}</p> : null}
              <p className="auth__legal">
                {t.legal_before} <a href="/termos">{t.legal_terms}</a> {t.legal_and}{' '}
                <a href="/privacidade">{t.legal_privacy}</a>.
              </p>
            </form>
          </>
        ) : (
          <>
            <button
              type="button"
              className="pdp__back"
              onClick={() => {
                setStep('phone');
                setCode('');
                setError('');
              }}
            >
              <IconChevronLeft /> {t.change_phone}
            </button>
            <h2 className="card__title" style={{ marginTop: 'var(--space-2)' }}>
              {t.code_title}
            </h2>
            <p className="auth__subtitle" style={{ marginTop: 0 }}>
              {(sentBy === 'whatsapp' ? t.code_sent_wa : t.code_sent_to).replace('{phone}', phone)}
            </p>
            {devCode ? (
              <p className="auth__notice" role="status">
                {t.dev_code}: <strong>{devCode}</strong>
              </p>
            ) : null}
            <form onSubmit={verify} noValidate>
              <label className="field">
                <span className="field__label">{t.code_label}</span>
                <input
                  className="field__input auth__code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={t.code_ph}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-invalid={error !== ''}
                  autoFocus
                />
              </label>
              {error ? (
                <p className="field__error" role="alert">
                  {error}
                </p>
              ) : null}
              <button type="submit" className="btn btn--cta auth__submit" disabled={busy}>
                {busy ? t.verifying : t.verify}
              </button>
            </form>
            {/* Asking again is possible after a short wait, by the same channel
                or, when the WhatsApp message did not arrive, by SMS. */}
            <button
              type="button"
              className="auth__method-toggle"
              onClick={(e) => requestCode(e, sentBy)}
              disabled={busy || wait > 0}
            >
              {wait > 0 ? t.resend_in.replace('{s}', String(wait)) : t.resend}
            </button>
            {hasWhatsApp && sentBy === 'whatsapp' ? (
              <button
                type="button"
                className="auth__method-toggle"
                onClick={(e) => requestCode(e, 'sms')}
                disabled={busy || wait > 0}
              >
                {t.resend_sms}
              </button>
            ) : null}
          </>
        )}

        {IS_DEMO ? (
          <p className="demo-banner" role="note">
            {t.demo_note}
          </p>
        ) : null}
      </div>
      <p className="onb__help">
        <a href="/ajuda">{t.need_help}</a>
      </p>
    </section>
  );
}
