'use client';
import { MESSAGE_RISK_TEXT, messageRisk } from '@nhonga/shared';
import { use, useEffect, useRef, useState } from 'react';
import { pt } from '../../../lib/i18n/pt';
import { IconChevronLeft } from '../../../components/icons';
import { FormattedMessage } from '../../../components/FormattedMessage';

interface Msg {
  id: string;
  mine: boolean;
  body: string;
  createdAt: string;
  removed?: boolean;
}
/** Remembers, on this device, that the WhatsApp offer was answered. */
const WA_OFFER_KEY = 'nhonga.wa-offer';
const REPORT_REASONS = ['scam', 'offensive', 'spam', 'other'] as const;
type ReportReason = (typeof REPORT_REASONS)[number];
interface Thread {
  counterpart: string;
  productTitle: string | null;
  messages: Msg[];
}

// A conversation thread: the messages plus a reply box. Polls while open so a
// reply from the other side shows up without a manual refresh.
export default function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = pt.messages;
  const [thread, setThread] = useState<Thread | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  // AUD-14: the message being reported, and the ones already reported here.
  const [reporting, setReporting] = useState<string | null>(null);
  const [reported, setReported] = useState<ReadonlySet<string>>(new Set());
  // MSG-WA: offer WhatsApp notices once, to people who have not chosen yet.
  const [waOffer, setWaOffer] = useState<'hidden' | 'offer' | 'done'>('hidden');

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(WA_OFFER_KEY) === '1';
    } catch {
      // No storage (private mode): the offer shows again next time.
    }
    if (dismissed) return;
    void fetch('/api/notifications/prefs', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((p: { whatsapp?: boolean; whatsappAvailable?: boolean } | null) => {
        if (p?.whatsappAvailable === true && p.whatsapp !== true) setWaOffer('offer');
      })
      .catch(() => undefined);
  }, []);

  function closeWaOffer() {
    try {
      window.localStorage.setItem(WA_OFFER_KEY, '1');
    } catch {
      // See above.
    }
  }
  async function acceptWa() {
    // Read first: the other choices on the account must stay as they are.
    const cur = (await fetch('/api/notifications/prefs', { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => ({}))) as { contact?: boolean; review?: boolean };
    const res = await fetch('/api/notifications/prefs', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contact: cur.contact !== false,
        review: cur.review !== false,
        whatsapp: true,
      }),
    }).catch(() => null);
    if (res?.ok) {
      closeWaOffer();
      setWaOffer('done');
    }
  }
  const endRef = useRef<HTMLDivElement>(null);

  function load() {
    return fetch(`/api/conversations/${id}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Thread | null) => d && setThread(d))
      .catch(() => undefined);
  }

  useEffect(() => {
    void load().finally(() => setLoaded(true));
    const iv = window.setInterval(() => void load(), 8000);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(iv);
      window.removeEventListener('focus', onFocus);
    };
  }, [id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [thread?.messages.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    setText('');
    try {
      const res = await fetch(`/api/conversations/${id}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body }),
      });
      if (!res.ok) {
        // A refused message (it asks for a code) says why; anything else is generic.
        const why = (await res.json().catch(() => null)) as { detail?: string } | null;
        setError(res.status === 400 && why?.detail ? why.detail : t.send_error);
        setText(body);
      } else {
        await load();
      }
    } catch {
      setError(t.send_error);
      setText(body);
    } finally {
      setSending(false);
    }
  }

  // Block the other side (P0-18): no more messages either way; the thread
  // leaves the inbox. A report about a listing is on the listing page.
  async function toggleBlock() {
    if (!blocked && !window.confirm(t.block_confirm)) return;
    const res = await fetch(`/api/conversations/${id}/block`, {
      method: blocked ? 'DELETE' : 'POST',
    }).catch(() => null);
    if (res?.ok) setBlocked(!blocked);
  }

  async function report(messageId: string, reason: ReportReason) {
    const res = await fetch(`/api/conversations/${id}/messages/${messageId}/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason }),
    }).catch(() => null);
    setReporting(null);
    if (res?.ok) setReported((prev) => new Set(prev).add(messageId));
    else setError(t.report_error);
  }

  return (
    <section className="section msgthread">
      <a className="pdp__back" href="/mensagens">
        <IconChevronLeft /> {t.back}
      </a>

      {!loaded ? (
        <p className="account__muted">{t.loading}</p>
      ) : !thread ? (
        <p className="account__muted">{t.thread_empty}</p>
      ) : (
        <>
          <header className="msgthread__head">
            <strong>{thread.counterpart}</strong>
            {thread.productTitle ? (
              <span className="msgthread__about">
                {t.about}: {thread.productTitle}
              </span>
            ) : null}
            <button type="button" className="btn btn--ghost btn--sm" onClick={toggleBlock}>
              {blocked ? t.unblock : t.block}
            </button>
          </header>
          {blocked ? (
            <p className="account__muted" role="status">
              {t.blocked_note}
            </p>
          ) : null}

          <p className="msgthread__safe" role="note">
            {t.safety_note}
          </p>
          <div className="msgthread__scroll">
            {thread.messages.length === 0 ? (
              <p className="account__muted">{t.thread_empty}</p>
            ) : (
              thread.messages.map((m) => (
                <div key={m.id} className={`bubble ${m.mine ? 'bubble--mine' : 'bubble--them'}`}>
                  {m.removed ? (
                    <p className="bubble__removed">{t.removed}</p>
                  ) : (
                    <FormattedMessage text={m.body} />
                  )}
                  {!m.mine && !m.removed && messageRisk(m.body) ? (
                    // GROW-03: a warning beside messages that look like a scam.
                    <p className="bubble__warn" role="note">
                      {MESSAGE_RISK_TEXT[messageRisk(m.body)!]}
                    </p>
                  ) : null}
                  {m.mine || m.removed ? null : reported.has(m.id) ? (
                    <p className="bubble__report" role="status">
                      {t.report_done}
                    </p>
                  ) : reporting === m.id ? (
                    <p className="bubble__report">
                      <span>{t.report_why}</span>
                      {REPORT_REASONS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className="bubble__reportbtn"
                          onClick={() => void report(m.id, r)}
                        >
                          {t.report_reasons[r]}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="bubble__reportbtn"
                        onClick={() => setReporting(null)}
                      >
                        {t.report_cancel}
                      </button>
                    </p>
                  ) : (
                    <p className="bubble__report">
                      <button
                        type="button"
                        className="bubble__reportbtn"
                        onClick={() => setReporting(m.id)}
                      >
                        {t.report}
                      </button>
                    </p>
                  )}
                </div>
              ))
            )}
            <div ref={endRef} />
          </div>

          {waOffer === 'offer' ? (
            <aside className="waoffer" aria-label={t.wa_title}>
              <p className="waoffer__title">{t.wa_title}</p>
              <p className="waoffer__text">{t.wa_text}</p>
              <p className="waoffer__actions">
                <button type="button" className="btn btn--cta" onClick={() => void acceptWa()}>
                  {t.wa_on}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    closeWaOffer();
                    setWaOffer('hidden');
                  }}
                >
                  {t.wa_later}
                </button>
              </p>
            </aside>
          ) : waOffer === 'done' ? (
            <p className="waoffer waoffer--done" role="status">
              {t.wa_done}
            </p>
          ) : null}

          <form className="msgthread__form" onSubmit={send}>
            <input
              className="field__input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.reply_ph}
              aria-label={t.reply_ph}
            />
            <button
              type="submit"
              className="btn btn--cta"
              disabled={blocked || sending || text.trim() === ''}
            >
              {t.send_reply}
            </button>
          </form>
          {error ? (
            <p className="field__error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
