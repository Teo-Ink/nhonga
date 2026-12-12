'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { IconChevronLeft } from '../../../components/icons';
import { useSession } from '../../../components/auth/SessionProvider';
import { useDict } from '../../../components/i18n/DictProvider';
import { PhoneConfirm } from '../../../components/auth/PhoneConfirm';
import { DataSaverToggle } from '../../../components/pwa/DataSaverToggle';
import { VerificationCard, type Verification } from '../../../components/account/VerificationCard';

interface Me {
  displayName: string;
  email: string | null;
  phoneE164: string | null;
}
interface Shop {
  slug: string;
  displayName: string;
  districtId: string | null;
  whatsapp: string | null;
  contactPhone: string | null;
  showWhatsapp: boolean;
  showPhone: boolean;
  verification: Verification;
}
interface District {
  id: string;
  name: string;
  province: string;
}
type Note = { ok: boolean; text: string } | null;

/** 258841234567 → "84 123 4567", the way people write it. */
function localNumber(digits: string | null): string {
  const d = (digits ?? '').replace(/^\+?258/, '');
  return d.length === 9 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5)}` : d;
}

async function patch(url: string, body: unknown): Promise<{ ok: boolean; message: string | null }> {
  try {
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true, message: null };
    const data = (await res.json().catch(() => null)) as {
      message?: string;
      detail?: string;
    } | null;
    return { ok: false, message: data?.detail ?? data?.message ?? null };
  } catch {
    return { ok: false, message: null };
  }
}

// Edit profile (ACC-01). Everyone edits their name and e-mail; a seller also
// edits the shop's name, place and contact numbers. Each card saves on its own,
// so a mistake in one does not hold back the other.
export default function ProfilePage() {
  const d = useDict();
  const t = d.profile;
  const { user, loading: sessionLoading, refresh } = useSession();

  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [me, setMe] = useState<Me>({ displayName: '', email: null, phoneE164: null });
  const [shop, setShop] = useState<Shop | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [shopName, setShopName] = useState('');
  const [province, setProvince] = useState('');
  const [districtId, setDistrictId] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [phone, setPhone] = useState('');
  const [showWhatsapp, setShowWhatsapp] = useState(true);
  const [showPhone, setShowPhone] = useState(true);
  const [provinces, setProvinces] = useState<{ code: string; name: string }[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [busy, setBusy] = useState<'me' | 'shop' | null>(null);
  const [meNote, setMeNote] = useState<Note>(null);
  const [shopNote, setShopNote] = useState<Note>(null);
  const [changingPhone, setChangingPhone] = useState(false);
  const [phoneNote, setPhoneNote] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const res = await fetch('/api/profile', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const p = (await res.json()) as { user: Me; shop: Shop | null };
      setMe(p.user);
      setName(p.user.displayName);
      setEmail(p.user.email ?? '');
      setShop(p.shop);
      if (p.shop) {
        setShopName(p.shop.displayName);
        setDistrictId(p.shop.districtId ?? '');
        setWhatsapp(localNumber(p.shop.whatsapp));
        setPhone(localNumber(p.shop.contactPhone));
        setShowWhatsapp(p.shop.showWhatsapp);
        setShowPhone(p.shop.showPhone);
      }
      setState('ready');
    } catch {
      setState('failed');
    }
  }, []);

  useEffect(() => {
    if (sessionLoading || !user) return;
    void load();
    void fetch('/api/provinces')
      .then((r) => r.json())
      .then((x: { code: string; name: string }[]) => setProvinces(Array.isArray(x) ? x : []))
      .catch(() => setProvinces([]));
    void fetch('/api/districts')
      .then((r) => r.json())
      .then((x: District[]) => setDistricts(Array.isArray(x) ? x : []))
      .catch(() => setDistricts([]));
  }, [sessionLoading, user, load]);

  // The province select follows the shop's district once both lists are in.
  useEffect(() => {
    if (province !== '' || districtId === '') return;
    const cur = districts.find((x) => x.id === districtId);
    if (cur) setProvince(cur.province);
  }, [districts, districtId, province]);

  async function saveMe(e: FormEvent) {
    e.preventDefault();
    setBusy('me');
    setMeNote(null);
    const r = await patch('/api/profile/me', { displayName: name, email });
    setBusy(null);
    setMeNote({ ok: r.ok, text: r.ok ? t.saved : (r.message ?? t.save_failed) });
    if (r.ok) void refresh();
  }

  async function saveShop(e: FormEvent) {
    e.preventDefault();
    setBusy('shop');
    setShopNote(null);
    const r = await patch('/api/profile/shop', {
      displayName: shopName,
      ...(districtId ? { districtId } : {}),
      whatsapp,
      contactPhone: phone,
      showWhatsapp,
      showPhone,
    });
    setBusy(null);
    setShopNote({ ok: r.ok, text: r.ok ? t.saved : (r.message ?? t.save_failed) });
    if (r.ok) void refresh();
  }

  if (sessionLoading) {
    return (
      <section className="profile">
        <p role="status">{d.common.loading}</p>
      </section>
    );
  }
  if (!user) {
    return (
      <section className="profile">
        <h1 className="section__title">{t.title}</h1>
        <div className="card profile__card">
          <p>{t.signin}</p>
          <a className="btn btn--cta" href="/entrar?next=/conta/perfil">
            {t.signin_btn}
          </a>
        </div>
      </section>
    );
  }

  const inProvince = districts.filter((x) => x.province === province);

  return (
    <section className="profile">
      <a className="pdp__back" href="/conta">
        <IconChevronLeft /> {t.back}
      </a>
      <h1 className="section__title">{t.title}</h1>

      {state === 'loading' ? <p role="status">{d.common.loading}</p> : null}
      {state === 'failed' ? (
        <div className="card profile__card" role="alert">
          <p>{t.load_failed}</p>
          <button type="button" className="btn btn--ghost" onClick={() => void load()}>
            {t.retry}
          </button>
        </div>
      ) : null}

      {state === 'ready' ? (
        <>
          <form className="card profile__card" onSubmit={(e) => void saveMe(e)}>
            <h2 className="card__title">{t.me_title}</h2>
            <p className="profile__hint">{t.me_hint}</p>
            <label className="field">
              <span className="field__label">{t.name}</span>
              <input
                className="field__input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                minLength={2}
                required
                autoComplete="name"
              />
            </label>
            <label className="field">
              <span className="field__label">{t.email}</span>
              <input
                className="field__input"
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={120}
                autoComplete="email"
              />
              <span className="field__hint">{t.email_hint}</span>
            </label>
            <div className="field">
              <label className="field__label" htmlFor="perfil-telefone">
                {t.phone}
              </label>
              <div className="profile__phone">
                <input
                  id="perfil-telefone"
                  className="field__input"
                  value={me.phoneE164 ?? t.phone_none}
                  readOnly
                  aria-readonly="true"
                />
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    setPhoneNote(false);
                    setChangingPhone((v) => !v);
                  }}
                  aria-expanded={changingPhone}
                >
                  {changingPhone ? t.phone_cancel : me.phoneE164 ? t.phone_change : t.phone_add}
                </button>
              </div>
              <span className="field__hint">{t.phone_hint}</span>
              {phoneNote ? (
                <span className="profile__ok" role="status">
                  {t.phone_changed}
                </span>
              ) : null}
            </div>
            <div className="profile__actions">
              <button type="submit" className="btn btn--cta" disabled={busy !== null}>
                {busy === 'me' ? t.saving : t.save}
              </button>
              {meNote ? (
                <span
                  className={meNote.ok ? 'profile__ok' : 'profile__bad'}
                  role={meNote.ok ? 'status' : 'alert'}
                >
                  {meNote.text}
                </span>
              ) : null}
            </div>
          </form>

          {changingPhone ? (
            <div className="profile__phonecard">
              <PhoneConfirm
                {...(me.phoneE164
                  ? { title: t.phone_change_title, body: t.phone_change_body }
                  : {})}
                onDone={() => {
                  setChangingPhone(false);
                  setPhoneNote(true);
                  void load();
                }}
              />
            </div>
          ) : null}

          {shop ? (
            <form className="card profile__card" onSubmit={(e) => void saveShop(e)}>
              <h2 className="card__title">{t.shop_title}</h2>
              <p className="profile__hint">{t.shop_hint}</p>
              <label className="field">
                <span className="field__label">{t.shop_name}</span>
                <input
                  className="field__input"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  maxLength={80}
                  minLength={2}
                  required
                />
              </label>
              <div className="field">
                <span className="field__label">{t.shop_link}</span>
                <a className="profile__link" href={`/loja/${shop.slug}`}>
                  /loja/{shop.slug}
                </a>
                <span className="field__hint">{t.shop_link_hint}</span>
              </div>
              <div className="profile__two">
                <label className="field">
                  <span className="field__label">{t.province}</span>
                  <select
                    className="field__input"
                    value={province}
                    onChange={(e) => {
                      setProvince(e.target.value);
                      setDistrictId('');
                    }}
                  >
                    <option value="">{t.choose}</option>
                    {provinces.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field__label">{t.district}</span>
                  <select
                    className="field__input"
                    value={districtId}
                    onChange={(e) => setDistrictId(e.target.value)}
                    disabled={province === ''}
                  >
                    <option value="">{t.choose}</option>
                    {inProvince.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="profile__two">
                <label className="field">
                  <span className="field__label">{t.whatsapp}</span>
                  <input
                    className="field__input"
                    type="tel"
                    inputMode="tel"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    maxLength={24}
                    placeholder="84 123 4567"
                  />
                </label>
                <label className="field">
                  <span className="field__label">{t.contact_phone}</span>
                  <input
                    className="field__input"
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={24}
                    placeholder="84 123 4567"
                  />
                </label>
              </div>
              <p className="field__hint">{t.number_hint}</p>
              <label className="profile__check">
                <input
                  type="checkbox"
                  checked={showWhatsapp}
                  onChange={(e) => setShowWhatsapp(e.target.checked)}
                />
                <span>{t.show_whatsapp}</span>
              </label>
              <label className="profile__check">
                <input
                  type="checkbox"
                  checked={showPhone}
                  onChange={(e) => setShowPhone(e.target.checked)}
                />
                <span>{t.show_phone}</span>
              </label>
              <div className="profile__actions">
                <button type="submit" className="btn btn--cta" disabled={busy !== null}>
                  {busy === 'shop' ? t.saving : t.save}
                </button>
                {shopNote ? (
                  <span
                    className={shopNote.ok ? 'profile__ok' : 'profile__bad'}
                    role={shopNote.ok ? 'status' : 'alert'}
                  >
                    {shopNote.text}
                  </span>
                ) : null}
              </div>
            </form>
          ) : null}
          {shop ? <VerificationCard initial={shop.verification} t={t} /> : null}
          <div className="card profile__card">
            <h2 className="card__title">{t.data_title}</h2>
            <p className="profile__hint">{t.data_body}</p>
            <DataSaverToggle label={t.data_title} />
          </div>
          {!shop ? (
            <div className="card profile__card">
              <h2 className="card__title">{t.no_shop_title}</h2>
              <p className="profile__hint">{t.no_shop_body}</p>
              <a className="btn btn--ghost" href="/vender/novo">
                {t.no_shop_btn}
              </a>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
