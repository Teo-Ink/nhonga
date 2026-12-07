'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

// Staff console (SEC-02): complaints, payments, advertising campaigns, paid
// listing highlights, who is staff, and the record of what staff did.
// Internal tool, Portuguese only.

type Role = 'admin' | 'support' | 'finance';
type Tab = 'complaints' | 'payments' | 'campaigns' | 'promotions' | 'members' | 'audit';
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
  { id: 'complaints', label: 'Reclamações', roles: ['admin', 'support'] },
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

export function StaffConsole() {
  const [gate, setGate] = useState<Gate>('loading');
  const [tab, setTab] = useState<Tab>('complaints');

  useEffect(() => {
    void (async () => {
      const me = await call<{ role: Role }>('me');
      if (me.ok) {
        setGate(me.data.role);
        setTab(TABS.find((t) => t.roles.includes(me.data.role))!.id);
      } else if (me.status === 401) setGate('signin');
      else if (me.status === 404) setGate('absent');
      else setGate('failed');
    })();
  }, []);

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
  return (
    <section className="profile staff">
      <h1 className="section__title">Equipa</h1>
      <p className="profile__hint">
        Sessão de equipa: {ROLE_LABEL[role]}. O que fizer aqui fica registado com o seu nome.
      </p>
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
        {tab === 'complaints' ? <Complaints /> : null}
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

function Campaigns({ canEnd }: { canEnd: boolean }) {
  const { items, error } = useList<Campaign>('campaigns');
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
      setNote({ ok: true, text: 'Reembolso pedido.' });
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
          {canRefund && payment.status === 'paid' && payment.refundStatus === null ? (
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
