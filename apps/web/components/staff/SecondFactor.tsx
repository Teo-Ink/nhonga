'use client';
import { type FormEvent, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';

// SEC-29: the staff console asks for a code from an authenticator app (Google
// Authenticator, Microsoft Authenticator, Authy…) on top of the phone sign-in.

type Result<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

async function post<T>(path: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(`/api/staff/second-factor/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => null)) as
      (T & { detail?: string; message?: string }) | null;
    if (res.ok && data) return { ok: true, data };
    return {
      ok: false,
      status: res.status,
      message: data?.detail ?? data?.message ?? 'Não foi possível concluir. Tente de novo.',
    };
  } catch {
    return { ok: false, status: 0, message: 'Sem ligação. Verifique a rede e tente de novo.' };
  }
}

function CodeForm({ label, onDone }: { label: string; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await post<{ secondFactor: string }>('check', { code });
    setBusy(false);
    if (res.ok) onDone();
    else {
      setCode('');
      setError(res.message);
    }
  }

  return (
    <form onSubmit={(e) => void send(e)}>
      <label className="field">
        <span className="field__label">{label}</span>
        <input
          className="field__input staff__code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}
      <div className="profile__actions">
        <button type="submit" className="btn btn--cta" disabled={busy || code.length !== 6}>
          {busy ? 'A verificar…' : 'Confirmar'}
        </button>
      </div>
    </form>
  );
}

/** A session that has not shown the code yet. */
export function SecondFactorPrompt({ onDone }: { onDone: () => void }) {
  return (
    <div className="card profile__card">
      <h2 className="card__title">Verificação em dois passos</h2>
      <p>Abra a sua aplicação de autenticação e escreva o código de 6 algarismos do Nhonga.</p>
      <CodeForm label="Código" onDone={onDone} />
      <p className="profile__hint">
        Perdeu o telemóvel? Peça a outro administrador para repor a sua verificação.
      </p>
    </div>
  );
}

function Qr({ text }: { text: string }) {
  const cells = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const dark: string[] = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) if (qr.isDark(r, c)) dark.push(`M${c} ${r}h1v1h-1z`);
    }
    return { n, d: dark.join('') };
  }, [text]);
  return (
    <svg
      className="staff__qr"
      viewBox={`-2 -2 ${cells.n + 4} ${cells.n + 4}`}
      role="img"
      aria-label="Código QR para a aplicação de autenticação"
    >
      <rect x={-2} y={-2} width={cells.n + 4} height={cells.n + 4} fill="#fff" />
      <path d={cells.d} fill="#000" />
    </svg>
  );
}

/** Turning it on: scan, then prove the app works with one code. */
export function SecondFactorSetup({ forced, onDone }: { forced: boolean; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    setBusy(true);
    setError('');
    const res = await post<{ secret: string; uri: string }>('start');
    setBusy(false);
    if (res.ok) setSetup(res.data);
    else setError(res.message);
  }

  return (
    <div className="card profile__card">
      <h2 className="card__title">Proteja a sua conta de equipa</h2>
      {!setup ? (
        <>
          <p>
            {forced
              ? 'Para usar a consola, ligue a verificação em dois passos.'
              : 'Ligue a verificação em dois passos: além do código por SMS, a consola pede um código da sua aplicação de autenticação. Quem roubar o seu número não entra aqui.'}
          </p>
          <p className="profile__hint">
            Precisa de uma aplicação como Google Authenticator, Microsoft Authenticator ou Authy no
            telemóvel.
          </p>
          {error ? (
            <p className="profile__bad" role="alert">
              {error}
            </p>
          ) : null}
          <div className="profile__actions">
            <button
              type="button"
              className="btn btn--cta"
              disabled={busy}
              onClick={() => void start()}
            >
              Ligar verificação em dois passos
            </button>
          </div>
        </>
      ) : (
        <>
          <p>1. Na aplicação de autenticação, escolha adicionar conta e leia este código.</p>
          <Qr text={setup.uri} />
          <p className="profile__hint">
            Não consegue ler? Escreva esta chave na aplicação:{' '}
            <code className="staff__secret">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
          </p>
          <p>2. Escreva o código de 6 algarismos que a aplicação mostra.</p>
          <CodeForm label="Código da aplicação" onDone={onDone} />
          <p className="profile__hint">
            Esta chave só é mostrada agora. Não a envie a ninguém nem a guarde em mensagens.
          </p>
        </>
      )}
    </div>
  );
}
