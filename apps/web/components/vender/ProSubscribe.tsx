'use client';
import { useState } from 'react';
import { useActionKey } from '../../lib/action-key';
import { formatPrice } from '../../lib/format';

export interface ProSubscribeText {
  subscribe: string;
  subscribing: string;
  period_label: string;
  period_1: string;
  period_3: string;
  period_12: string;
  sub_ok: string;
  sub_login: string;
  sub_topup: string;
  sub_error: string;
  /** The box that asks for the service to start now (LEGAL-01). */
  start_now: string;
  start_now_required: string;
}

/**
 * The "Assinar" control of one Nhonga Pro plan (PRO-01): pick 30 days, 3 or
 * 12 months and pay from the wallet balance. Not enough balance sends the
 * seller to top up; the price shown is always the final one.
 */
export function ProSubscribe({
  planCode,
  planName,
  prices,
  featured,
  t,
  endpoint = '/api/wallet/pro',
  untilField = 'proUntil',
}: {
  /** Where to buy (AI-08 adds Visibilidade IA, paid the same way). */
  endpoint?: string;
  /** The wallet field that holds the new end date. */
  untilField?: 'proUntil' | 'aiUnlimitedUntil';
  planCode: string;
  planName: string;
  /** Final price in cents for 1, 3 and 12 months. */
  prices: { 1: number; 3: number; 12: number };
  featured: boolean;
  t: ProSubscribeText;
}) {
  const key = useActionKey();
  const [months, setMonths] = useState<1 | 3 | 12>(1);
  // Buying starts the plan at once, which ends the 7-day cooling-off period
  // (Lei 3/2017, artigo 46): the buyer has to ask for that by ticking the box.
  const [startNow, setStartNow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean; topup?: boolean } | null>(null);

  async function subscribe() {
    if (!startNow) {
      setMsg({ text: t.start_now_required, ok: false });
      return;
    }
    setBusy(true);
    setMsg(null);
    const body = JSON.stringify({ planCode, months, immediateStart: true });
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...key.headers(body) },
        body,
      });
      if (res.status === 401) {
        window.location.href = `/entrar?next=${encodeURIComponent('/vender/planos')}`;
        return;
      }
      const d = (await res.json().catch(() => ({}))) as {
        proUntil?: string | null;
        aiUnlimitedUntil?: string | null;
        detail?: string;
        message?: string;
      };
      const until = d[untilField];
      if (res.ok && until) {
        const date = new Date(until).toLocaleDateString('pt-PT', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });
        setMsg({ text: t.sub_ok.replace('{date}', date), ok: true });
      } else {
        const text = d.detail ?? d.message ?? t.sub_error;
        setMsg({ text, ok: false, topup: /saldo/i.test(text) });
      }
    } catch {
      setMsg({ text: t.sub_error, ok: false });
    } finally {
      setBusy(false);
    }
  }

  const label = { 1: t.period_1, 3: t.period_3, 12: t.period_12 } as const;
  return (
    <div className="prosub">
      <label className="prosub__period">
        <span className="sr-only">
          {t.period_label}: {planName}
        </span>
        <select
          className="field__input"
          value={months}
          onChange={(e) => setMonths(Number(e.target.value) as 1 | 3 | 12)}
        >
          {([1, 3, 12] as const).map((m) => (
            <option key={m} value={m}>
              {label[m]} · {formatPrice(prices[m])}
            </option>
          ))}
        </select>
      </label>
      <label className="consentbox">
        <input type="checkbox" checked={startNow} onChange={(e) => setStartNow(e.target.checked)} />
        <span>{t.start_now}</span>
      </label>
      <button
        type="button"
        className={`btn ${featured ? 'btn--cta' : 'btn--ghost'} plancard__cta`}
        disabled={busy}
        onClick={() => void subscribe()}
      >
        {busy ? t.subscribing : `${t.subscribe} ${planName}`}
      </button>
      {msg ? (
        <p className={msg.ok ? 'prosub__msg prosub__msg--ok' : 'prosub__msg'} role="status">
          {msg.text} {msg.topup ? <a href="/vender?carregar=1">{t.sub_topup}</a> : null}
        </p>
      ) : null}
    </div>
  );
}
