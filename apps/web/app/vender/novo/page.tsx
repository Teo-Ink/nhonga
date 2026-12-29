'use client';
import { useEffect, useState } from 'react';
import { fromMeticais } from '@nhonga/shared';
import { pt } from '../../../lib/i18n/pt';
import {
  IconChevronLeft,
  IconBox,
  IconSparkle,
  IconMic,
  IconCamera,
} from '../../../components/icons';
import { PhotoUpload } from '../../../components/PhotoUpload';
import { PriceHint } from '../../../components/vender/PriceHint';
import { useSession } from '../../../components/auth/SessionProvider';
import { PhoneConfirm } from '../../../components/auth/PhoneConfirm';
import { formatPrice } from '../../../lib/format';
import { clearDraft, loadDraft, saveDraft } from '../../../lib/listing-draft';
import { isImei } from '../../../lib/imei';
import { usePhotoLimit } from '../../../lib/use-photo-limit';

// Create listing in four short steps (UX-16): photos, what it is, price and
// place, then contact and publish. One group of questions per screen, the
// draft saved on every change, sign-in asked only at the end. The form POSTs
// to /api/listings; photos are compressed in the browser and sent as data
// URLs. The paid boost is offered after the ad is live, not inside the form.
const CATEGORY_KEYS = [
  'telemoveis',
  'beleza',
  'moda',
  'electronica',
  'casa',
  'viaturas',
  'imoveis',
  'servicos',
  'alimentacao',
  'eventos',
] as const;

interface CatAttr {
  key: string;
  label: string;
  dataType: 'text' | 'number' | 'boolean' | 'enum';
  options: string[] | null;
}
const LAST_PLACE = 'nhonga.last-place.v1';
const STEP_NAMES = [pt.sell.s1_name, pt.sell.s2_name, pt.sell.s3_name, pt.sell.s4_name];

/** "8500" → "8.500": digits only, grouped the way prices are written here. */
function groupThousands(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export default function NewListingPage() {
  const t = pt.sell;
  const cats = pt.categories;
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [step, setStep] = useState(1);
  const [priceMode, setPriceMode] = useState<'price' | 'agree' | 'free'>('price');
  const [negotiable, setNegotiable] = useState(false);
  const [condition, setCondition] = useState('');
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [catAttrs, setCatAttrs] = useState<CatAttr[]>([]);
  const [province, setProvince] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [provinces, setProvinces] = useState<{ code: string; name: string }[]>([]);
  const [districts, setDistricts] = useState<{ id: string; name: string; province: string }[]>([]);
  const [published, setPublished] = useState<{ slug: string; review: boolean } | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const { user, loading: sessionLoading } = useSession();
  const photoLimit = usePhotoLimit(!!user);
  const [needsPhone, setNeedsPhone] = useState(false);
  const [shop, setShop] = useState<{ slug: string; displayName: string } | null>(null);
  const [shopChecked, setShopChecked] = useState(false);
  const [shopName, setShopName] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [pubError, setPubError] = useState<null | 'generic' | 'limit'>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const [aiNotes, setAiNotes] = useState('');
  const [aiState, setAiState] = useState<'idle' | 'loading' | 'error' | 'unconfigured'>('idle');
  const [photoAiState, setPhotoAiState] = useState<'idle' | 'loading' | 'error' | 'unconfigured'>(
    'idle',
  );
  const [voiceState, setVoiceState] = useState<'idle' | 'listening' | 'unsupported'>('idle');

  // Restore the local draft once, then keep it up to date as the seller types.
  useEffect(() => {
    const d = loadDraft();
    if (d) {
      setTitle(d.title);
      setCategory(d.category);
      setDescription(d.description);
      setPrice(d.price);
      setShopName(d.shopName);
      setPhotos(d.photos);
      setStep(d.step ?? 1);
      setProvince(d.province ?? '');
      setDistrictId(d.districtId ?? '');
      setCondition(d.condition ?? '');
      setNegotiable(d.negotiable ?? false);
      setPriceMode(d.priceMode ?? 'price');
      setAttrs(d.attrs ?? {});
    } else {
      // No draft: start from the last place this person posted from.
      try {
        const [prov = '', dist = ''] = (window.localStorage.getItem(LAST_PLACE) ?? '').split('|');
        setProvince(prov);
        setDistrictId(dist);
      } catch {
        /* storage unavailable */
      }
    }
    setDraftRestored(true);
  }, []);
  // Places, once; the fields of the chosen category, whenever it changes.
  useEffect(() => {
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
  useEffect(() => {
    if (!category) {
      setCatAttrs([]);
      return;
    }
    let live = true;
    void fetch(`/api/category-attributes/${category}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((d: CatAttr[]) => live && setCatAttrs(Array.isArray(d) ? d : []))
      .catch(() => live && setCatAttrs([]));
    return () => {
      live = false;
    };
  }, [category]);
  useEffect(() => {
    if (!draftRestored) return;
    const id = window.setTimeout(() => saveDraft(draft()), 400);
    return () => window.clearTimeout(id);
  }, [
    draftRestored,
    title,
    category,
    description,
    price,
    shopName,
    photos,
    step,
    province,
    districtId,
    condition,
    negotiable,
    priceMode,
    attrs,
  ]);
  function draft() {
    return {
      title,
      category,
      description,
      price,
      stock: '',
      plan: 'free' as const,
      shopName,
      photos,
      step,
      province,
      districtId,
      condition,
      negotiable,
      priceMode,
      attrs,
    };
  }

  // Draft title + description + category from the first uploaded photo (vision).
  async function analyzePhoto() {
    const image = photos[0];
    if (!image) return;
    setPhotoAiState('loading');
    try {
      const res = await fetch('/api/assistant/listing-photo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ image, notes: aiNotes.trim() || undefined }),
      });
      const data = (await res.json()) as {
        title?: string;
        description?: string;
        category?: string;
        configured?: boolean;
      };
      if (!res.ok) {
        setPhotoAiState('error');
        return;
      }
      if (!data.configured) {
        setPhotoAiState('unconfigured');
        return;
      }
      if (data.title) setTitle(data.title);
      if (data.description) setDescription(data.description);
      if (data.category && (CATEGORY_KEYS as readonly string[]).includes(data.category)) {
        setCategory(data.category);
      }
      setPhotoAiState('idle');
    } catch {
      setPhotoAiState('error');
    }
  }

  // Dictate the notes by voice (Web Speech API, Chrome/Edge). The transcript is
  // appended to the notes so the seller can then "write with AI" from speech.
  function startVoice() {
    type SR = {
      lang: string;
      interimResults: boolean;
      continuous: boolean;
      start: () => void;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
    };
    const w = window as unknown as {
      SpeechRecognition?: new () => SR;
      webkitSpeechRecognition?: new () => SR;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceState('unsupported');
      return;
    }
    const rec = new Ctor();
    rec.lang = 'pt-PT';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i]![0]!.transcript;
      setAiNotes((prev) => (prev ? `${prev} ${text}` : text).trim());
    };
    rec.onerror = () => setVoiceState('idle');
    rec.onend = () => setVoiceState('idle');
    setVoiceState('listening');
    rec.start();
  }

  async function generate() {
    if (aiNotes.trim().length < 3) return;
    setAiState('loading');
    try {
      const res = await fetch('/api/assistant/listing', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ category, details: aiNotes }),
      });
      const data = (await res.json()) as {
        title?: string;
        description?: string;
        configured?: boolean;
      };
      if (!res.ok) {
        setAiState('error');
        return;
      }
      if (!data.configured) {
        setAiState('unconfigured');
        return;
      }
      if (data.title) setTitle(data.title);
      if (data.description) setDescription(data.description);
      setAiState('idle');
    } catch {
      setAiState('error');
    }
  }

  // Does the signed-in seller already have a shop? If not, they name it here.
  useEffect(() => {
    if (sessionLoading) return;
    if (!user) {
      setShopChecked(true);
      return;
    }
    void fetch('/api/mine/shop', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { slug: string; displayName: string } | null) => setShop(d))
      .catch(() => setShop(null))
      .finally(() => setShopChecked(true));
  }, [user, sessionLoading]);

  const needsShopName = !!user && shopChecked && !shop;

  const priceNum = Number(price.replace(/[.\s]/g, '').replace(',', '.'));
  const priceValid =
    priceMode !== 'price' || (price.trim() !== '' && Number.isFinite(priceNum) && priceNum > 0);
  const needsPhotos = category !== 'servicos';
  // What each step needs before "Continuar" moves on.
  const stepValid = (n: number): boolean =>
    n === 1
      ? true
      : n === 2
        ? title.trim().length >= 3 && category !== ''
        : n === 3
          ? priceValid && districtId !== ''
          : !needsShopName || shopName.trim().length >= 2;
  const valid = stepValid(2) && stepValid(3) && stepValid(4);
  const setAttr = (k: string, v: string) =>
    setAttrs((prev) => {
      const out = { ...prev };
      if (v.trim() === '') delete out[k];
      else out[k] = v;
      return out;
    });
  const inProvince = districts.filter((d) => d.province === province);

  function next() {
    setSubmitted(true);
    if (!stepValid(step)) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setSubmitted(false);
    setStep((n) => Math.min(4, n + 1));
    window.scrollTo({ top: 0 });
  }
  function back() {
    setSubmitted(false);
    setStep((n) => Math.max(1, n - 1));
    window.scrollTo({ top: 0 });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setPubError(null);
    if (step < 4) {
      next();
      return;
    }
    if (!valid) {
      // Go back to the first step that still misses something.
      setStep(!stepValid(2) ? 2 : !stepValid(3) ? 3 : 4);
      return;
    }
    // Publishing needs an account. The draft is already saved on this device,
    // so sign-in brings the seller straight back to a filled-in form.
    if (!user) {
      saveDraft(draft());
      window.location.href = `/entrar?next=${encodeURIComponent('/vender/novo')}`;
      return;
    }
    // Buyers reach sellers by phone: an account opened with Google/Facebook
    // confirms a number first. The form stays filled in meanwhile (AUTH-10).
    if (!user.phoneVerified) {
      saveDraft(draft());
      setNeedsPhone(true);
      document.getElementById('confirmar-numero')?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    setPublishing(true);
    try {
      const res = await fetch('/api/listings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          category,
          description: description.trim(),
          priceCents: priceMode === 'price' ? Math.round(priceNum * 100) : 0,
          stock: 1,
          photos,
          districtId,
          attributes: {
            ...attrs,
            ...(condition ? { Estado: condition } : {}),
            ...(priceMode === 'price' && negotiable ? { Negociável: 'Sim' } : {}),
            ...(priceMode === 'agree' ? { Preço: 'A combinar' } : {}),
            ...(priceMode === 'free' ? { Preço: 'Grátis' } : {}),
          },
          ...(needsShopName && shopName.trim() ? { shopName: shopName.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        slug?: string;
        status?: string;
      };
      if (res.status === 401) {
        window.location.href = `/entrar?next=${encodeURIComponent('/vender/novo')}`;
        return;
      }
      if (res.status === 429) {
        setPubError('limit');
        return;
      }
      if (!res.ok || !data.slug) {
        setPubError('generic');
        return;
      }
      clearDraft();
      try {
        window.localStorage.setItem(LAST_PLACE, `${province}|${districtId}`);
      } catch {
        /* storage unavailable */
      }
      // AI-09: a listing the checks hold waits for the team before it shows.
      setPublished({ slug: data.slug, review: data.status === 'pending_review' });
      window.scrollTo({ top: 0 });
    } catch {
      setPubError('generic');
    } finally {
      setPublishing(false);
    }
  }

  const previewPrice =
    priceMode === 'free'
      ? t.price_free
      : priceMode === 'agree'
        ? t.price_agree
        : price.trim() !== '' && priceValid
          ? formatPrice(fromMeticais(priceNum))
          : null;
  const placeName = districts.find((d) => d.id === districtId)?.name ?? '';

  if (published) {
    const url = `${window.location.origin}/produto/${published.slug}`;
    const share = `https://wa.me/?text=${encodeURIComponent(`${title} — ${previewPrice ?? ''}\n${url}`)}`;
    return (
      <section className="newlisting newlisting--done">
        <h1 className="section__title">{published.review ? t.done_review_title : t.done_title}</h1>
        <p className="account__muted">{published.review ? t.done_review_body : t.done_body}</p>
        {published.review ? (
          <a className="btn btn--ghost" href="/vender">
            {t.done_review_mine}
          </a>
        ) : null}
        {published.review ? null : (
          <>
            <a className="btn contactbtn contactbtn--wa newlisting__share" href={share}>
              {t.done_share}
            </a>
            <a
              className="btn btn--ghost"
              href={`/api/share/${published.slug}.png`}
              download={`nhonga-${published.slug}.png`}
              target="_blank"
              rel="noopener"
            >
              {t.done_status}
            </a>
            <a className="btn btn--ghost" href={`/produto/${published.slug}`}>
              {t.done_view}
            </a>
          </>
        )}
        <p className="newlisting__boost">
          {t.done_boost} <a href="/vender/planos">{t.done_boost_link}</a>
        </p>
      </section>
    );
  }

  return (
    <section className="newlisting">
      {user && needsPhone && !user.phoneVerified ? (
        <div id="confirmar-numero">
          <PhoneConfirm onDone={() => setNeedsPhone(false)} />
        </div>
      ) : null}
      <a className="pdp__back" href="/vender">
        <IconChevronLeft /> {t.back_dash}
      </a>

      <h1 className="section__title">{t.new_title}</h1>
      <p className="newlisting__step" aria-live="polite">
        {t.step_of.replace('{n}', String(step))} · <strong>{STEP_NAMES[step - 1]}</strong>
      </p>
      <div className="newlisting__bar" aria-hidden="true">
        <span style={{ width: `${step * 25}%` }} />
      </div>

      <div className="newlisting__grid">
        <form className="card" onSubmit={onSubmit} noValidate>
          {step === 1 ? (
            <>
              <div className="field">
                <span className="field__label">{t.s1_label}</span>
                <PhotoUpload
                  photos={photos}
                  onChange={setPhotos}
                  max={photoLimit}
                  labels={{
                    add: t.f_photos_add,
                    hint: t.f_photos_hint,
                    cover: t.f_photos_cover,
                    makeCover: t.f_photos_makecover,
                    remove: t.f_photos_remove,
                    count: (n, m) =>
                      t.f_photos_count.replace('{n}', String(n)).replace('{max}', String(m)),
                  }}
                />
              </div>

              <p className="field__hint">{needsPhotos ? t.s1_hint : t.s1_optional}</p>
              {/* Computers only (CSS): the pictures are usually on the phone. */}
              <div className="tophone">
                <img src="/api/qr/vender" alt="" width={112} height={112} loading="lazy" />
                <p>{t.s1_phone}</p>
              </div>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <label className="field">
                <span className="field__label">
                  {t.f_title} <span aria-hidden="true">*</span>
                </span>
                <input
                  className="field__input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t.f_title_ph}
                  aria-invalid={submitted && title.trim() === ''}
                />
              </label>

              <label className="field">
                <span className="field__label">
                  {t.f_category} <span aria-hidden="true">*</span>
                </span>
                <select
                  className="field__input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  aria-invalid={submitted && category === ''}
                >
                  <option value="">{t.f_category_ph}</option>
                  {CATEGORY_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {cats[k]}
                    </option>
                  ))}
                </select>
              </label>

              {catAttrs.map((a) => (
                <label className="field" key={a.key}>
                  <span className="field__label">{a.label}</span>
                  {a.dataType === 'enum' && a.options ? (
                    <select
                      className="field__input"
                      value={attrs[a.key] ?? ''}
                      onChange={(e) => setAttr(a.key, e.target.value)}
                    >
                      <option value="">{t.attr_choose}</option>
                      {a.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : a.dataType === 'boolean' ? (
                    <select
                      className="field__input"
                      value={attrs[a.key] ?? ''}
                      onChange={(e) => setAttr(a.key, e.target.value)}
                    >
                      <option value="">{t.attr_choose}</option>
                      <option value="Sim">{t.yes}</option>
                      <option value="Não">{t.no}</option>
                    </select>
                  ) : (
                    <input
                      className="field__input"
                      value={attrs[a.key] ?? ''}
                      onChange={(e) => setAttr(a.key, e.target.value)}
                      inputMode={a.dataType === 'number' || a.key === 'imei' ? 'numeric' : 'text'}
                    />
                  )}
                  {a.key === 'imei' ? (
                    <span className="field__hint">
                      {attrs['imei'] && !isImei(attrs['imei']) ? t.imei_bad : t.imei_hint}
                    </span>
                  ) : null}
                </label>
              ))}
              {category !== 'servicos' && category !== 'imoveis' ? (
                <label className="field">
                  <span className="field__label">{t.f_condition}</span>
                  <select
                    className="field__input"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                  >
                    <option value="">{t.attr_choose}</option>
                    <option value="Novo">{t.cond_new}</option>
                    <option value="Usado como novo">{t.cond_like_new}</option>
                    <option value="Usado">{t.cond_used}</option>
                  </select>
                </label>
              ) : null}
              <label className="field">
                <span className="field__label">{t.f_description}</span>
                <textarea
                  className="field__input newlisting__textarea"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t.f_description_ph}
                  rows={4}
                />
              </label>

              <details className="newlisting__ai">
                <summary>
                  <IconSparkle width={16} height={16} /> {t.ai_title}
                </summary>
                <div className="aihelper">
                  <div className="aihelper__head">
                    <IconSparkle width={18} height={18} />
                    <strong>{t.ai_title}</strong>
                  </div>
                  <p className="aihelper__hint">{t.ai_hint}</p>
                  <div className="aihelper__inputwrap">
                    <textarea
                      className="field__input"
                      rows={2}
                      value={aiNotes}
                      onChange={(e) => setAiNotes(e.target.value)}
                      placeholder={t.ai_ph}
                    />
                    <button
                      type="button"
                      className={`aihelper__mic ${voiceState === 'listening' ? 'is-on' : ''}`}
                      onClick={startVoice}
                      disabled={voiceState === 'listening'}
                      aria-label={t.voice}
                      title={t.voice}
                    >
                      <IconMic width={18} height={18} />
                    </button>
                  </div>
                  {voiceState === 'listening' ? (
                    <p className="aihelper__note" role="status">
                      {t.voice_listening}
                    </p>
                  ) : null}
                  {voiceState === 'unsupported' ? (
                    <p className="aihelper__note" role="status">
                      {t.voice_unsupported}
                    </p>
                  ) : null}
                  <div className="aihelper__actions">
                    <button
                      type="button"
                      className="btn btn--ghost aihelper__btn"
                      onClick={generate}
                      disabled={aiState === 'loading' || aiNotes.trim().length < 3}
                    >
                      <IconSparkle width={16} height={16} />
                      {aiState === 'loading' ? t.ai_loading : t.ai_generate}
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost aihelper__btn"
                      onClick={analyzePhoto}
                      disabled={photoAiState === 'loading' || photos.length === 0}
                    >
                      <IconCamera width={16} height={16} />
                      {photoAiState === 'loading' ? t.ai_photo_loading : t.ai_photo}
                    </button>
                  </div>
                  {photos.length === 0 ? (
                    <p className="aihelper__note" role="status">
                      {t.ai_photo_hint}
                    </p>
                  ) : null}
                  {aiState === 'unconfigured' || photoAiState === 'unconfigured' ? (
                    <p className="aihelper__note" role="status">
                      {t.ai_unconfigured}
                    </p>
                  ) : null}
                  {aiState === 'error' || photoAiState === 'error' ? (
                    <p className="aihelper__note aihelper__note--err" role="alert">
                      {t.ai_error}
                    </p>
                  ) : null}
                </div>
              </details>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <fieldset className="field newlisting__pricemode">
                <legend className="field__label">{t.f_price_mode}</legend>
                {(
                  [
                    ['price', t.price_fixed],
                    ['agree', t.price_agree],
                    ['free', t.price_free],
                  ] as const
                ).map(([id, label]) => (
                  <label key={id} className={`planpick__opt ${priceMode === id ? 'is-on' : ''}`}>
                    <input
                      type="radio"
                      name="priceMode"
                      checked={priceMode === id}
                      onChange={() => setPriceMode(id)}
                    />
                    <span className="planpick__name">{label}</span>
                  </label>
                ))}
              </fieldset>
              {priceMode === 'price' ? (
                <>
                  <label className="field">
                    <span className="field__label">
                      {t.f_price} <span aria-hidden="true">*</span>
                    </span>
                    <input
                      className="field__input"
                      value={price}
                      onChange={(e) => setPrice(groupThousands(e.target.value))}
                      placeholder="8.500"
                      inputMode="numeric"
                      aria-invalid={submitted && !priceValid}
                    />
                  </label>
                  <PriceHint
                    category={category}
                    title={title}
                    onUse={(cents) => setPrice(groupThousands(String(Math.round(cents / 100))))}
                    t={{ hint: t.price_hint, use: t.price_hint_use }}
                  />
                  <label className="newlisting__check">
                    <input
                      type="checkbox"
                      checked={negotiable}
                      onChange={(e) => setNegotiable(e.target.checked)}
                    />
                    <span>{t.f_negotiable}</span>
                  </label>
                </>
              ) : null}
              <label className="field">
                <span className="field__label">
                  {t.f_province} <span aria-hidden="true">*</span>
                </span>
                <select
                  className="field__input"
                  value={province}
                  onChange={(e) => {
                    setProvince(e.target.value);
                    setDistrictId('');
                  }}
                  aria-invalid={submitted && province === ''}
                >
                  <option value="">{t.attr_choose}</option>
                  {provinces.map((pr) => (
                    <option key={pr.code} value={pr.code}>
                      {pr.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field__label">
                  {t.f_district} <span aria-hidden="true">*</span>
                </span>
                <select
                  className="field__input"
                  value={districtId}
                  onChange={(e) => setDistrictId(e.target.value)}
                  disabled={province === ''}
                  aria-invalid={submitted && districtId === ''}
                >
                  <option value="">{t.attr_choose}</option>
                  {inProvince.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span className="field__label">{t.f_bairro}</span>
                <input
                  className="field__input"
                  value={attrs['Bairro'] ?? ''}
                  onChange={(e) => setAttr('Bairro', e.target.value)}
                  placeholder={t.f_bairro_ph}
                />
              </label>
            </>
          ) : null}

          {step === 4 ? (
            <>
              {/* Seller identity: name the shop on the first listing (onboarding). */}
              {shopChecked ? (
                needsShopName ? (
                  <label className="field">
                    <span className="field__label">{t.shop_label}</span>
                    <input
                      className="field__input"
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      placeholder={t.shop_name_ph}
                      aria-invalid={submitted && shopName.trim().length < 2}
                    />
                    <span className="field__hint">{t.shop_hint}</span>
                  </label>
                ) : (
                  <p className="newlisting__as" role="note">
                    {user && shop ? (
                      <>
                        {t.publishing_as} <strong>{shop.displayName}</strong>
                      </>
                    ) : (
                      <>
                        {t.login_note}{' '}
                        <a href={`/entrar?next=${encodeURIComponent('/vender/novo')}`}>
                          {t.shop_login}
                        </a>
                      </>
                    )}
                  </p>
                )
              ) : null}

              <p className="newlisting__summary">
                <strong>{title}</strong>
                <br />
                {previewPrice}
                {negotiable && priceMode === 'price' ? ` · ${t.f_negotiable_tag}` : ''}
                {placeName ? ` · ${placeName}` : ''}
              </p>
              <p className="field__hint">{t.contact_note}</p>
            </>
          ) : null}

          <div className="newlisting__nav">
            {step > 1 ? (
              <button type="button" className="btn btn--ghost" onClick={back}>
                {t.step_back}
              </button>
            ) : null}
            {/* Keys keep React from turning the Continue node into the submit
                button mid-click, which would publish on "Continuar". */}
            {step < 4 ? (
              <button key="next" type="button" className="btn btn--primary" onClick={next}>
                {step === 1 && photos.length === 0 && !needsPhotos ? t.step_skip : t.step_next}
              </button>
            ) : (
              <button key="publish" type="submit" className="btn btn--cta" disabled={publishing}>
                {publishing ? t.publishing : t.publish_free}
              </button>
            )}
          </div>
          {submitted && !stepValid(step) ? (
            <p className="field__error" role="alert">
              {step === 2 ? t.required_2 : step === 3 ? t.required_3 : t.required}
            </p>
          ) : null}
          {pubError ? (
            <p className="field__error" role="alert">
              {pubError === 'limit' ? t.publish_limit : t.publish_error}
            </p>
          ) : null}
        </form>
        {/* Live preview */}
        <aside className="newlisting__preview" aria-label={t.preview_title}>
          <h2 className="card__title">{t.preview_title}</h2>
          {title.trim() === '' && !previewPrice && photos.length === 0 ? (
            <p className="account__muted">{t.preview_empty}</p>
          ) : (
            <div className="card preview-card">
              <div className="card__media">
                {photos[0] ? (
                  <img src={photos[0]} alt="" className="preview-card__cover" />
                ) : (
                  <span className="preview-card__ph" aria-hidden="true">
                    <IconBox />
                  </span>
                )}
              </div>
              <div className="card__body">
                <span className="card__title">{title || t.f_title_ph}</span>
                {previewPrice ? <span className="price__now">{previewPrice}</span> : null}
                {category ? (
                  <span className="card__vendor">
                    {cats[category as (typeof CATEGORY_KEYS)[number]]}
                  </span>
                ) : null}
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
