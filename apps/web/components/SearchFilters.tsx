'use client';
import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { Dictionary } from '../lib/i18n/index';
import type { CategoryAttribute, District, Province } from '../lib/api';
import { FORSALE_KEYS, PILLAR_KEYS } from '../lib/nav';

// Every top-level category: the classifieds pillars first (what most people
// search for), then the "Compra e Vendas" goods categories.
const CATEGORY_KEYS = [...PILLAR_KEYS, ...FORSALE_KEYS] as const;

// Filter rail (OLX/eBay-structured, Nhonga's look): location, category list,
// per-category attributes and price range. Every control writes to the URL query so the server re-runs
// the filtered catalogue query — shareable and back-button friendly. On phones
// it collapses behind a "Filtros" button. When `lockedCategory` is set (category
// landing pages) the category list is hidden and stays fixed.
export function SearchFilters({
  t,
  lockedCategory,
  attributes,
  total,
  clearHref,
}: {
  /** Only the two namespaces this client component reads (keeps the whole
      dictionary out of the page payload). */
  t: Pick<Dictionary, 'search' | 'categories'>;
  /** Result count, shown on the sheet's "see results" button on phones. */
  total: number;
  clearHref: string;
  lockedCategory?: string;
  /** Per-category filterable attributes (verticals). Rendered as extra groups. */
  attributes?: CategoryAttribute[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  // On phones the panel is a bottom sheet: lock the page behind it and close
  // on Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const activeCategory = params.get('category') ?? '';
  const activeProvince = params.get('province') ?? '';
  const activeDistrict = params.get('district') ?? '';
  const minCents = params.get('minPrice');
  const maxCents = params.get('maxPrice');

  const [provinces, setProvinces] = useState<Province[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  useEffect(() => {
    void fetch('/api/provinces')
      .then((r) => (r.ok ? r.json() : []))
      .then((p: Province[]) => setProvinces(Array.isArray(p) ? p : []))
      .catch(() => setProvinces([]));
    void fetch('/api/districts')
      .then((r) => (r.ok ? r.json() : []))
      .then((d: District[]) => setDistricts(Array.isArray(d) ? d : []))
      .catch(() => setDistricts([]));
  }, []);

  // Changing province clears any district; set both in one navigation.
  function setProvince(code: string | null) {
    const next = new URLSearchParams(params.toString());
    if (code) next.set('province', code);
    else next.delete('province');
    next.delete('district');
    push(next);
  }

  const [min, setMin] = useState(minCents ? String(Math.round(Number(minCents) / 100)) : '');
  const [max, setMax] = useState(maxCents ? String(Math.round(Number(maxCents) / 100)) : '');

  function push(next: URLSearchParams) {
    next.delete('page'); // a new filter starts at the first page
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }
  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params.toString());
    if (value === null || value === '') next.delete(key);
    else next.set(key, value);
    push(next);
  }
  // Numeric attribute ranges live in two params: `<key>_min` / `<key>_max`.
  function setRange(key: string, min: string, max: string) {
    const next = new URLSearchParams(params.toString());
    const clean = (v: string): string | null => {
      const n = Number(v.replace(',', '.'));
      return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? String(Math.round(n)) : null;
    };
    const lo = clean(min);
    const hi = clean(max);
    if (lo) next.set(`${key}_min`, lo);
    else next.delete(`${key}_min`);
    if (hi) next.set(`${key}_max`, hi);
    else next.delete(`${key}_max`);
    push(next);
  }
  function applyPrice(e: React.FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams(params.toString());
    const toCents = (v: string): string | null => {
      const n = Number(v.replace(',', '.'));
      return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? String(Math.round(n * 100)) : null;
    };
    const lo = toCents(min);
    const hi = toCents(max);
    if (lo) next.set('minPrice', lo);
    else next.delete('minPrice');
    if (hi) next.set('maxPrice', hi);
    else next.delete('maxPrice');
    push(next);
  }

  return (
    <aside className="filters">
      <button
        type="button"
        className="filters__toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {t.search.filters_title}
      </button>

      {open ? (
        <button
          type="button"
          className="filters__backdrop"
          aria-label={t.search.sheet_close}
          onClick={() => setOpen(false)}
        />
      ) : null}
      <div className={`filters__body ${open ? 'is-open' : ''}`}>
        <div className="filters__sheethead">
          <strong>{t.search.filters}</strong>
          <button type="button" className="filters__close" onClick={() => setOpen(false)}>
            {t.search.sheet_close}
          </button>
        </div>
        {provinces.length > 0 ? (
          <div className="filtergroup">
            <p className="filtergroup__title">{t.search.location}</p>
            <select
              className="field__input filterloc"
              aria-label={t.search.location}
              value={activeProvince}
              onChange={(e) => setProvince(e.target.value || null)}
            >
              <option value="">{t.search.all_country}</option>
              {provinces.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name}
                </option>
              ))}
            </select>
            {activeProvince && districts.some((d) => d.province === activeProvince) ? (
              <select
                className="field__input filterloc"
                aria-label={t.search.choose_district}
                value={activeDistrict}
                onChange={(e) => setParam('district', e.target.value || null)}
              >
                <option value="">{t.search.whole_region}</option>
                {districts
                  .filter((d) => d.province === activeProvince)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
              </select>
            ) : null}
          </div>
        ) : null}

        {lockedCategory === undefined ? (
          <div className="filtergroup">
            <p className="filtergroup__title">{t.search.categories}</p>
            <ul className="filterlist">
              <li>
                <button
                  type="button"
                  className={`filterlink ${activeCategory === '' ? 'is-active' : ''}`}
                  onClick={() => setParam('category', null)}
                >
                  {t.search.all_categories}
                </button>
              </li>
              {CATEGORY_KEYS.map((k) => (
                <li key={k}>
                  <button
                    type="button"
                    className={`filterlink ${activeCategory === k ? 'is-active' : ''}`}
                    onClick={() => setParam('category', k)}
                  >
                    {t.categories[k]}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {attributes?.map((a) => (
          <AttrFilter
            key={a.key}
            attr={a}
            params={params}
            setParam={setParam}
            setRange={setRange}
          />
        ))}

        <form className="filtergroup" onSubmit={applyPrice}>
          <p className="filtergroup__title">{t.search.price}</p>
          <div className="pricerange">
            <label className="sr-only" htmlFor="pmin">
              {t.search.price_from}
            </label>
            <input
              id="pmin"
              className="field__input"
              inputMode="numeric"
              placeholder={t.search.price_from}
              value={min}
              onChange={(e) => setMin(e.target.value.replace(/[^\d]/g, ''))}
            />
            <span aria-hidden="true">–</span>
            <label className="sr-only" htmlFor="pmax">
              {t.search.price_to}
            </label>
            <input
              id="pmax"
              className="field__input"
              inputMode="numeric"
              placeholder={t.search.price_to}
              value={max}
              onChange={(e) => setMax(e.target.value.replace(/[^\d]/g, ''))}
            />
          </div>
          <button type="submit" className="btn btn--ghost filtergroup__apply">
            {t.search.apply}
          </button>
        </form>
        <div className="filters__sheetfoot">
          <a className="btn btn--ghost" href={clearHref}>
            {t.search.clear_all}
          </a>
          <button type="button" className="btn btn--primary" onClick={() => setOpen(false)}>
            {(total === 1 ? t.search.sheet_see_one : t.search.sheet_see_many).replace(
              '{n}',
              String(total),
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}

// One filter group for a category attribute. Enum → toggle buttons; text →
// free-text with apply; number → a min/max range (mirrors the price control).
function AttrFilter({
  attr,
  params,
  setParam,
  setRange,
}: {
  attr: CategoryAttribute;
  params: ReturnType<typeof useSearchParams>;
  setParam: (key: string, value: string | null) => void;
  setRange: (key: string, min: string, max: string) => void;
}) {
  const active = params.get(attr.key) ?? '';
  const [text, setText] = useState(active);
  const [min, setMin] = useState(params.get(`${attr.key}_min`) ?? '');
  const [max, setMax] = useState(params.get(`${attr.key}_max`) ?? '');

  if (attr.dataType === 'enum' && attr.options && attr.options.length > 0) {
    return (
      <div className="filtergroup">
        <p className="filtergroup__title">{attr.label}</p>
        <ul className="filterlist">
          {attr.options.map((opt) => (
            <li key={opt}>
              <button
                type="button"
                className={`filterlink ${active === opt ? 'is-active' : ''}`}
                onClick={() => setParam(attr.key, active === opt ? null : opt)}
              >
                {opt}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (attr.dataType === 'number') {
    return (
      <form
        className="filtergroup"
        onSubmit={(e) => {
          e.preventDefault();
          setRange(attr.key, min, max);
        }}
      >
        <p className="filtergroup__title">{attr.label}</p>
        <div className="pricerange">
          <input
            className="field__input"
            inputMode="numeric"
            aria-label={`${attr.label} min`}
            placeholder="Min"
            value={min}
            onChange={(e) => setMin(e.target.value.replace(/[^\d]/g, ''))}
          />
          <span aria-hidden="true">–</span>
          <input
            className="field__input"
            inputMode="numeric"
            aria-label={`${attr.label} max`}
            placeholder="Máx"
            value={max}
            onChange={(e) => setMax(e.target.value.replace(/[^\d]/g, ''))}
          />
        </div>
        <button type="submit" className="btn btn--ghost filtergroup__apply">
          OK
        </button>
      </form>
    );
  }

  // text (and any boolean/other) → free-text exact match
  return (
    <form
      className="filtergroup"
      onSubmit={(e) => {
        e.preventDefault();
        setParam(attr.key, text.trim() === '' ? null : text.trim());
      }}
    >
      <p className="filtergroup__title">{attr.label}</p>
      <input
        className="field__input"
        value={text}
        placeholder={attr.label}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn btn--ghost filtergroup__apply">
        OK
      </button>
    </form>
  );
}
