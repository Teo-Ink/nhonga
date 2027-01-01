'use client';
import { useEffect, useMemo, useState } from 'react';
import { IconChevronLeft } from '../../../components/icons';
import { useSession } from '../../../components/auth/SessionProvider';
import {
  IMPORT_CATEGORIES,
  IMPORT_MAX_ROWS,
  TEMPLATE_CSV,
  checkTable,
  type CheckedRow,
} from '../../../lib/catalog-import';
import { formatPrice } from '../../../lib/format';
import { pt } from '../../../lib/i18n/pt';

interface Result {
  row: number;
  ok: boolean;
  slug: string | null;
  error: string | null;
}

// The template as a download Excel opens with the accents right (UTF-8 BOM).
/** The category's name as the site shows it ("casa" → "Casa e Cozinha"). */
const catName = (slug: string): string =>
  (pt.categories as Record<string, string>)[slug] ??
  IMPORT_CATEGORIES.find((c) => c.slug === slug)?.slug ??
  slug;

const TEMPLATE_HREF = `data:text/csv;charset=utf-8,${encodeURIComponent(String.fromCharCode(0xfeff) + TEMPLATE_CSV)}`;

// GROW-07: a shop loads its catalogue from a spreadsheet. Rows are checked in
// the browser first, then published in one go with the form's own rules;
// photos are added afterwards, listing by listing.
export default function ImportPage() {
  const { user, loading } = useSession();
  const [text, setText] = useState('');
  const [province, setProvince] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [provinces, setProvinces] = useState<{ code: string; name: string }[]>([]);
  const [districts, setDistricts] = useState<{ id: string; name: string; province: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // BUY-05: turn the Compra Protegida on for what was just published.
  const [canProtect, setCanProtect] = useState(false);
  const [protect, setProtect] = useState(false);
  const [feeSame, setFeeSame] = useState('0');
  const [feeOther, setFeeOther] = useState('');
  const [protectNote, setProtectNote] = useState<{
    enabled: number;
    skipped: { title: string; why: string }[];
  } | null>(null);

  useEffect(() => {
    void fetch('/api/purchases/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { info?: unknown } | null) => setCanProtect(Boolean(d?.info)))
      .catch(() => setCanProtect(false));
    void fetch('/api/provinces')
      .then((r) => r.json())
      .then((d: { code: string; name: string }[]) => setProvinces(Array.isArray(d) ? d : []))
      .catch(() => setProvinces([]));
    void fetch('/api/districts')
      .then((r) => r.json())
      .then((d: { id: string; name: string; province: string }[]) =>
        setDistricts(Array.isArray(d) ? d : []),
      )
      .catch(() => setDistricts([]));
  }, []);

  const checked = useMemo(() => (text.trim() ? checkTable(text) : null), [text]);
  const good = checked?.rows.filter((r) => r.row) ?? [];
  const bad = checked?.rows.filter((r) => !r.row) ?? [];
  const inProvince = districts.filter((d) => d.province === province);

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      setError(
        'Este ficheiro é do Excel. No Excel, escolha Ficheiro › Guardar como › CSV, ou copie as linhas e cole-as aqui.',
      );
      return;
    }
    setError(null);
    setResults(null);
    setText(await file.text());
  }

  async function publish() {
    if (good.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/listings/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          rows: good.map((r) => ({ ...r.row!, ...(districtId ? { districtId } : {}) })),
        }),
      });
      if (res.status === 401) {
        window.location.href = `/entrar?next=${encodeURIComponent('/vender/importar')}`;
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        results?: Result[];
        message?: string;
        detail?: string;
      } | null;
      if (!res.ok || !data?.results) {
        setError(data?.detail ?? data?.message ?? 'Não foi possível publicar. Tente de novo.');
        return;
      }
      if (protect && data.results.some((r) => r.ok)) {
        const mt = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);
        const same = mt(feeSame);
        const other = feeOther.trim() === '' ? null : mt(feeOther);
        if (
          Number.isFinite(same) &&
          same >= 0 &&
          (other === null || (Number.isFinite(other) && other >= 0))
        ) {
          const sw = await fetch('/api/purchases/switch-all', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ shipSameCents: same, shipOtherCents: other }),
          });
          const out = (await sw.json().catch(() => null)) as {
            enabled?: number;
            skipped?: { title: string; why: string }[];
          } | null;
          if (sw.ok && typeof out?.enabled === 'number') {
            setProtectNote({ enabled: out.enabled, skipped: out.skipped ?? [] });
          }
        }
      }
      setResults(data.results);
    } catch {
      setError('Sem ligação. Verifique a rede e tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  if (!loading && !user) {
    return (
      <section className="newlisting importer">
        <h1 className="section__title">Importar anúncios</h1>
        <p className="account__muted">Inicie sessão para importar os anúncios da sua loja.</p>
        <a className="btn btn--cta" href="/entrar?next=%2Fvender%2Fimportar">
          Entrar
        </a>
      </section>
    );
  }

  if (results) {
    const done = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    return (
      <section className="newlisting importer">
        <h1 className="section__title">
          {done.length === 1 ? '1 anúncio publicado' : `${done.length} anúncios publicados`}
        </h1>
        <p className="account__muted">
          Acrescente fotos a cada anúncio no painel (Editar): anúncios com fotos recebem mais
          contactos.
        </p>
        {protectNote ? (
          <div className="card importer__failed">
            <h2 className="card__title">Compra Protegida</h2>
            <p>
              {protectNote.enabled === 1
                ? 'Ligada em 1 anúncio.'
                : `Ligada em ${protectNote.enabled} anúncios.`}
            </p>
            {protectNote.skipped.length > 0 ? (
              <ul>
                {protectNote.skipped.map((k, i) => (
                  <li key={i}>
                    {k.title}: {k.why}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {failed.length > 0 ? (
          <div className="card importer__failed">
            <h2 className="card__title">Não publicados</h2>
            <ul>
              {failed.map((r) => (
                <li key={r.row}>
                  {good[r.row - 1]?.raw.title ?? `Linha ${r.row}`}: {r.error}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="profile__actions">
          <a className="btn btn--cta" href="/vender">
            Ir para os meus anúncios
          </a>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              setResults(null);
              setText('');
            }}
          >
            Importar mais
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="newlisting importer">
      <a className="pdp__back" href="/vender">
        <IconChevronLeft /> Voltar ao painel
      </a>
      <h1 className="section__title">Importar anúncios de uma folha Excel</h1>
      <p className="account__muted">
        Para lojas com muitos artigos: publique até {IMPORT_MAX_ROWS} anúncios de uma vez. A
        primeira linha diz o nome das colunas: <strong>Título</strong>, <strong>Categoria</strong>,{' '}
        <strong>Preço</strong> e, se quiser, <strong>Descrição</strong> e <strong>Estado</strong>{' '}
        (Novo, Usado). As fotos acrescentam-se depois, em cada anúncio.
      </p>
      <p>
        <a className="btn btn--ghost btn--sm" href={TEMPLATE_HREF} download="nhonga-modelo.csv">
          Descarregar o modelo
        </a>
      </p>

      <label className="field">
        <span className="field__label">Cole aqui as linhas da sua folha</span>
        <textarea
          className="field__input importer__paste"
          rows={8}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setResults(null);
          }}
          placeholder={'Título\tCategoria\tPreço\nFrigorífico Hisense 200 L\tCasa\t18500'}
          spellCheck={false}
        />
      </label>
      <label className="field">
        <span className="field__label">Ou escolha um ficheiro CSV</span>
        <input
          className="field__input"
          type="file"
          accept=".csv,.txt,.tsv,text/csv,text/plain,.xls,.xlsx"
          onChange={(e) => void readFile(e.target.files?.[0])}
        />
      </label>

      <div className="profile__two">
        <label className="field">
          <span className="field__label">Província dos artigos</span>
          <select
            className="field__input"
            value={province}
            onChange={(e) => {
              setProvince(e.target.value);
              setDistrictId('');
            }}
          >
            <option value="">A da minha loja</option>
            {provinces.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Distrito ou cidade</span>
          <select
            className="field__input"
            value={districtId}
            onChange={(e) => setDistrictId(e.target.value)}
            disabled={province === ''}
          >
            <option value="">Escolher</option>
            {inProvince.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {checked?.problem ? (
        <p className="profile__bad" role="alert">
          {checked.problem}
        </p>
      ) : null}
      {error ? (
        <p className="profile__bad" role="alert">
          {error}
        </p>
      ) : null}

      {checked && !checked.problem ? (
        <>
          <p role="status">
            {good.length} prontos a publicar
            {bad.length > 0 ? ` · ${bad.length} com erros (não serão publicados)` : ''}
          </p>
          <div className="scroll importer__tablewrap">
            <table className="importer__table">
              <thead>
                <tr>
                  <th scope="col">Linha</th>
                  <th scope="col">Título</th>
                  <th scope="col">Categoria</th>
                  <th scope="col">Preço</th>
                  <th scope="col">Situação</th>
                </tr>
              </thead>
              <tbody>
                {checked.rows.map((r: CheckedRow) => (
                  <tr key={r.line} className={r.row ? '' : 'is-bad'}>
                    <td data-l="Linha">{r.line}</td>
                    <td data-l="Título">{r.raw.title}</td>
                    <td data-l="Categoria">{r.row ? catName(r.row.category) : r.raw.category}</td>
                    <td data-l="Preço">
                      {r.row
                        ? (r.row.attributes?.['Preço'] ?? formatPrice(r.row.priceCents))
                        : r.raw.price}
                    </td>
                    <td data-l="Situação">{r.row ? 'Pronto' : r.errors.join(' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canProtect ? (
            <fieldset className="card importer__protect">
              <label className="protect__check">
                <input
                  type="checkbox"
                  checked={protect}
                  onChange={(e) => setProtect(e.target.checked)}
                />
                <span>
                  Ligar a Compra Protegida nos anúncios que a podem ter (o comprador paga pelo
                  Nhonga e recebe depois da entrega)
                </span>
              </label>
              {protect ? (
                <div className="profile__two">
                  <label className="field">
                    <span className="field__label">Envio na sua província (MT)</span>
                    <input
                      className="field__input"
                      inputMode="decimal"
                      value={feeSame}
                      onChange={(e) => setFeeSame(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Envio para outras províncias (MT)</span>
                    <input
                      className="field__input"
                      inputMode="decimal"
                      placeholder="Vazio: não envio"
                      value={feeOther}
                      onChange={(e) => setFeeOther(e.target.value)}
                    />
                  </label>
                </div>
              ) : null}
              {protect && province === '' ? (
                <p className="profile__hint">
                  Um anúncio sem local não pode ter Compra Protegida. Se a sua loja não tem local
                  definido, escolha acima a província e o distrito.
                </p>
              ) : null}
            </fieldset>
          ) : null}
          <div className="profile__actions">
            <button
              type="button"
              className="btn btn--cta"
              disabled={busy || good.length === 0}
              onClick={() => void publish()}
            >
              {busy
                ? 'A publicar…'
                : good.length === 1
                  ? 'Publicar 1 anúncio'
                  : `Publicar ${good.length} anúncios`}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
