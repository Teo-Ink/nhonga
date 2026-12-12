'use client';
import { useEffect, useRef, useState } from 'react';
import { IconMapPin, IconChevronDown } from '../icons';
import type { Province, District } from '../../lib/api';
import { nearestProvince } from '../../lib/nearby';

export interface LocationLabels {
  all: string; // "Todo o país"
  whole_region: string; // "Toda a província"
  choose_district: string; // "Escolher distrito"
  back: string; // "Voltar"
  near?: string; // "Perto de mim"
}

// OLX-style hierarchical location picker: province → district drill-down, with a
// "Voltar" step and a "whole province" shortcut. It drives two hidden inputs
// (province + district) so the surrounding GET search form submits the choice;
// no client routing of its own. Closes on outside click / Escape.
export function LocationPicker({
  provinces,
  districts,
  labels,
  initialProvince = '',
  initialDistrict = '',
  remember = false,
}: {
  provinces: Province[];
  districts: District[];
  labels: LocationLabels;
  initialProvince?: string;
  initialDistrict?: string;
  /** Keep the choice in the `nh_loc` cookie so the home feed and the next
      search start from it (UX-15). */
  remember?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // null = top (regions). A province code = showing that province's districts.
  const [view, setView] = useState<string | null>(null);
  const [province, setProvince] = useState(initialProvince);
  const [district, setDistrict] = useState(initialDistrict);
  const boxRef = useRef<HTMLDivElement>(null);
  const [locating, setLocating] = useState(false);
  const [nearNote, setNearNote] = useState<string | null>(null);

  // Remembered place: read once on mount (unless the page gave one), written
  // on every change. On the home page the feed is for that place, so reload.
  useEffect(() => {
    if (!remember || initialProvince || initialDistrict) return;
    const m = document.cookie.match(/(?:^|; )nh_loc=([^;]*)/);
    const [prov = '', dist = ''] = decodeURIComponent(m?.[1] ?? '').split('|');
    if (provinces.some((x) => x.code === prov)) {
      setProvince(prov);
      setDistrict(dist);
    }
  }, []);
  function save(prov: string, dist: string) {
    if (!remember) return;
    const v = prov ? encodeURIComponent(`${prov}|${dist}`) : '';
    document.cookie = `nh_loc=${v}; path=/; max-age=${prov ? 31536000 : 0}; samesite=lax`;
    if (window.location.pathname === '/') window.location.reload();
  }

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const provName = (code: string) => provinces.find((p) => p.code === code)?.name ?? '';
  const distName = (id: string) => districts.find((d) => d.id === id)?.name ?? '';
  const inProvince = (code: string) => districts.filter((d) => d.province === code);

  const label = district ? distName(district) : province ? provName(province) : labels.all;
  const hasSelection = Boolean(province || district);

  function pickWholeProvince(code: string) {
    setProvince(code);
    setDistrict('');
    setOpen(false);
    save(code, '');
  }
  function pickDistrict(code: string, id: string) {
    setProvince(code);
    setDistrict(id);
    setOpen(false);
    save(code, id);
  }
  // GROW-05: "Perto de mim" — the province the phone is in, from its location.
  function nearMe() {
    if (!('geolocation' in navigator)) {
      setNearNote('Este navegador não indica a localização. Escolha a província.');
      return;
    }
    setLocating(true);
    setNearNote(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const code = nearestProvince(pos.coords.latitude, pos.coords.longitude);
        if (code && provinces.some((p) => p.code === code)) pickWholeProvince(code);
        else setNearNote('Não encontrámos a sua província. Escolha-a na lista.');
      },
      () => {
        setLocating(false);
        setNearNote('Sem acesso à localização. Escolha a província na lista.');
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 600_000 },
    );
  }
  function clear(e: React.MouseEvent) {
    e.stopPropagation();
    setProvince('');
    setDistrict('');
    setView(null);
    save('', '');
  }

  return (
    <div className="locpick" ref={boxRef}>
      {/* The actual values submitted by the search form. */}
      <input type="hidden" name="province" value={province} />
      <input type="hidden" name="district" value={district} />

      <button
        type="button"
        className={`locpick__trigger ${hasSelection ? 'is-selected' : ''}`}
        aria-haspopup="dialog"
        aria-label={label}
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          setView(province || null);
        }}
      >
        <IconMapPin width={18} height={18} aria-hidden />
        <span className={`locpick__label ${hasSelection ? '' : 'is-placeholder'}`}>{label}</span>
        {hasSelection ? (
          <span className="locpick__clear" role="button" aria-label="×" onClick={clear}>
            ✕
          </span>
        ) : null}
        <IconChevronDown className="locpick__caret" width={20} height={20} aria-hidden />
      </button>

      {open ? (
        <div className="locpick__pop" role="dialog">
          {view === null ? (
            <ul className="locpick__list">
              <li>
                <button
                  type="button"
                  className="locpick__row locpick__row--all"
                  onClick={() => {
                    setProvince('');
                    setDistrict('');
                    setOpen(false);
                    save('', '');
                  }}
                >
                  {labels.all}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="locpick__row locpick__row--near"
                  onClick={nearMe}
                  disabled={locating}
                >
                  <IconMapPin width={16} height={16} aria-hidden />{' '}
                  {locating ? 'A localizar…' : (labels.near ?? 'Perto de mim')}
                </button>
                {nearNote ? (
                  <p className="locpick__note" role="status">
                    {nearNote}
                  </p>
                ) : null}
              </li>
              {provinces.map((p) => (
                <li key={p.code} className="locpick__regionrow">
                  <button
                    type="button"
                    className="locpick__row"
                    onClick={() =>
                      inProvince(p.code).length > 0 ? setView(p.code) : pickWholeProvince(p.code)
                    }
                  >
                    {p.name}
                    <span className="locpick__chev" aria-hidden>
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <button type="button" className="locpick__back" onClick={() => setView(null)}>
                ‹ {labels.back}
              </button>
              <div className="locpick__head">
                <strong>{provName(view)}</strong>
                <button
                  type="button"
                  className="locpick__whole"
                  onClick={() => pickWholeProvince(view)}
                >
                  {labels.whole_region}
                </button>
              </div>
              <p className="locpick__sub">{labels.choose_district}</p>
              <ul className="locpick__list">
                {inProvince(view).map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      className="locpick__row"
                      onClick={() => pickDistrict(view, d.id)}
                    >
                      {d.name}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
