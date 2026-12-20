'use client';
import { useEffect, useMemo, useState } from 'react';
import { ProductCard } from '../ProductCard';
import { useDict } from '../i18n/DictProvider';
import { formatPrice } from '../../lib/format';
import { fill, parseMeticais, searchHref, suggestedOffer, type AiTopResult } from '../../lib/deals';

type Load = { state: 'loading' } | { state: 'error' } | { state: 'done'; r: AiTopResult };
interface Pick {
  on: boolean;
  amount: string;
  result?: { ok: boolean; message?: string };
}

/**
 * The Modo IA top 5 (AI-08): the sentence is understood by the AI, the best
 * five listings are shown, and the person may ask several sellers for a lower
 * price in one go. The request runs in the browser (not on the server) so
 * link previews and crawlers never count as an appearance.
 */
export function AiTop({ sentence }: { sentence: string }) {
  const t = useDict();
  const d = t.deals;
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch('/api/deals/ai-top', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: sentence }),
        });
        const r = (await res.json()) as AiTopResult;
        if (!live) return;
        if (!res.ok || !Array.isArray(r.items)) {
          setLoad({ state: 'error' });
          return;
        }
        setLoad({ state: 'done', r });
        const start: Record<string, Pick> = {};
        for (const p of r.items) {
          start[p.id] = {
            on: false,
            amount: suggestedOffer(p.priceCents, r.understood.maxPriceCents),
          };
        }
        setPicks(start);
      } catch {
        if (live) setLoad({ state: 'error' });
      }
    })();
    return () => {
      live = false;
    };
  }, [sentence]);

  const chips = useMemo(() => {
    if (load.state !== 'done') return [];
    const u = load.r.understood;
    const out: string[] = [];
    if (u.query) out.push(u.query);
    if (u.district) out.push(u.district.name);
    else if (u.place) out.push(u.place);
    if (u.minPriceCents) out.push(fill(d.from, { price: formatPrice(u.minPriceCents) }));
    if (u.maxPriceCents) out.push(fill(d.up_to, { price: formatPrice(u.maxPriceCents) }));
    return out;
  }, [load, d]);

  if (load.state === 'loading') {
    return (
      <p className="aitop__status" role="status">
        {d.loading}
      </p>
    );
  }
  if (load.state === 'error') {
    return (
      <p className="aitop__status" role="alert">
        {d.error} <a href={`/pesquisa?q=${encodeURIComponent(sentence)}`}>{d.see_all}</a>
      </p>
    );
  }

  const r = load.r;
  const chosen = r.items.filter((p) => picks[p.id]?.on);

  async function sendOffers() {
    setMsg('');
    const items: Array<{ productId: string; offerCents: number }> = [];
    for (const p of chosen) {
      const cents = parseMeticais(picks[p.id]?.amount ?? '');
      if (cents === null) {
        setMsg(d.pick_one);
        return;
      }
      items.push({ productId: p.id, offerCents: cents });
    }
    if (items.length === 0) {
      setMsg(d.pick_one);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/deals/offers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      if (res.status === 401) {
        window.location.href = `/entrar?next=${encodeURIComponent(`/ia?q=${sentence}`)}`;
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        results?: Array<{ productId: string; ok: boolean; message?: string }>;
        message?: string;
      };
      if (!res.ok || !data.results) {
        setMsg(data.message ?? d.offer_error);
        return;
      }
      setPicks((cur) => {
        const next = { ...cur };
        for (const x of data.results!) {
          const p = next[x.productId];
          if (p) {
            next[x.productId] = {
              ...p,
              on: !x.ok,
              result: x.ok ? { ok: true } : { ok: false, message: x.message ?? d.offer_error },
            };
          }
        }
        return next;
      });
    } catch {
      setMsg(d.offer_error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="aitop">
      {!r.configured ? <p className="aitop__note">{d.ai_off}</p> : null}
      {chips.length > 0 ? (
        <p className="aitop__understood">
          <span>{d.understood}</span>
          {chips.map((c) => (
            <span key={c} className="aitop__chip">
              {c}
            </span>
          ))}
        </p>
      ) : null}

      {r.items.length === 0 ? (
        <p className="aitop__status">
          {d.none} <a href={searchHref(r.understood)}>{d.see_all}</a>
        </p>
      ) : (
        <>
          <ol className="aitop__list">
            {r.items.map((p) => {
              const pick = picks[p.id] ?? { on: false, amount: '' };
              const canOffer = p.priceCents > 0;
              return (
                <li key={p.id} className="aitop__item">
                  <ProductCard p={p} t={t} />
                  {canOffer ? (
                    <div className={`aitop__nego ${pick.on ? 'is-on' : ''}`}>
                      <label className="aitop__pick">
                        <input
                          type="checkbox"
                          checked={pick.on}
                          disabled={pick.result?.ok === true}
                          onChange={(e) =>
                            setPicks((cur) => ({
                              ...cur,
                              [p.id]: { ...pick, on: e.target.checked, result: undefined },
                            }))
                          }
                        />
                        {d.negotiate_pick}
                      </label>
                      {pick.on ? (
                        <label className="aitop__amount">
                          <span>{d.your_price}</span>
                          <input
                            inputMode="numeric"
                            value={pick.amount}
                            maxLength={14}
                            onChange={(e) =>
                              setPicks((cur) => ({
                                ...cur,
                                [p.id]: { ...pick, amount: e.target.value },
                              }))
                            }
                          />
                        </label>
                      ) : null}
                      {pick.result ? (
                        <p
                          className={`aitop__result ${pick.result.ok ? 'is-ok' : 'is-bad'}`}
                          role="status"
                        >
                          {pick.result.ok ? d.sent_ok : pick.result.message}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>

          {r.items.some((p) => p.priceCents > 0) ? (
            <section className="aitop__ask" aria-labelledby="aitop-ask">
              <h2 id="aitop-ask">{d.negotiate_title}</h2>
              <p>{d.negotiate_body}</p>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy || chosen.length === 0}
                onClick={() => void sendOffers()}
              >
                {busy ? d.sending : `${d.send_offers}${chosen.length ? ` (${chosen.length})` : ''}`}
              </button>
              {msg ? (
                <p className="aitop__result is-bad" role="alert">
                  {msg}
                </p>
              ) : null}
            </section>
          ) : null}

          {r.total > r.items.length ? (
            <p className="aitop__more">
              <a href={searchHref(r.understood)}>{d.see_all}</a>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
