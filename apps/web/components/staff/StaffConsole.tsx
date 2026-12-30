'use client';
import { Disputes } from './Disputes';
import { SecondFactorPrompt, SecondFactorSetup } from './SecondFactor';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

// Staff console (SEC-02): complaints, payments, advertising campaigns, paid
// listing highlights, who is staff, and the record of what staff did.
// Internal tool, Portuguese only.

type Role = 'admin' | 'support' | 'finance';
type Tab =
  | 'moderation'
  | 'complaints'
  | 'payments'
  | 'campaigns'
  | 'promotions'
  | 'members'
  | 'audit'
  | 'verification'
  | 'shops'
  | 'alerts'
  | 'messages'
  | 'reviews'
  | 'disputes';
type Gate = 'loading' | 'signin' | 'absent' | 'failed' | Role;

interface Complaint {
  reference: string;
  name: string;
  contact: string;
  subject: string;
  body: string;
  status: string;
  resolution: string | null;
  createdAt: string;
}
interface Payment {
  id: string;
  status: string;
  amountCents: number;
  refundStatus: 'pending' | 'refunded' | 'failed' | null;
  refundAmountCents: number | null;
  refundReason: string | null;
  refundedAt: string | null;
  /** The money goes back in PaySuite's dashboard and is confirmed here. */
  manual?: boolean;
}
interface Campaign {
  id: string;
  advertiserName: string;
  placement: string;
  categorySlug: string | null;
  status: string;
  startsAt: string;
  endsAt: string;
  priceCents: number;
  impressions: number;
  clicks: number;
  invoiceRef?: string | null;
  /** The advertiser's private report (GTM-07). */
  reportPath?: string | null;
}
interface Overlap {
  id: string;
  advertiserName: string;
  startsAt: string;
  endsAt: string;
}
interface Promotion {
  id: string;
  productSlug: string;
  productTitle: string;
  planName: string;
  amountCents: number;
  paymentMethod: string;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
}
interface Member {
  userId: string;
  name: string | null;
  phone: string | null;
  role: Role;
  createdAt: string;
  disabledAt: string | null;
  secondFactor?: boolean;
}
interface AuditRow {
  id: string;
  at: string;
  actorKind: 'staff' | 'token';
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  method: string;
  path: string;
  status: number;
  detail: unknown;
}

const ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrador',
  support: 'Apoio',
  finance: 'Finanças',
};
const SUBJECT_LABEL: Record<string, string> = {
  payment: 'Pagamento',
  listing: 'Anúncio',
  account: 'Conta',
  privacy: 'Privacidade',
  advertising: 'Publicidade',
  other: 'Outro',
};
const TABS: Array<{ id: Tab; label: string; roles: Role[] }> = [
  { id: 'moderation', label: 'Moderação', roles: ['admin', 'support'] },
  { id: 'complaints', label: 'Reclamações', roles: ['admin', 'support'] },
  { id: 'disputes', label: 'Disputas', roles: ['admin', 'support', 'finance'] },
  { id: 'alerts', label: 'Alertas', roles: ['admin', 'support'] },
  { id: 'messages', label: 'Mensagens', roles: ['admin', 'support'] },
  { id: 'reviews', label: 'Avaliações', roles: ['admin', 'support'] },
  { id: 'verification', label: 'Verificações', roles: ['admin', 'support'] },
  { id: 'shops', label: 'Suspender', roles: ['admin', 'support'] },
  { id: 'payments', label: 'Pagamentos', roles: ['admin', 'finance', 'support'] },
  { id: 'campaigns', label: 'Publicidade', roles: ['admin', 'support', 'finance'] },
  { id: 'promotions', label: 'Destaques', roles: ['admin', 'support', 'finance'] },
  { id: 'members', label: 'Equipa', roles: ['admin'] },
  { id: 'audit', label: 'Registo', roles: ['admin'] },
];

// The names the booking page uses for each position (lib/i18n, ads.fmt_*).
const PLACEMENT_LABEL: Record<string, string> = {
  leaderboard: 'Banner de topo',
  topstrip: 'Faixa de topo',
  homecard: 'Cartão da página inicial',
  inline: 'Destaque na lista',
  mpu: 'Espaço lateral',
};
const CAMPAIGN_STATUS: Record<string, string> = {
  pending: 'Por pagar',
  active: 'Activa',
  paused: 'Em pausa',
  ended: 'Terminada',
};
const METHOD_LABEL: Record<string, string> = {
  wallet: 'Carteira',
  mpesa: 'M-Pesa',
  emola: 'e-Mola',
  mkesh: 'mKesh',
};
/** Clicks per hundred views; a dash until there is something to divide by. */
const clickRate = (clicks: number, impressions: number): string =>
  impressions > 0 ? `${((clicks / impressions) * 100).toFixed(1).replace('.', ',')}%` : '—';

const when = (iso: string): string =>
  new Date(iso).toLocaleString('pt-MZ', { dateStyle: 'short', timeStyle: 'short' });
const mt = (cents: number): string =>
  `${(cents / 100).toLocaleString('pt-MZ', { minimumFractionDigits: 2 })} MT`;

async function call<T>(
  path: string,
  init?: { method: 'POST' | 'DELETE'; body?: unknown },
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  try {
    const res = await fetch(`/api/staff/${path}`, {
      method: init?.method ?? 'GET',
      ...(init?.body !== undefined
        ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) }
        : {}),
      cache: 'no-store',
    });
    if (res.ok) {
      const data = res.status === 204 ? null : await res.json().catch(() => null);
      return { ok: true, data: data as T };
    }
    const problem = (await res.json().catch(() => null)) as {
      detail?: string;
      message?: string;
    } | null;
    return {
      ok: false,
      status: res.status,
      message: problem?.detail ?? problem?.message ?? 'Não foi possível concluir. Tente de novo.',
    };
  } catch {
    return { ok: false, status: 0, message: 'Sem ligação. Verifique a rede e tente de novo.' };
  }
}

type SecondFactor = 'off' | 'pending' | 'needed' | 'ok';

export function StaffConsole() {
  const [gate, setGate] = useState<Gate>('loading');
  const [tab, setTab] = useState<Tab>('moderation');
  // SEC-29: the authenticator app, for this session.
  const [second, setSecond] = useState<{ state: SecondFactor; required: boolean }>({
    state: 'ok',
    required: false,
  });

  const load = useCallback(async () => {
    const me = await call<{
      role: Role;
      secondFactor?: SecondFactor;
      secondFactorRequired?: boolean;
    }>('me');
    if (me.ok) {
      setSecond({
        state: me.data.secondFactor ?? 'ok',
        required: me.data.secondFactorRequired ?? false,
      });
      setGate(me.data.role);
      setTab((now) => {
        const mine = TABS.filter((t) => t.roles.includes(me.data.role));
        return mine.some((t) => t.id === now) ? now : mine[0]!.id;
      });
    } else if (me.status === 401) setGate('signin');
    else if (me.status === 404) setGate('absent');
    else setGate('failed');
  }, []);
  useEffect(() => void load(), [load]);

  if (gate === 'loading') {
    return (
      <section className="profile staff">
        <p role="status">A carregar…</p>
      </section>
    );
  }
  if (gate === 'signin') {
    return (
      <section className="profile staff">
        <h1 className="section__title">Equipa</h1>
        <div className="card profile__card">
          <p>Inicie sessão para continuar.</p>
          <a className="btn btn--cta" href="/entrar?next=/equipa">
            Entrar
          </a>
        </div>
      </section>
    );
  }
  if (gate === 'absent' || gate === 'failed') {
    // Someone who is not staff sees what any missing page shows.
    return (
      <section className="profile staff">
        <h1 className="section__title">
          {gate === 'absent' ? 'Página não encontrada' : 'Não foi possível carregar'}
        </h1>
        <div className="card profile__card">
          <p>
            {gate === 'absent'
              ? 'A página que procura não existe ou foi movida.'
              : 'Tente de novo dentro de instantes.'}
          </p>
          <a className="btn btn--ghost" href="/">
            Voltar ao início
          </a>
        </div>
      </section>
    );
  }

  const role = gate;
  const tabs = TABS.filter((t) => t.roles.includes(role));
  const mustSetUp = second.required && (second.state === 'off' || second.state === 'pending');
  if (second.state === 'needed' || mustSetUp) {
    // Nothing of the console is shown, or asked of the API, before the code.
    return (
      <section className="profile staff">
        <h1 className="section__title">Equipa</h1>
        {second.state === 'needed' ? (
          <SecondFactorPrompt onDone={() => void load()} />
        ) : (
          <SecondFactorSetup forced onDone={() => void load()} />
        )}
      </section>
    );
  }
  return (
    <section className="profile staff">
      <h1 className="section__title">Equipa</h1>
      <p className="profile__hint">
        Sessão de equipa: {ROLE_LABEL[role]}. O que fizer aqui fica registado com o seu nome.
        {second.state === 'ok' ? ' Verificação em dois passos: ligada.' : ''}
      </p>
      {second.state !== 'ok' ? (
        <SecondFactorSetup forced={false} onDone={() => void load()} />
      ) : null}
      <div className="staff__tabs" role="tablist" aria-label="Áreas da consola">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`staff-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="staff-panel"
            className={`staff__tab ${tab === t.id ? 'is-on' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="staff-panel" role="tabpanel" aria-labelledby={`staff-tab-${tab}`}>
        {tab === 'moderation' ? <Moderation /> : null}
        {tab === 'complaints' ? <Complaints /> : null}
        {tab === 'disputes' ? <Disputes /> : null}
        {tab === 'alerts' ? <Alerts /> : null}
        {tab === 'messages' ? <ReportedMessages /> : null}
        {tab === 'reviews' ? <Reviews /> : null}
        {tab === 'verification' ? <Verifications /> : null}
        {tab === 'shops' ? <Shops /> : null}
        {tab === 'payments' ? <Payments canRefund={role !== 'support'} /> : null}
        {tab === 'campaigns' ? <Campaigns canEnd={role !== 'finance'} /> : null}
        {tab === 'promotions' ? <Promotions /> : null}
        {tab === 'members' ? <Members /> : null}
        {tab === 'audit' ? <Audit /> : null}
      </div>
    </section>
  );
}

function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  if (!note) return null;
  return (
    <span className={note.ok ? 'profile__ok' : 'profile__bad'} role={note.ok ? 'status' : 'alert'}>
      {note.text}
    </span>
  );
}

function Complaints() {
  const [status, setStatus] = useState<'open' | 'answered' | 'closed'>('open');
  const [items, setItems] = useState<Complaint[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    const res = await call<Complaint[]>(`complaints?status=${status}`);
    if (res.ok) setItems(res.data);
    else setError(res.message);
  }, [status]);
  useEffect(() => void load(), [load]);

  async function resolve(reference: string, next: 'answered' | 'closed') {
    const resolution = (answers[reference] ?? '').trim();
    if (!resolution) {
      setNote({ ok: false, text: 'Escreva a resposta dada à pessoa antes de guardar.' });
      return;
    }
    setBusy(reference);
    const res = await call(`complaints/${reference}/resolve`, {
      method: 'POST',
      body: { status: next, resolution },
    });
    setBusy(null);
    if (res.ok) {
      setNote({ ok: true, text: `Reclamação ${reference} guardada.` });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <label className="field staff__inline">
          <span className="field__label">Estado</span>
          <select
            className="field__input"
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="open">Por responder</option>
            <option value="answered">Respondidas</option>
            <option value="closed">Fechadas</option>
          </select>
        </label>
        <Note note={note} />
      </div>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Não há reclamações neste estado.</p> : null}
      {items?.map((c) => (
        <article key={c.reference} className="card profile__card staff__item">
          <header className="staff__itemhead">
            <strong>{c.reference}</strong>
            <span>{SUBJECT_LABEL[c.subject] ?? c.subject}</span>
            <time dateTime={c.createdAt}>{when(c.createdAt)}</time>
          </header>
          <p className="staff__who">
            {c.name} · {c.contact}
          </p>
          <p className="staff__body">{c.body}</p>
          {c.status === 'open' ? (
            <>
              <label className="field">
                <span className="field__label">Resposta dada à pessoa</span>
                <textarea
                  className="field__input"
                  rows={3}
                  maxLength={4000}
                  value={answers[c.reference] ?? ''}
                  onChange={(e) => setAnswers((a) => ({ ...a, [c.reference]: e.target.value }))}
                />
              </label>
              <div className="profile__actions">
                <button
                  type="button"
                  className="btn btn--cta"
                  disabled={busy !== null}
                  onClick={() => void resolve(c.reference, 'answered')}
                >
                  Marcar como respondida
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy !== null}
                  onClick={() => void resolve(c.reference, 'closed')}
                >
                  Fechar
                </button>
              </div>
            </>
          ) : (
            <p className="staff__resolution">
              <strong>Resposta:</strong> {c.resolution}
            </p>
          )}
        </article>
      ))}
    </div>
  );
}

interface Alert {
  kind: 'reported' | 'cheap' | 'shared_number';
  slug: string;
  title: string;
  shop: string;
  shopSlug: string;
  priceCents: number;
  why: string;
  at: string;
}
const ALERT_LABEL: Record<Alert['kind'], string> = {
  reported: 'Denunciado',
  cheap: 'Preço suspeito',
  shared_number: 'Número partilhado',
};

/** GROW-03: listings to look at; suspend one, or clear the alert. */
interface ModerationCase {
  id: string;
  kind: 'listing' | 'report' | 'message' | 'complaint';
  risk: number;
  verdict: 'allow' | 'review' | 'block';
  reasons: string[];
  suggestion: string | null;
  draftReply: string | null;
  held: boolean;
  aiUsed: boolean;
  createdAt: string;
  listing: { slug: string; title: string; status: string; shop: string } | null;
  message: { id: string; body: string } | null;
  complaint: { reference: string; subject: string } | null;
}
const CASE_LABEL: Record<ModerationCase['kind'], string> = {
  listing: 'Anúncio novo',
  report: 'Anúncio denunciado',
  message: 'Mensagem denunciada',
  complaint: 'Reclamação',
};
const SUGGESTION_LABEL: Record<string, string> = {
  remove: 'Retirar',
  keep: 'Manter',
  ask_seller: 'Pedir informação ao vendedor',
};
const riskLabel = (r: number): string => (r >= 70 ? 'Alto' : r >= 40 ? 'Médio' : 'Baixo');

/**
 * AI-09: one queue for photos, words and complaints, most urgent first. The
 * AI and the photo check suggest; the person decides. A listing marked
 * "escondido" waits for this decision before anyone can see it.
 */
function Moderation() {
  const [items, setItems] = useState<ModerationCase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    const res = await call<{ items: ModerationCase[] }>('moderation');
    if (res.ok) setItems(res.data.items);
    else setError(res.message);
  }, []);
  useEffect(() => void load(), [load]);

  async function act(c: ModerationCase, action: 'approve' | 'remove' | 'dismiss') {
    setBusy(c.id);
    const res = await call(`moderation/${c.id}/${action}`, { method: 'POST' });
    setBusy(null);
    if (res.ok) {
      const what = c.listing?.title ?? c.complaint?.reference ?? 'mensagem';
      setNote({
        ok: true,
        text:
          action === 'approve'
            ? `«${what}» publicado.`
            : action === 'remove'
              ? `«${what}» retirado.`
              : `Caso de «${what}» fechado.`,
      });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNote({ ok: true, text: 'Resposta copiada. Reveja antes de enviar.' });
    } catch {
      setNote({ ok: false, text: 'Não foi possível copiar.' });
    }
  }

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <p className="profile__hint">
          Casos da verificação de fotos, das regras e da IA, os mais urgentes primeiro. A IA sugere;
          a decisão é sua. Abra o anúncio ou a mensagem antes de decidir.
        </p>
        <Note note={note} />
      </div>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Não há casos por decidir.</p> : null}
      {items?.map((c) => (
        <article
          key={c.id}
          className={`card profile__card staff__item modcase modcase--${c.verdict}`}
        >
          <header className="staff__itemhead">
            <strong>
              {c.listing ? (
                <a href={`/produto/${c.listing.slug}`} target="_blank" rel="noreferrer">
                  {c.listing.title}
                </a>
              ) : c.complaint ? (
                `${c.complaint.reference} · ${SUBJECT_LABEL[c.complaint.subject] ?? c.complaint.subject}`
              ) : (
                'Mensagem'
              )}
            </strong>
            <span>{CASE_LABEL[c.kind]}</span>
            <span className={`modcase__risk modcase__risk--${c.verdict}`}>
              Risco {riskLabel(c.risk)} ({c.risk})
            </span>
            <time dateTime={c.createdAt}>{when(c.createdAt)}</time>
          </header>
          {c.listing ? (
            <p className="staff__who">
              {c.listing.shop}
              {c.held ? <strong className="modcase__held"> · Escondido até decidir</strong> : null}
            </p>
          ) : null}
          {c.message ? <p className="staff__body">«{c.message.body}»</p> : null}
          {c.reasons.length ? (
            <ul className="modcase__reasons">
              {c.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : null}
          {c.suggestion ? (
            <p className="staff__body">
              Sugestão da IA: <strong>{SUGGESTION_LABEL[c.suggestion] ?? c.suggestion}</strong>
            </p>
          ) : null}
          {!c.aiUsed ? (
            <p className="profile__hint">Sem leitura da IA (só regras e fotos).</p>
          ) : null}
          {c.draftReply ? (
            <div className="modcase__draft">
              <p className="profile__hint">Rascunho de resposta (revise antes de enviar):</p>
              <p className="staff__body">{c.draftReply}</p>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => void copy(c.draftReply!)}
              >
                Copiar resposta
              </button>
            </div>
          ) : null}
          <div className="profile__actions">
            {c.held ? (
              <button
                type="button"
                className="btn btn--cta"
                disabled={busy !== null}
                onClick={() => void act(c, 'approve')}
              >
                Publicar
              </button>
            ) : null}
            {c.listing || c.message ? (
              <button
                type="button"
                className={c.held ? 'btn btn--ghost' : 'btn btn--cta'}
                disabled={busy !== null}
                onClick={() => void act(c, 'remove')}
              >
                {c.message ? 'Remover mensagem' : 'Retirar anúncio'}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy !== null}
              onClick={() => void act(c, 'dismiss')}
            >
              {c.kind === 'complaint' ? 'Fechar caso' : 'Está bem, fechar'}
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

function Alerts() {
  const [items, setItems] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    const res = await call<{ items: Alert[] }>('alerts');
    if (res.ok) setItems(res.data.items);
    else setError(res.message);
  }, []);
  useEffect(() => void load(), [load]);

  async function act(a: Alert, action: 'suspend' | 'dismiss') {
    setBusy(a.slug);
    const res = await call(`alerts/${a.slug}/${action}`, { method: 'POST' });
    setBusy(null);
    if (res.ok) {
      setNote({
        ok: true,
        text:
          action === 'suspend' ? `«${a.title}» foi retirado.` : `Alerta de «${a.title}» arquivado.`,
      });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <p className="profile__hint">
          Anúncios denunciados, com preço muito abaixo do normal, ou de lojas que usam o mesmo
          número. Abra o anúncio antes de decidir.
        </p>
        <Note note={note} />
      </div>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Não há alertas.</p> : null}
      {items?.map((a) => (
        <article key={`${a.kind}-${a.slug}`} className="card profile__card staff__item">
          <header className="staff__itemhead">
            <strong>
              <a href={`/produto/${a.slug}`} target="_blank" rel="noreferrer">
                {a.title}
              </a>
            </strong>
            <span>{ALERT_LABEL[a.kind]}</span>
            <time dateTime={a.at}>{when(a.at)}</time>
          </header>
          <p className="staff__who">
            <a href={`/loja/${a.shopSlug}`} target="_blank" rel="noreferrer">
              {a.shop}
            </a>{' '}
            · {mt(a.priceCents)}
          </p>
          <p className="staff__body">{a.why}</p>
          <div className="profile__actions">
            <button
              type="button"
              className="btn btn--cta"
              disabled={busy !== null}
              onClick={() => void act(a, 'suspend')}
            >
              Retirar anúncio
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy !== null}
              onClick={() => void act(a, 'dismiss')}
            >
              Está bem, arquivar
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

interface ReportedMessage {
  id: string;
  body: string;
  sender: string;
  sentAt: string;
  reports: number;
  reasons: string[];
  notes: string[];
  at: string;
  context: { fromSender: boolean; body: string; createdAt: string }[];
}
const MESSAGE_REASON_LABEL: Record<string, string> = {
  scam: 'Burla',
  offensive: 'Ofensiva',
  spam: 'Spam',
  other: 'Outro motivo',
  auto_advance: 'Filtro: pagamento adiantado',
  auto_code: 'Filtro: códigos ou PIN',
  auto_reversal: 'Filtro: «enviei por engano»',
  auto_link: 'Filtro: link para fora',
};

interface StaffReview {
  id: string;
  author: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  shop: string;
  shopSlug: string;
}

/** SEC-23: the latest reviews, so a false or abusive one can be taken down. */
function Reviews() {
  const [items, setItems] = useState<StaffReview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    const res = await call<{ items: StaffReview[] }>('reviews');
    if (res.ok) setItems(res.data.items);
    else setError(res.message);
  }, []);
  useEffect(() => void load(), [load]);

  async function remove(r: StaffReview) {
    setBusy(r.id);
    const res = await call(`reviews/${r.id}/remove`, { method: 'POST' });
    setBusy(null);
    setAsking(null);
    if (res.ok) {
      setNote({
        ok: true,
        text: `Avaliação de ${r.author} removida. A nota da loja foi recalculada.`,
      });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <p className="profile__hint">
          As avaliações mais recentes de todas as lojas. Remova só as que forem falsas, ofensivas ou
          publicidade: uma nota baixa, por si só, não é motivo.
        </p>
        <Note note={note} />
      </div>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Ainda não há avaliações.</p> : null}
      {items?.map((r) => (
        <article key={r.id} className="card profile__card staff__item">
          <header className="staff__itemhead">
            <strong>
              {r.rating} de 5 · {r.author || 'Sem nome'}
            </strong>
            <a href={`/loja/${r.shopSlug}`} target="_blank" rel="noreferrer">
              {r.shop}
            </a>
            <time dateTime={r.createdAt}>{when(r.createdAt)}</time>
          </header>
          <p className="staff__body">{r.comment || '(sem comentário)'}</p>
          <div className="profile__actions">
            {asking === r.id ? (
              <>
                <button
                  type="button"
                  className="btn btn--cta"
                  disabled={busy !== null}
                  onClick={() => void remove(r)}
                >
                  Sim, remover
                </button>
                <button type="button" className="btn btn--ghost" onClick={() => setAsking(null)}>
                  Cancelar
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy !== null}
                onClick={() => setAsking(r.id)}
              >
                Remover avaliação
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

/** AUD-14: messages people reported or the scam rules flagged. */
function ReportedMessages() {
  const [items, setItems] = useState<ReportedMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    const res = await call<{ items: ReportedMessage[] }>('messages');
    if (res.ok) setItems(res.data.items);
    else setError(res.message);
  }, []);
  useEffect(() => void load(), [load]);

  async function act(m: ReportedMessage, action: 'remove' | 'dismiss') {
    setBusy(m.id);
    const res = await call(`messages/${m.id}/${action}`, { method: 'POST' });
    setBusy(null);
    if (res.ok) {
      setNote({
        ok: true,
        text: action === 'remove' ? 'Mensagem removida da conversa.' : 'Denúncia arquivada.',
      });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <p className="profile__hint">
          Mensagens denunciadas por quem as recebeu, ou assinaladas pelo filtro contra burlas. Só vê
          a conversa à volta quando houve denúncia de uma pessoa.
        </p>
        <Note note={note} />
      </div>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Não há mensagens para ver.</p> : null}
      {items?.map((m) => (
        <article key={m.id} className="card profile__card staff__item">
          <header className="staff__itemhead">
            <strong>{m.sender || 'Sem nome'}</strong>
            <span>
              {m.reports > 0
                ? `${m.reports} ${m.reports === 1 ? 'denúncia' : 'denúncias'}`
                : 'Assinalada pelo filtro'}
            </span>
            <time dateTime={m.sentAt}>{when(m.sentAt)}</time>
          </header>
          <p className="staff__who">
            {m.reasons.map((r) => MESSAGE_REASON_LABEL[r] ?? r).join(' · ')}
          </p>
          {m.context.length > 0 ? (
            <ul className="staff__context">
              {m.context.map((c) => (
                <li key={c.createdAt + c.body.slice(0, 12)}>
                  <b>{c.fromSender ? m.sender || 'Quem enviou' : 'Outra pessoa'}:</b>{' '}
                  {c.body || '(mensagem removida)'}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="staff__body">{m.body}</p>
          {m.notes.map((n) => (
            <p key={n} className="profile__hint">
              Nota de quem denunciou: {n}
            </p>
          ))}
          <div className="profile__actions">
            <button
              type="button"
              className="btn btn--cta"
              disabled={busy !== null}
              onClick={() => void act(m, 'remove')}
            >
              Remover mensagem
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy !== null}
              onClick={() => void act(m, 'dismiss')}
            >
              Está bem, arquivar
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

interface VerificationRequest {
  slug: string;
  displayName: string;
  districtName: string | null;
  ownerName: string | null;
  ownerPhone: string | null;
  activeListings: number;
  requestedAt: string;
  createdAt: string;
}

/** GROW-02: shops asking for the verified selo. The check itself happens on
 *  WhatsApp (BI or business registration); nothing is uploaded here. */
function Verifications() {
  const [items, setItems] = useState<VerificationRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    const res = await call<{ items: VerificationRequest[] }>('verification');
    if (res.ok) setItems(res.data.items);
    else setError(res.message);
  }, []);
  useEffect(() => void load(), [load]);

  async function decide(v: VerificationRequest, approve: boolean) {
    const reason = (reasons[v.slug] ?? '').trim();
    if (!approve && reason.length < 5) {
      setNote({ ok: false, text: 'Escreva ao vendedor porque não foi aprovado.' });
      return;
    }
    setBusy(v.slug);
    const res = await call(`verification/${v.slug}`, {
      method: 'POST',
      body: approve ? { approve } : { approve, reason },
    });
    setBusy(null);
    if (res.ok) {
      setNote({
        ok: true,
        text: approve
          ? `${v.displayName} está verificada.`
          : `Pedido de ${v.displayName} recusado.`,
      });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <p className="profile__hint">
          Contacte o vendedor por WhatsApp e confirme o BI (ou o registo da loja) antes de aprovar.
          Não peça nem guarde cópias.
        </p>
        <Note note={note} />
      </div>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Não há pedidos de verificação.</p> : null}
      {items?.map((v) => (
        <article key={v.slug} className="card profile__card staff__item">
          <header className="staff__itemhead">
            <strong>
              <a href={`/loja/${v.slug}`} target="_blank" rel="noreferrer">
                {v.displayName}
              </a>
            </strong>
            <span>{v.districtName ?? 'Sem local'}</span>
            <time dateTime={v.requestedAt}>{when(v.requestedAt)}</time>
          </header>
          <p className="staff__who">
            {v.ownerName ?? 'Sem nome'} · {v.ownerPhone ?? 'sem número'} · {v.activeListings}{' '}
            {v.activeListings === 1 ? 'anúncio activo' : 'anúncios activos'} · loja desde{' '}
            {when(v.createdAt)}
          </p>
          {v.ownerPhone ? (
            <p>
              <a
                className="btn btn--ghost btn--sm"
                href={`https://wa.me/${v.ownerPhone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
              >
                Abrir WhatsApp
              </a>
            </p>
          ) : null}
          <label className="field">
            <span className="field__label">Motivo, se recusar (o vendedor lê)</span>
            <input
              className="field__input"
              maxLength={500}
              value={reasons[v.slug] ?? ''}
              onChange={(e) => setReasons((r) => ({ ...r, [v.slug]: e.target.value }))}
            />
          </label>
          <div className="profile__actions">
            <button
              type="button"
              className="btn btn--cta"
              disabled={busy !== null}
              onClick={() => void decide(v, true)}
            >
              Aprovar
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              disabled={busy !== null}
              onClick={() => void decide(v, false)}
            >
              Recusar
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

/** AUD-62: take a seller off Nhonga, or undo it. */
function Shops() {
  const [shop, setShop] = useState('');
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // The team pastes the shop's address, or just its last part.
  const slug = /([a-z0-9-]+)\/?(?:[?#].*)?$/i.exec(shop.trim())?.[1]?.toLowerCase() ?? '';

  async function act(action: 'suspend' | 'restore') {
    setBusy(true);
    const res = await call(`shops/${slug}/${action}`, {
      method: 'POST',
      ...(action === 'suspend' ? { body: { reason: reason.trim() } } : {}),
    });
    setBusy(false);
    setAsking(false);
    if (res.ok) {
      setNote({
        ok: true,
        text:
          action === 'suspend'
            ? `A loja ${slug} foi suspensa e o dono já não consegue entrar.`
            : `A loja ${slug} foi reposta. O vendedor tem de publicar de novo os anúncios.`,
      });
      setShop('');
      setReason('');
    } else setNote({ ok: false, text: res.message });
  }

  function ask() {
    if (!slug) return setNote({ ok: false, text: 'Cole o endereço da loja.' });
    if (reason.trim().length < 5) return setNote({ ok: false, text: 'Escreva o motivo.' });
    setNote(null);
    setAsking(true);
  }

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <p className="profile__hint">
          Para burlas e abusos repetidos. A loja e os anúncios saem do site, o dono deixa de
          conseguir entrar e o número não pode abrir outra conta. Fica no registo.
        </p>
        <Note note={note} />
      </div>
      <div className="card profile__card staff__item">
        <label className="field">
          <span className="field__label">Endereço da loja</span>
          <input
            className="field__input"
            placeholder="nhonga.co.mz/loja/nome-da-loja"
            maxLength={300}
            value={shop}
            onChange={(e) => {
              setShop(e.target.value);
              setAsking(false);
            }}
          />
        </label>
        <label className="field">
          <span className="field__label">Motivo (só a equipa lê)</span>
          <input
            className="field__input"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {asking ? (
          <p role="status">
            Suspender a loja <strong>{slug}</strong> e o dono?
          </p>
        ) : null}
        <div className="profile__actions">
          {asking ? (
            <>
              <button
                type="button"
                className="btn btn--cta"
                disabled={busy}
                onClick={() => void act('suspend')}
              >
                Sim, suspender
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => setAsking(false)}
              >
                Cancelar
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn--cta" disabled={busy} onClick={ask}>
                Suspender loja
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy || !slug}
                onClick={() => void act('restore')}
              >
                Repor loja
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** A read-only list: loading, failure and empty states around a table. */
function useList<T>(path: string): { items: T[] | null; error: string | null } {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      const res = await call<T[]>(path);
      if (res.ok) setItems(res.data);
      else setError(res.message);
    })();
  }, [path]);
  return { items, error };
}

// Categories a campaign can be shown in (the site's own, lib/nav).
const CAMPAIGN_CATEGORIES: Array<[string, string]> = [
  ['', 'Todas as categorias'],
  ['viaturas', 'Viaturas'],
  ['imoveis', 'Imóveis'],
  ['telemoveis', 'Telemóveis'],
  ['electronica', 'Eletrónica'],
  ['servicos', 'Serviços'],
  ['moda', 'Moda'],
  ['casa', 'Casa e Cozinha'],
  ['beleza', 'Perfumes e Beleza'],
  ['alimentacao', 'Alimentação'],
  ['eventos', 'Eventos'],
];

/** The report's full address, for the team to send to the advertiser. */
const reportUrl = (path: string): string =>
  typeof window === 'undefined' ? path : `${window.location.origin}${path}`;

/** A date and time typed in Maputo time (no summer time) as an instant. */
const maputo = (local: string): string => `${local}:00+02:00`;

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('read'));
    r.readAsDataURL(file);
  });
}

/**
 * GTM-07: put on the site a campaign the team sold. The site has no payment
 * for advertising: the order is signed and invoiced outside, and this records
 * it with the agreed price and its own dates. Tells the team if another
 * campaign already holds the same space and dates (the exclusivity sold).
 */
function NewCampaign({ onCreated }: { onCreated: (c: Campaign) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [overlaps, setOverlaps] = useState<Overlap[]>([]);
  const [link, setLink] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string): string => String(f.get(k) ?? '').trim();
    const file = f.get('image');
    let imageUrl = get('imageUrl');
    setNote(null);
    setOverlaps([]);
    setLink(null);
    if (file instanceof File && file.size > 0) {
      if (file.size > 2_000_000) {
        setNote({ ok: false, text: 'A imagem tem mais de 2 MB. Reduza-a e tente de novo.' });
        return;
      }
      imageUrl = await readFile(file).catch(() => '');
    }
    if (imageUrl === '') {
      setNote({ ok: false, text: 'Escolha a imagem ou indique o seu endereço.' });
      return;
    }
    const body: Record<string, unknown> = {
      advertiserName: get('advertiserName'),
      imageUrl,
      clickUrl: get('clickUrl'),
      placement: get('placement'),
      startsAt: maputo(get('startsAt')),
      endsAt: maputo(get('endsAt')),
      priceMt: Number(get('priceMt').replace(/\s/g, '').replace(',', '.')),
    };
    for (const k of ['advertiserContact', 'headline', 'categorySlug', 'invoiceRef']) {
      if (get(k) !== '') body[k] = get(k);
    }
    setBusy(true);
    const res = await call<{ campaign: Campaign; overlaps: Overlap[] }>('campaigns', {
      method: 'POST',
      body,
    });
    setBusy(false);
    if (!res.ok) {
      setNote({ ok: false, text: res.message });
      return;
    }
    onCreated(res.data.campaign);
    setOverlaps(res.data.overlaps);
    setLink(res.data.campaign.reportPath ? reportUrl(res.data.campaign.reportPath) : null);
    setNote({ ok: true, text: `A campanha de ${res.data.campaign.advertiserName} foi registada.` });
    e.currentTarget.reset();
  }

  if (!open) {
    return (
      <div className="profile__actions">
        <button type="button" className="btn btn--cta" onClick={() => setOpen(true)}>
          Nova campanha vendida
        </button>
      </div>
    );
  }

  return (
    <form className="card profile__card" onSubmit={(e) => void submit(e)}>
      <h2 className="card__title">Nova campanha vendida</h2>
      <p className="profile__hint">
        Para uma ordem já assinada e facturada. A campanha só aparece no site entre o início e o fim
        (hora de Maputo). O Nhonga escreve o nome do anunciante e a frase por cima da imagem.
      </p>
      <div className="profile__two">
        <label className="field">
          <span className="field__label">Anunciante</span>
          <input className="field__input" name="advertiserName" maxLength={80} required />
        </label>
        <label className="field">
          <span className="field__label">Contacto do anunciante (não é mostrado)</span>
          <input className="field__input" name="advertiserContact" maxLength={120} />
        </label>
        <label className="field">
          <span className="field__label">Espaço</span>
          <select className="field__input" name="placement" defaultValue="homecard">
            {Object.entries(PLACEMENT_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Categoria</span>
          <select className="field__input" name="categorySlug" defaultValue="">
            {CAMPAIGN_CATEGORIES.map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Início</span>
          <input
            className="field__input"
            name="startsAt"
            type="datetime-local"
            defaultValue="2027-01-01T00:00"
            required
          />
        </label>
        <label className="field">
          <span className="field__label">Fim</span>
          <input
            className="field__input"
            name="endsAt"
            type="datetime-local"
            defaultValue="2027-04-01T00:00"
            required
          />
        </label>
        <label className="field">
          <span className="field__label">Preço acordado, total sem IVA (MT)</span>
          <input
            className="field__input"
            name="priceMt"
            inputMode="decimal"
            placeholder="45000"
            required
          />
        </label>
        <label className="field">
          <span className="field__label">Referência da factura</span>
          <input className="field__input" name="invoiceRef" maxLength={60} />
        </label>
      </div>
      <label className="field">
        <span className="field__label">Frase (aparece por baixo do nome)</span>
        <input className="field__input" name="headline" maxLength={120} />
      </label>
      <label className="field">
        <span className="field__label">Link de destino (https)</span>
        <input className="field__input" name="clickUrl" type="url" required />
      </label>
      <div className="profile__two">
        <label className="field">
          <span className="field__label">Imagem (JPEG, PNG ou WebP, até 2 MB)</span>
          <input
            className="field__input"
            name="image"
            type="file"
            accept="image/jpeg,image/png,image/webp"
          />
          <span className="field__hint">Sem texto escrito: o Nhonga escreve-o por cima.</span>
        </label>
        <label className="field">
          <span className="field__label">Ou o endereço da imagem (https)</span>
          <input className="field__input" name="imageUrl" type="url" />
          <span className="field__hint">Para um GIF ou WebP animado alojado pelo anunciante.</span>
        </label>
      </div>
      <div className="profile__actions">
        <button type="submit" className="btn btn--cta" disabled={busy}>
          {busy ? 'A registar…' : 'Registar campanha'}
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => setOpen(false)}>
          Fechar
        </button>
        <Note note={note} />
      </div>
      {overlaps.length > 0 ? (
        <p className="profile__bad" role="alert">
          Atenção: no mesmo espaço e datas já há{' '}
          {overlaps
            .map((o) => `${o.advertiserName} (${when(o.startsAt)} a ${when(o.endsAt)})`)
            .join(', ')}
          . As duas campanhas vão alternar. Se vendeu exclusividade, termine uma delas.
        </p>
      ) : null}
      {link ? (
        <p className="profile__hint">
          Relatório para enviar ao anunciante: <a href={link}>{link}</a>
        </p>
      ) : null}
    </form>
  );
}

function Campaigns({ canEnd }: { canEnd: boolean }) {
  const { items: loadedItems, error } = useList<Campaign>('campaigns');
  // Campaigns registered here: shown first, over the list as it was loaded.
  const [created, setCreated] = useState<Campaign[]>([]);
  const items = loadedItems === null ? null : [...created, ...loadedItems];
  // Campaigns ended here, by id: shown over the list as it was loaded.
  const [ended, setEnded] = useState<Record<string, Campaign>>({});
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const now = Date.now();

  async function end(c: Campaign) {
    setBusy(true);
    setNote(null);
    const res = await call<Campaign>(`campaigns/${c.id}/end`, { method: 'POST' });
    setBusy(false);
    setAsking(null);
    if (res.ok) {
      setEnded((all) => ({ ...all, [c.id]: res.data }));
      setNote({ ok: true, text: `A campanha de ${c.advertiserName} foi terminada.` });
    } else setNote({ ok: false, text: res.message });
  }

  return (
    <div className="staff__panel">
      {canEnd ? <NewCampaign onCreated={(c) => setCreated((all) => [c, ...all])} /> : null}
      <p className="profile__hint">
        As 200 campanhas mais recentes. Uma campanha activa só aparece no site entre o início e o
        fim.
        {canEnd
          ? ' Terminar uma campanha tira-a do site de imediato; o reembolso, se for devido, faz-se em Pagamentos.'
          : ''}
      </p>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      <Note note={note} />
      {items === null && !error ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Ainda não há campanhas.</p> : null}
      {items && items.length > 0 ? (
        <div className="staff__scroll" role="region" aria-label="Campanhas" tabIndex={0}>
          <table className="staff__table">
            <caption className="sr-only">
              Campanhas publicitárias, da mais recente à mais antiga
            </caption>
            <thead>
              <tr>
                <th scope="col">Anunciante</th>
                <th scope="col">Posição</th>
                <th scope="col">Estado</th>
                <th scope="col">Início</th>
                <th scope="col">Fim</th>
                <th scope="col">Preço</th>
                <th scope="col">Vistas</th>
                <th scope="col">Cliques</th>
                <th scope="col">Taxa</th>
                <th scope="col">Relatório</th>
                {canEnd ? <th scope="col">Acção</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((loaded) => {
                const c = ended[loaded.id] ?? loaded;
                const live =
                  c.status === 'active' &&
                  Date.parse(c.startsAt) <= now &&
                  now < Date.parse(c.endsAt);
                const over = c.status === 'active' && now >= Date.parse(c.endsAt);
                const canStop = c.status !== 'ended' && !over;
                return (
                  <tr key={c.id}>
                    <th scope="row">{c.advertiserName}</th>
                    <td>
                      {PLACEMENT_LABEL[c.placement] ?? c.placement}
                      {c.categorySlug ? ` · ${c.categorySlug}` : ''}
                    </td>
                    <td className="staff__keep">
                      {live
                        ? 'No ar'
                        : over
                          ? 'Terminada'
                          : (CAMPAIGN_STATUS[c.status] ?? c.status)}
                    </td>
                    <td className="staff__num">{when(c.startsAt)}</td>
                    <td className="staff__num">{when(c.endsAt)}</td>
                    <td className="staff__num">{mt(c.priceCents)}</td>
                    <td className="staff__num">{c.impressions.toLocaleString('pt-MZ')}</td>
                    <td className="staff__num">{c.clicks.toLocaleString('pt-MZ')}</td>
                    <td className="staff__num">{clickRate(c.clicks, c.impressions)}</td>
                    <td>
                      {c.reportPath ? (
                        <a href={c.reportPath} target="_blank" rel="noopener noreferrer">
                          Abrir
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    {canEnd ? (
                      <td>
                        {!canStop ? null : asking === c.id ? (
                          <span className="staff__confirm">
                            <button
                              type="button"
                              className="btn btn--cta"
                              disabled={busy}
                              onClick={() => void end(c)}
                            >
                              Sim, terminar
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost"
                              disabled={busy}
                              onClick={() => setAsking(null)}
                            >
                              Cancelar
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn--ghost"
                            disabled={busy}
                            aria-label={`Terminar a campanha de ${c.advertiserName}`}
                            onClick={() => {
                              setNote(null);
                              setAsking(c.id);
                            }}
                          >
                            Terminar
                          </button>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function Promotions() {
  const { items, error } = useList<Promotion>('promotions');
  return (
    <div className="staff__panel">
      <p className="profile__hint">
        Os 100 destaques activos mais recentes, pagos pelos vendedores.
      </p>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      {items === null && !error ? <p role="status">A carregar…</p> : null}
      {items?.length === 0 ? <p>Não há destaques activos.</p> : null}
      {items && items.length > 0 ? (
        <div className="staff__scroll" role="region" aria-label="Destaques activos" tabIndex={0}>
          <table className="staff__table">
            <caption className="sr-only">Destaques activos, do mais recente ao mais antigo</caption>
            <thead>
              <tr>
                <th scope="col">Anúncio</th>
                <th scope="col">Plano</th>
                <th scope="col">Valor</th>
                <th scope="col">Pago com</th>
                <th scope="col">Início</th>
                <th scope="col">Fim</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    <a href={`/produto/${p.productSlug}`}>{p.productTitle}</a>
                  </th>
                  <td>{p.planName}</td>
                  <td className="staff__num">{mt(p.amountCents)}</td>
                  <td>{METHOD_LABEL[p.paymentMethod] ?? p.paymentMethod}</td>
                  <td className="staff__num">{p.startsAt ? when(p.startsAt) : '—'}</td>
                  <td className="staff__num">{p.endsAt ? when(p.endsAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function Payments({ canRefund }: { canRefund: boolean }) {
  const [id, setId] = useState('');
  const [payment, setPayment] = useState<Payment | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function find(e: FormEvent) {
    e.preventDefault();
    setNote(null);
    setPayment(null);
    const key = id.trim();
    if (!/^[A-Za-z0-9-]{1,64}$/.test(key)) {
      setNote({ ok: false, text: 'Indique a referência do pagamento.' });
      return;
    }
    setBusy(true);
    const res = await call<Payment>(`payments/${key}`);
    setBusy(false);
    if (res.ok) setPayment(res.data);
    else
      setNote({ ok: false, text: res.status === 404 ? 'Pagamento não encontrado.' : res.message });
  }

  async function refund(e: FormEvent) {
    e.preventDefault();
    if (!payment) return;
    if (!reason.trim()) {
      setNote({ ok: false, text: 'Escreva o motivo do reembolso.' });
      return;
    }
    setBusy(true);
    const res = await call<Payment>(`payments/${payment.id}/refund`, {
      method: 'POST',
      body: { reason: reason.trim() },
    });
    setBusy(false);
    if (res.ok) {
      setPayment(res.data);
      setReason('');
      setNote({
        ok: true,
        text: res.data.manual ? 'Saldo retirado. Falta devolver o dinheiro.' : 'Reembolso pedido.',
      });
    } else setNote({ ok: false, text: res.message });
  }

  async function confirm(outcome: 'returned' | 'not_returned') {
    if (!payment) return;
    setBusy(true);
    const res = await call<Payment>(`payments/${payment.id}/refund/confirm`, {
      method: 'POST',
      body: { outcome },
    });
    setBusy(false);
    if (res.ok) {
      setPayment(res.data);
      setNote({
        ok: true,
        text: outcome === 'returned' ? 'Reembolso concluído.' : 'Saldo reposto na carteira.',
      });
    } else setNote({ ok: false, text: res.message });
  }

  return (
    <div className="staff__panel">
      <form className="card profile__card" onSubmit={(e) => void find(e)}>
        <label className="field">
          <span className="field__label">Referência do pagamento</span>
          <input
            className="field__input"
            value={id}
            onChange={(e) => setId(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <span className="field__hint">É o código no fim do endereço da página de pagamento.</span>
        </label>
        <div className="profile__actions">
          <button type="submit" className="btn btn--cta" disabled={busy}>
            Procurar
          </button>
          <Note note={note} />
        </div>
      </form>
      {payment ? (
        <div className="card profile__card">
          <dl className="staff__facts">
            <dt>Estado</dt>
            <dd>{payment.status}</dd>
            <dt>Valor</dt>
            <dd>{mt(payment.amountCents)}</dd>
            <dt>Reembolso</dt>
            <dd>
              {payment.refundStatus
                ? `${payment.refundStatus}${
                    payment.refundAmountCents !== null ? `, ${mt(payment.refundAmountCents)}` : ''
                  }${payment.refundedAt ? `, ${when(payment.refundedAt)}` : ''}`
                : 'Nenhum'}
            </dd>
            {payment.refundReason ? (
              <>
                <dt>Motivo</dt>
                <dd>{payment.refundReason}</dd>
              </>
            ) : null}
          </dl>
          {canRefund && payment.manual && payment.refundStatus === 'pending' ? (
            <div>
              <p>
                O saldo já saiu da carteira. Devolva agora {mt(payment.amountCents)} no painel da
                PaySuite e diga aqui como correu.
              </p>
              <div className="profile__actions">
                <button
                  type="button"
                  className="btn btn--cta"
                  disabled={busy}
                  onClick={() => void confirm('returned')}
                >
                  Dinheiro devolvido
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy}
                  onClick={() => void confirm('not_returned')}
                >
                  Não foi devolvido: repor saldo
                </button>
              </div>
            </div>
          ) : null}
          {canRefund &&
          (payment.status === 'paid' || payment.status === 'review') &&
          (payment.refundStatus === null || payment.refundStatus === 'failed') ? (
            <form onSubmit={(e) => void refund(e)}>
              <label className="field">
                <span className="field__label">Motivo do reembolso</span>
                <input
                  className="field__input"
                  value={reason}
                  maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <div className="profile__actions">
                <button type="submit" className="btn btn--cta" disabled={busy}>
                  Reembolsar {mt(payment.amountCents)}
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Members() {
  const [items, setItems] = useState<Member[] | null>(null);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('support');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await call<{ items: Member[] }>('members');
    if (res.ok) setItems(res.data.items);
    else setNote({ ok: false, text: res.message });
  }, []);
  useEffect(() => void load(), [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await call<Member>('members', { method: 'POST', body: { phone, role } });
    setBusy(false);
    if (res.ok) {
      setPhone('');
      setNote({ ok: true, text: 'Acesso dado.' });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  async function resetSecond(m: Member) {
    setBusy(true);
    const res = await call(`members/${m.userId}/second-factor`, { method: 'DELETE' });
    setBusy(false);
    if (res.ok) {
      setNote({
        ok: true,
        text: `Verificação em dois passos reposta para ${m.name ?? m.phone ?? 'esta pessoa'}. Terá de a ligar de novo.`,
      });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  async function remove(m: Member) {
    setBusy(true);
    const res = await call(`members/${m.userId}`, { method: 'DELETE' });
    setBusy(false);
    if (res.ok) {
      setNote({ ok: true, text: `Acesso retirado a ${m.name ?? m.phone ?? 'esta pessoa'}.` });
      await load();
    } else setNote({ ok: false, text: res.message });
  }

  return (
    <div className="staff__panel">
      <form className="card profile__card" onSubmit={(e) => void add(e)}>
        <h2 className="card__title">Dar acesso</h2>
        <p className="profile__hint">
          A pessoa tem de já ter iniciado sessão no Nhonga com este número.
        </p>
        <div className="profile__two">
          <label className="field">
            <span className="field__label">Telemóvel</span>
            <input
              className="field__input"
              type="tel"
              inputMode="tel"
              placeholder="84 123 4567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />
          </label>
          <label className="field">
            <span className="field__label">Papel</span>
            <select
              className="field__input"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
            >
              <option value="support">Apoio: reclamações e alertas</option>
              <option value="finance">Finanças: pagamentos e reembolsos</option>
              <option value="admin">Administrador: tudo, incluindo a equipa</option>
            </select>
          </label>
        </div>
        <div className="profile__actions">
          <button type="submit" className="btn btn--cta" disabled={busy}>
            Dar acesso
          </button>
          <Note note={note} />
        </div>
      </form>
      {items === null ? <p role="status">A carregar…</p> : null}
      {items?.map((m) => (
        <div key={m.userId} className="card profile__card staff__item">
          <header className="staff__itemhead">
            <strong>{m.name ?? 'Sem nome'}</strong>
            <span>{m.phone ?? ''}</span>
            <span>{m.disabledAt ? 'Sem acesso' : ROLE_LABEL[m.role]}</span>
            {m.disabledAt ? null : (
              <span>{m.secondFactor ? 'Dois passos: ligada' : 'Dois passos: por ligar'}</span>
            )}
          </header>
          {m.disabledAt ? (
            <p className="profile__hint">Acesso retirado em {when(m.disabledAt)}.</p>
          ) : (
            <div className="profile__actions">
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => void remove(m)}
              >
                Retirar acesso
              </button>
              {m.secondFactor ? (
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy}
                  onClick={() => void resetSecond(m)}
                >
                  Repor dois passos (telemóvel perdido)
                </button>
              ) : null}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Audit() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'end' | 'failed'>('loading');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  // Sends one harmless test error through the error tracker, to prove it is
  // listening. The reference is what to look for there.
  async function errorTest() {
    const res = await call<{ reference: string }>('diagnostics/error-test', { method: 'POST' });
    setNote(
      res.ok
        ? { ok: true, text: `Erro de teste enviado. Procure a referência ${res.data.reference}.` }
        : { ok: false, text: res.message },
    );
  }

  const more = useCallback(async (before?: string) => {
    setState('loading');
    const res = await call<{ items: AuditRow[] }>(
      `audit?limit=50${before ? `&before=${encodeURIComponent(before)}` : ''}`,
    );
    if (!res.ok) {
      setState('failed');
      return;
    }
    setRows((r) => (before ? [...r, ...res.data.items] : res.data.items));
    setState(res.data.items.length < 50 ? 'end' : 'ready');
  }, []);
  useEffect(() => void more(), [more]);

  return (
    <div className="staff__panel">
      <div className="staff__bar">
        <button type="button" className="btn btn--ghost" onClick={() => void errorTest()}>
          Testar o aviso de erros
        </button>
        <Note note={note} />
      </div>
      <div className="staff__scroll" role="region" aria-label="Registo da equipa" tabIndex={0}>
        <table className="staff__table">
          <caption className="sr-only">
            O que a equipa fez, do mais recente para o mais antigo
          </caption>
          <thead>
            <tr>
              <th scope="col">Quando</th>
              <th scope="col">Quem</th>
              <th scope="col">Acção</th>
              <th scope="col">Pedido</th>
              <th scope="col">Resultado</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{when(r.at)}</td>
                <td>
                  {r.actorKind === 'token'
                    ? 'Token de arranque'
                    : `${ROLE_LABEL[r.actorRole as Role] ?? r.actorRole} · ${r.actorUserId?.slice(0, 8)}`}
                </td>
                <td>{r.action}</td>
                <td>
                  {r.method} {r.path}
                </td>
                <td>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {state === 'failed' ? (
        <p className="profile__bad" role="alert">
          Não foi possível carregar o registo.
        </p>
      ) : null}
      {state === 'ready' ? (
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => void more(rows[rows.length - 1]?.at)}
        >
          Mais antigos
        </button>
      ) : null}
      {state === 'loading' ? <p role="status">A carregar…</p> : null}
      {state === 'end' && rows.length === 0 ? <p>Ainda não há registos.</p> : null}
    </div>
  );
}
