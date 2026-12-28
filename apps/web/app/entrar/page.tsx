'use client';
import { IS_DEMO } from '../../lib/demo';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { isValidMzMsisdn, operatorLabel, operatorOf } from '@nhonga/shared';
import { pt } from '../../lib/i18n/pt';
import {
  IconGoogle,
  IconFacebook,
  IconChevronLeft,
  IconCheck,
  IconCamera,
  IconHeart,
  IconChat,
  IconShield,
  IconCar,
  IconHome,
  IconPhone,
  IconBriefcase,
  IconTools,
} from '../../components/icons';
import { TRANSFER_CONSENT_COOKIE, useSession } from '../../components/auth/SessionProvider';
import { Logo } from '../../components/Logo';
import { listenForSmsCode } from '../../lib/web-otp';

// Sign in / register with the phone number (SMS code), Google or Facebook.
// The Google/Facebook buttons appear only for providers that are configured
// on the server; each is a plain link to our own /api/auth/social/... route,
// which sends the browser to the provider (AUTH-10).
type Step = 'phone' | 'code';

/** The API's minimum gap between two codes for one number. */
const RESEND_SECONDS = 60;
const CODE_LENGTH = 6;

/**
 * Keeps what a person types or pastes as the 9-digit national number and
 * shows it spaced like a Mozambican number: "84 123 4567". A pasted
 * +258 / 00258 / 258 prefix is dropped, since the field already shows +258.
 */
function formatPhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00258')) d = d.slice(5);
  else if (d.startsWith('258') && d.length > 9) d = d.slice(3);
  d = d.slice(0, 9);
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5)].filter(Boolean).join(' ');
}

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
  // APP-LINKS: the store addresses, once the apps are published.
  const [apps, setApps] = useState<{
    android: string | null;
    ios: string | null;
    preview: boolean;
  }>({ android: null, ios: null, preview: false });
  useEffect(() => {
    void fetch('/api/app-links')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { android?: string | null; ios?: string | null; preview?: boolean } | null) => {
        if (d) {
          setApps({
            android: d.android ?? null,
            ios: d.ios ?? null,
            preview: d.preview === true,
          });
        }
      })
      .catch(() => undefined);
  }, []);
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
  const [smsCode, setSmsCode] = useState('');
  const stopSms = useRef<() => void>(() => {});
  useEffect(() => () => stopSms.current(), []);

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
  // AUTH-13: no SMS contract → no "send by SMS" button.
  const canSms = channels.includes('sms');
  const socialHref = (provider: string) =>
    `/api/auth/social/${provider}/start?next=${encodeURIComponent(next)}`;

  // LEGAL-01: the account cannot be opened without agreeing that the data is
  // handled outside Mozambique. One box, not pre-ticked, for every way in.
  const [transferOk, setTransferOk] = useState(false);
  const needConsent = (e: { preventDefault: () => void }): boolean => {
    if (transferOk) return false;
    e.preventDefault();
    setError(t.transfer_required);
    return true;
  };
  const goSocial = (e: React.MouseEvent) => {
    if (needConsent(e)) return;
    document.cookie = `${TRANSFER_CONSENT_COOKIE}=1; path=/; max-age=900; samesite=lax`;
  };

  const phoneValid = isValidMzMsisdn(phone);
  const operator = phoneValid ? operatorOf(phone) : null;
  const phoneDigits = phone.replace(/\D/g, '');

  async function requestCode(e: React.SyntheticEvent, channel?: 'whatsapp' | 'sms') {
    e.preventDefault();
    setError('');
    if (needConsent(e)) return;
    if (!phoneValid) {
      setError(t.phone_invalid);
      return;
    }
    setBusy(true);
    setSmsCode('');
    stopSms.current();
    stopSms.current = listenForSmsCode(setSmsCode);
    try {
      const res = await fetch('/api/auth/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phone: phoneDigits, web: true, ...(channel ? { channel } : {}) }),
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

  async function verify(e?: React.FormEvent, typed?: string) {
    e?.preventDefault();
    if (busy) return;
    setError('');
    const value = (typed ?? code).trim();
    if (value.length !== CODE_LENGTH) {
      setError(t.code_required);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeId, code: value, transferConsent: true }),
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

  // AUTH-15: the code read from the SMS signs in by itself.
  const signIn = useRef(verify);
  useEffect(() => {
    signIn.current = verify;
  });
  useEffect(() => {
    if (step !== 'code' || smsCode === '') return;
    setCode(smsCode);
    void signIn.current(undefined, smsCode);
  }, [step, smsCode]);

  return (
    <section className="auth onb">
      {/* Focused sign-in page (UX-14, DESIGN-07): the site header and footer
          are hidden here (see ux.css). A deep-green panel carries the logo,
          the title and what the market sells, as price tags; the form sits
          beside it on a plain surface (under it on phones). */}
      <div className="onb__band">
        <a className="onb__brand" href="/">
          <Logo variant="invertido" label={pt.common.brand} />
        </a>
        <h1 className="onb__title">{t.otp_title}</h1>
        <ol className="onb__steps" aria-label={t.steps_label}>
          <li aria-current={step === 'phone' ? 'step' : undefined}>{t.step_1}</li>
          <li aria-current={step === 'code' ? 'step' : undefined}>{t.step_2}</li>
        </ol>
        {/* DESIGN-03: what an account is for, beside the form. */}
        <ul className="onb__perks">
          <li>
            <span className="onb__perkicon" aria-hidden="true">
              <IconCamera />
            </span>
            {t.perk_sell}
          </li>
          <li>
            <span className="onb__perkicon" aria-hidden="true">
              <IconHeart />
            </span>
            {t.perk_save}
          </li>
          <li>
            <span className="onb__perkicon" aria-hidden="true">
              <IconChat />
            </span>
            {t.perk_chat}
          </li>
        </ul>
        <p className="onb__trust">
          <IconShield /> {t.trust}
        </p>
        {/* What people buy and sell here, as market price tags. Decorative:
            the same categories are one tap away on the home page. */}
        <ul className="onb__tags" aria-hidden="true">
          {(
            [
              [IconCar, t.tags[0]],
              [IconHome, t.tags[1]],
              [IconPhone, t.tags[2]],
              [IconBriefcase, t.tags[3]],
              [IconTools, t.tags[4]],
            ] as const
          ).map(([Icon, label]) => (
            <li key={label} className="onb__tag">
              <Icon />
              {label}
            </li>
          ))}
        </ul>
        {/* APP-LINKS: the mobile apps. A link once the app is in that store;
            until then it says so plainly. */}
        <div className="onb__apps">
          <p className="onb__appstitle">
            <IconPhone /> {t.apps_title}
          </p>
          <ul className="onb__appslist">
            {/* Official badges (public/brand/stores): shown only when the app
                is in that store, App Store first, never altered. */}
            {(
              [
                ['iPhone', apps.ios, '/brand/stores/app-store-pt.svg', t.apps_alt_ios, 120],
                [
                  'Android',
                  apps.android,
                  '/brand/stores/google-play-pt.svg',
                  t.apps_alt_android,
                  135,
                ],
              ] as const
            ).map(([name, href, badge, alt, width]) => (
              <li key={name}>
                {href ? (
                  <a className="onb__badge" href={href} rel="noopener">
                    <img src={badge} alt={alt} width={width} height={40} />
                  </a>
                ) : apps.preview ? (
                  // Staging preview: the badge as a picture, no link, and
                  // "em breve" said in words under it.
                  <span className="onb__badge onb__badge--soon">
                    <img src={badge} alt={alt} width={width} height={40} />
                    <small>{t.apps_soon_short}</small>
                  </span>
                ) : (
                  <span className="onb__app onb__app--soon">
                    {t.apps_soon.replace('{store}', name)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="auth__card onb__card">
        {step === 'phone' ? (
          <>
            <p className="auth__subtitle onb__lead">
              {hasWhatsApp ? t.otp_subtitle_wa : t.otp_subtitle}
            </p>
            <form onSubmit={requestCode} noValidate>
              <label className="field">
                <span className="field__label">{t.phone_label}</span>
                <span className={`phonefield${phoneValid ? ' is-valid' : ''}`}>
                  <span className="phonefield__cc" aria-hidden="true">
                    +258
                  </span>
                  <input
                    className="field__input phonefield__input"
                    value={phone}
                    onChange={(e) => setPhone(formatPhone(e.target.value))}
                    placeholder={t.phone_ph}
                    inputMode="tel"
                    autoComplete="tel-national"
                    aria-invalid={error !== '' && !phoneValid}
                    aria-describedby="phone-hint"
                    autoFocus
                  />
                  {phoneValid ? (
                    <span className="phonefield__ok" aria-hidden="true">
                      <IconCheck />
                    </span>
                  ) : null}
                </span>
                <span className="field__hint" id="phone-hint" aria-live="polite">
                  {operator ? t.phone_ok.replace('{op}', operatorLabel(operator)) : t.phone_hint}
                </span>
              </label>
              <label className="auth__consent">
                <input
                  type="checkbox"
                  checked={transferOk}
                  onChange={(e) => {
                    setTransferOk(e.target.checked);
                    if (e.target.checked) setError('');
                  }}
                />
                <span>
                  {t.transfer_consent} <a href="/privacidade#transferencias">{t.transfer_more}</a>
                </span>
              </label>
              {error ? (
                <p className="field__error" role="alert">
                  {error}
                </p>
              ) : null}
              <button type="submit" className="btn btn--cta auth__submit" disabled={busy}>
                {busy ? t.sending : hasWhatsApp ? t.send_code_wa : t.send_code}
              </button>
              {hasWhatsApp && canSms ? (
                <button
                  type="button"
                  className="auth__method-toggle"
                  onClick={(e) => requestCode(e, 'sms')}
                  disabled={busy}
                >
                  {t.send_code_sms}
                </button>
              ) : null}
            </form>
            {providers.length > 0 ? (
              <>
                <div className="auth__divider" role="separator">
                  <span>{t.social_or}</span>
                </div>
                <div className="auth__social auth__social--row">
                  {providers.includes('google') ? (
                    <a
                      className="social-btn social-btn--google"
                      href={socialHref('google')}
                      onClick={goSocial}
                    >
                      <IconGoogle />
                      <span>{t.google_short}</span>
                    </a>
                  ) : null}
                  {providers.includes('facebook') ? (
                    <a
                      className="social-btn social-btn--facebook"
                      href={socialHref('facebook')}
                      onClick={goSocial}
                    >
                      <IconFacebook />
                      <span>{t.facebook_short}</span>
                    </a>
                  ) : null}
                </div>
                <p className="auth__legal">{t.social_note}</p>
              </>
            ) : null}
            <p className="auth__legal">
              {t.legal_before} <a href="/termos">{t.legal_terms}</a> {t.legal_and}{' '}
              <a href="/privacidade">{t.legal_privacy}</a>.
            </p>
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
              {(sentBy === 'whatsapp' ? t.code_sent_wa : t.code_sent_to).replace(
                '{phone}',
                `+258 ${phone}`,
              )}
            </p>
            {devCode ? (
              <p className="auth__notice" role="status">
                {t.dev_code}: <strong>{devCode}</strong>
              </p>
            ) : null}
            <form onSubmit={verify} noValidate>
              <label className="field">
                <span className="field__label">{t.code_label}</span>
                {/* One real input (so paste and the phone's code suggestion
                    work), drawn as six boxes. The sixth digit signs in. */}
                <span className="codefield">
                  <input
                    className="codefield__input"
                    value={code}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH);
                      setCode(v);
                      if (v.length === CODE_LENGTH) void verify(undefined, v);
                    }}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={CODE_LENGTH}
                    aria-invalid={error !== ''}
                    autoFocus
                  />
                  <span className="codefield__boxes" aria-hidden="true">
                    {Array.from({ length: CODE_LENGTH }, (_, i) => (
                      <span
                        key={i}
                        className={`codefield__box${
                          i === Math.min(code.length, CODE_LENGTH - 1) ? ' is-next' : ''
                        }${code[i] ? ' is-filled' : ''}`}
                      >
                        {code[i] ?? ''}
                      </span>
                    ))}
                  </span>
                </span>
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
            {hasWhatsApp && canSms && sentBy === 'whatsapp' ? (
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
