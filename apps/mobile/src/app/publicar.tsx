import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ExpoLinking from 'expo-linking';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { isImei } from '@/lib/imei';
import { NotifyAsk } from '@/components/NotifyAsk';
import { SignInInline } from '@/components/SignInInline';
import {
  categoryFields,
  clearToken,
  createListing,
  formatMZN,
  listDistricts,
  listProvinces,
  me,
  myShop,
  type AuthUser,
  type CategoryField,
  type District,
  type Province,
} from '@/lib/api';
import {
  clearSavedListing,
  loadSavedListing,
  saveDraftPhotos,
  saveDraftText,
} from '@/lib/listing-draft';
import {
  CONDITIONS,
  EMPTY_DRAFT,
  LAST_STEP,
  MAX_PHOTOS,
  SELL_CATEGORIES,
  STEP_NAMES,
  buildListing,
  firstInvalidStep,
  groupThousands,
  hasCondition,
  keepPlace,
  needsPhotos,
  parsePrice,
  photosFit,
  publishProblem,
  stepProblem,
  stepValid,
  withAttr,
  type ListingDraft,
  type PriceMode,
} from '@/lib/listing-form';
import {
  photoProblemText,
  pickFromGallery,
  recoverPendingPhotos,
  takePhoto,
} from '@/lib/listing-photos';
import { usePlace } from '@/lib/place';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';
import { PriceHintNote } from '@/components/PriceHintNote';

// "Publicar anúncio" on the phone (APP-01): the website's four steps (UX-16)
// with the phone's camera and gallery. Photos, what it is, price and place,
// then contact and publish. The unfinished listing is kept on the phone, and
// sign-in is asked only at the end, inside the form. The rules live in
// lib/listing-form.ts; this file holds the state and draws the steps.

const PRICE_MODES = (): readonly { mode: PriceMode; label: string }[] => [
  { mode: 'price', label: t('Indicar preço') },
  { mode: 'agree', label: t('A combinar') },
  { mode: 'free', label: t('Grátis') },
];

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
    >
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export default function PublishScreen() {
  const router = useRouter();
  const { place } = usePlace();
  const scroll = useRef<ScrollViewInstance>(null);
  // Room for Android's navigation bar below the last button.
  const insets = useSafeAreaInsets();
  const bottomPad = { paddingBottom: space.xl * 2 + insets.bottom };

  const [draft, setDraft] = useState<ListingDraft>(EMPTY_DRAFT);
  const [photos, setPhotos] = useState<string[]>([]);
  const [step, setStep] = useState(1);
  const [loaded, setLoaded] = useState(false);
  const [tried, setTried] = useState(false);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [shop, setShop] = useState<{ slug: string; displayName: string } | null>(null);
  const [shopChecked, setShopChecked] = useState(false);

  const [provinces, setProvinces] = useState<Province[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [placesFailed, setPlacesFailed] = useState(false);
  const [fields, setFields] = useState<{ category: string; list: CategoryField[] }>({
    category: '',
    list: [],
  });

  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoNote, setPhotoNote] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [problem, setProblem] = useState('');
  const [published, setPublished] = useState<{
    slug: string;
    title: string;
    review: boolean;
  } | null>(null);

  const set = (patch: Partial<ListingDraft>) => setDraft((d) => ({ ...d, ...patch }));

  // The unfinished listing, and a photo that was being taken when Android
  // closed the app.
  useEffect(() => {
    let active = true;
    void (async () => {
      const saved = await loadSavedListing();
      const pending = await recoverPendingPhotos(MAX_PHOTOS - saved.photos.length);
      if (!active) return;
      if (saved.draft) {
        setDraft(saved.draft);
        setStep(saved.step);
      }
      setPhotos(
        [...saved.photos, ...pending.photos].filter((_, i, all) => photosFit(all.slice(0, i + 1))),
      );
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const fetchPlaces = useCallback(
    () =>
      Promise.all([listProvinces(), listDistricts()])
        .then(([p, d]) => {
          setProvinces(p);
          setDistricts(d);
          setPlacesFailed(false);
        })
        .catch(() => setPlacesFailed(true)),
    [],
  );
  useEffect(() => {
    void fetchPlaces();
  }, [fetchPlaces]);

  // Who is signed in: asked again whenever the screen comes back into view.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      me()
        .then((r) => {
          if (active) setUser(r.user);
        })
        .catch(() => {
          /* offline: publishing will say so */
        })
        .finally(() => {
          if (active) setSessionChecked(true);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  // A first-time seller names the shop on the last step.
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    myShop()
      .then((s) => {
        if (active) setShop(s);
      })
      .catch(() => {
        /* the name is asked; the server ignores it when a shop exists */
      })
      .finally(() => {
        if (active) setShopChecked(true);
      });
    return () => {
      active = false;
    };
  }, [userId]);
  const needsShopName = !!user && shopChecked && !shop;

  // The extra questions of the chosen category (make, year, rooms…).
  const category = draft.category;
  useEffect(() => {
    if (!category) return;
    let active = true;
    categoryFields(category)
      .then((list) => {
        if (active) setFields({ category, list });
      })
      .catch(() => {
        if (active) setFields({ category, list: [] });
      });
    return () => {
      active = false;
    };
  }, [category]);
  const shownFields = fields.category === category ? fields.list : [];

  // Keep the unfinished listing on the phone.
  useEffect(() => {
    if (!loaded || published) return;
    const t = setTimeout(() => void saveDraftText(draft, step), 400);
    return () => clearTimeout(t);
  }, [draft, step, loaded, published]);
  useEffect(() => {
    if (!loaded || published) return;
    void saveDraftPhotos(photos);
  }, [photos, loaded, published]);

  const district = districts.find((d) => d.id === draft.districtId);
  const province = draft.province || district?.province || place?.code || '';
  const inProvince = districts.filter((d) => d.province === province);

  function goTo(n: number, keepProblems = false) {
    setTried(keepProblems);
    setProblem('');
    setStep(Math.min(LAST_STEP, Math.max(1, n)));
    scroll.current?.scrollTo({ y: 0, animated: false });
  }
  function next() {
    if (!stepValid(step, draft, needsShopName)) {
      setTried(true);
      return;
    }
    goTo(step + 1);
  }

  async function addPhotos(from: 'gallery' | 'camera') {
    const room = MAX_PHOTOS - photos.length;
    if (photoBusy || room <= 0) return;
    setPhotoNote('');
    setPhotoBusy(true);
    // The camera can make Android close the app: write the text down first.
    void saveDraftText(draft, step);
    const r = from === 'gallery' ? await pickFromGallery(room) : await takePhoto();
    setPhotoBusy(false);
    const nextPhotos = [...photos];
    let left = false;
    for (const p of r.photos) {
      if (nextPhotos.length < MAX_PHOTOS && photosFit([...nextPhotos, p])) nextPhotos.push(p);
      else left = true;
    }
    if (nextPhotos.length !== photos.length) setPhotos(nextPhotos);
    if (left)
      setPhotoNote(t('Nem todas as fotos couberam. Um anúncio leva até {n}.', { n: MAX_PHOTOS }));
    else if (r.problem) setPhotoNote(photoProblemText(r.problem));
  }
  const removePhoto = (i: number) => setPhotos((all) => all.filter((_, n) => n !== i));
  const makeCover = (i: number) => setPhotos((all) => [all[i]!, ...all.filter((_, n) => n !== i)]);

  async function publish() {
    if (publishing) return;
    setProblem('');
    const missing = firstInvalidStep(draft, needsShopName);
    if (missing !== null) {
      goTo(missing, true);
      return;
    }
    setPublishing(true);
    const r = await createListing(buildListing(draft, photos, needsShopName));
    setPublishing(false);
    if (r.ok) {
      clearSavedListing();
      setPublished({ slug: r.slug, title: draft.title.trim(), review: r.review });
      scroll.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    const p = publishProblem(r.status, r.code, r.message);
    if (p.kind === 'signin') {
      // The session ended: the sign-in box takes the button's place.
      await clearToken();
      setUser(null);
    }
    setProblem(p.text);
  }

  function startAnother() {
    setDraft(EMPTY_DRAFT);
    setPhotos([]);
    setTried(false);
    setProblem('');
    setStep(1);
    setPublished(null);
  }

  async function sharePublished() {
    if (!published) return;
    const url = ExpoLinking.createURL(`/produto/${published.slug}`);
    try {
      await Share.share({
        message: `${published.title} · Nhonga\n${url}`,
        url,
        title: published.title,
      });
    } catch {
      /* cancelled */
    }
  }

  const priceLabel =
    draft.priceMode === 'free'
      ? t('Grátis')
      : draft.priceMode === 'agree'
        ? 'A combinar'
        : Number.isFinite(parsePrice(draft.price)) && parsePrice(draft.price) > 0
          ? formatMZN(Math.round(parsePrice(draft.price) * 100))
          : '';
  const categoryLabel = t(SELL_CATEGORIES.find((c) => c.slug === category)?.label ?? '');
  const stepError = tried ? stepProblem(step, draft, needsShopName) : '';

  if (!loaded) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: t('Publicar anúncio') }} />
        <ActivityIndicator color={brand.primary} />
      </View>
    );
  }

  if (published) {
    return (
      <ScrollView ref={scroll} contentContainerStyle={[styles.done, bottomPad]}>
        <Stack.Screen
          options={{ title: published.review ? t('Anúncio em revisão') : t('Anúncio publicado') }}
        />
        <Ionicons
          name={published.review ? 'time-outline' : 'checkmark-circle'}
          size={56}
          color={brand.primary}
        />
        <Text style={styles.doneTitle} accessibilityRole="header">
          {published.review ? t('O seu anúncio está em revisão') : t('Já está à venda!')}
        </Text>
        <Text style={styles.doneBody}>
          {published.review
            ? t(
                'Por segurança, a equipa do Nhonga vai vê-lo antes de ficar visível, normalmente no mesmo dia. Avisamos quando for publicado.',
              )
            : t('Partilhe com os seus contactos.')}
        </Text>
        {published.review ? null : (
          <>
            <Pressable style={styles.cta} onPress={sharePublished} accessibilityRole="button">
              <Text style={styles.ctaText}>{t('Partilhar')}</Text>
            </Pressable>
            <Pressable
              style={styles.ghost}
              accessibilityRole="button"
              onPress={() =>
                router.replace({ pathname: '/produto/[slug]', params: { slug: published.slug } })
              }
            >
              <Text style={styles.ghostText}>{t('Ver anúncio')}</Text>
            </Pressable>
          </>
        )}
        <NotifyAsk
          question={
            published.review
              ? t('Avisamos quando o anúncio estiver no ar?')
              : t('Avisamos quando alguém perguntar por este artigo?')
          }
        />
        <Pressable style={styles.ghost} onPress={startAnother} accessibilityRole="button">
          <Text style={styles.ghostText}>{t('Publicar outro')}</Text>
        </Pressable>
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      <Stack.Screen options={{ title: t('Publicar anúncio') }} />
      <ScrollView
        ref={scroll}
        contentContainerStyle={[styles.page, bottomPad]}
        keyboardShouldPersistTaps="handled"
      >
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={t('Passo {step} de {total}: {name}', {
            step,
            total: LAST_STEP,
            name: t(STEP_NAMES[step - 1] ?? ''),
          })}
        >
          <Text style={styles.stepCount}>
            {t('Passo {step} de {total}', { step, total: LAST_STEP })}
          </Text>
          <Text style={styles.stepName}>{t(STEP_NAMES[step - 1] ?? '')}</Text>
          <View style={styles.bar}>
            {STEP_NAMES.map((name, i) => (
              <View key={name} style={[styles.barPart, i < step && styles.barPartOn]} />
            ))}
          </View>
        </View>

        {step === 1 ? (
          <>
            <Text style={styles.lead}>
              {t(
                'Anúncios com fotos recebem mais contactos. Pode adicionar até {n}; a primeira é a capa.',
                { n: MAX_PHOTOS },
              )}
            </Text>
            <View style={styles.photoActions}>
              <Pressable
                style={[styles.photoBtn, (photoBusy || photos.length >= MAX_PHOTOS) && styles.dim]}
                onPress={() => addPhotos('camera')}
                disabled={photoBusy || photos.length >= MAX_PHOTOS}
                accessibilityRole="button"
              >
                <Ionicons name="camera-outline" size={24} color={brand.primary} />
                <Text style={styles.photoBtnText}>{t('Tirar foto')}</Text>
              </Pressable>
              <Pressable
                style={[styles.photoBtn, (photoBusy || photos.length >= MAX_PHOTOS) && styles.dim]}
                onPress={() => addPhotos('gallery')}
                disabled={photoBusy || photos.length >= MAX_PHOTOS}
                accessibilityRole="button"
              >
                <Ionicons name="images-outline" size={24} color={brand.primary} />
                <Text style={styles.photoBtnText}>{t('Escolher da galeria')}</Text>
              </Pressable>
            </View>
            {photoBusy ? (
              <View style={styles.row}>
                <ActivityIndicator color={brand.primary} />
                <Text style={styles.hint}>{t('A preparar as fotos…')}</Text>
              </View>
            ) : null}
            {photoNote ? (
              <Text style={styles.error} accessibilityRole="alert">
                {photoNote}
              </Text>
            ) : null}
            <Text style={styles.hint}>
              {t('{n} de {max} fotos', { n: photos.length, max: MAX_PHOTOS })}
            </Text>
            <View style={styles.photoGrid}>
              {photos.map((uri, i) => (
                <View key={`${i}-${uri.length}`} style={styles.photoCell}>
                  <Image
                    source={{ uri }}
                    style={styles.photo}
                    accessibilityLabel={i === 0 ? t('Foto de capa') : t('Foto {n}', { n: i + 1 })}
                  />
                  {i === 0 ? (
                    <Text style={styles.coverTag}>{t('Capa')}</Text>
                  ) : (
                    <Pressable
                      style={styles.coverBtn}
                      onPress={() => makeCover(i)}
                      accessibilityRole="button"
                      accessibilityLabel={t('Usar a foto {n} como capa', { n: i + 1 })}
                    >
                      <Text style={styles.coverBtnText}>{t('Tornar capa')}</Text>
                    </Pressable>
                  )}
                  <Pressable
                    style={styles.removeBtn}
                    onPress={() => removePhoto(i)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={t('Remover a foto {n}', { n: i + 1 })}
                  >
                    <Ionicons name="close" size={18} color={brand.white} />
                  </Pressable>
                </View>
              ))}
            </View>
            <Text style={styles.hint}>{t('Para serviços as fotos são opcionais.')}</Text>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Field label={t('Título do anúncio')}>
              <TextInput
                style={styles.input}
                value={draft.title}
                onChangeText={(title) => set({ title })}
                placeholder={t('Ex.: Toyota Corolla 2016, bom estado')}
                placeholderTextColor={brand.muted}
                maxLength={140}
                accessibilityLabel={t('Título do anúncio')}
              />
            </Field>
            <Field label={t('Categoria')}>
              <View style={styles.chips}>
                {SELL_CATEGORIES.map((c) => (
                  <Chip
                    key={c.slug}
                    label={t(c.label)}
                    on={category === c.slug}
                    onPress={() =>
                      set({
                        category: c.slug,
                        // The questions belong to the category.
                        ...(c.slug === category ? {} : { attrs: keepPlace(draft.attrs) }),
                        ...(hasCondition(c.slug) ? {} : { condition: '' }),
                      })
                    }
                  />
                ))}
              </View>
            </Field>
            {shownFields.map((f) => (
              <Field key={f.key} label={f.label}>
                {f.dataType === 'enum' && f.options ? (
                  <View style={styles.chips}>
                    {f.options.map((o) => (
                      <Chip
                        key={o}
                        label={o}
                        on={draft.attrs[f.key] === o}
                        onPress={() =>
                          set({
                            attrs: withAttr(draft.attrs, f.key, draft.attrs[f.key] === o ? '' : o),
                          })
                        }
                      />
                    ))}
                  </View>
                ) : f.dataType === 'boolean' ? (
                  <View style={styles.chips}>
                    {['Sim', 'Não'].map((o) => (
                      <Chip
                        key={o}
                        label={o}
                        on={draft.attrs[f.key] === o}
                        onPress={() =>
                          set({
                            attrs: withAttr(draft.attrs, f.key, draft.attrs[f.key] === o ? '' : o),
                          })
                        }
                      />
                    ))}
                  </View>
                ) : (
                  <TextInput
                    style={styles.input}
                    value={draft.attrs[f.key] ?? ''}
                    onChangeText={(v) => set({ attrs: withAttr(draft.attrs, f.key, v) })}
                    keyboardType={
                      f.dataType === 'number' || f.key === 'imei' ? 'number-pad' : 'default'
                    }
                    maxLength={120}
                    accessibilityLabel={f.label}
                  />
                )}
                {f.key === 'imei' ? (
                  <Text style={styles.fieldNote}>
                    {draft.attrs['imei'] && !isImei(draft.attrs['imei'])
                      ? t('São 15 algarismos. Marque *#06# no telemóvel para ver.')
                      : t('Opcional. Dá mais confiança a quem compra e nunca aparece no anúncio.')}
                  </Text>
                ) : null}
              </Field>
            ))}
            {hasCondition(category) ? (
              <Field label={t('Estado')}>
                <View style={styles.chips}>
                  {CONDITIONS.map((c) => (
                    <Chip
                      key={c}
                      label={t(c)}
                      on={draft.condition === c}
                      onPress={() => set({ condition: draft.condition === c ? '' : c })}
                    />
                  ))}
                </View>
              </Field>
            ) : null}
            <Field label={t('Descrição')}>
              <TextInput
                style={[styles.input, styles.textarea]}
                value={draft.description}
                onChangeText={(description) => set({ description })}
                placeholder={t('Estado, medidas, o que inclui, motivo da venda…')}
                placeholderTextColor={brand.muted}
                multiline
                maxLength={4000}
                textAlignVertical="top"
                accessibilityLabel={t('Descrição')}
              />
            </Field>
            {category && needsPhotos(category) && photos.length === 0 ? (
              <Text style={styles.hint}>
                {t('Ainda não adicionou fotos. Pode voltar ao primeiro passo para as juntar.')}
              </Text>
            ) : null}
          </>
        ) : null}

        {step === 3 ? (
          <>
            <Field label={t('Preço')}>
              <View style={styles.chips}>
                {PRICE_MODES().map((m) => (
                  <Chip
                    key={m.mode}
                    label={m.label}
                    on={draft.priceMode === m.mode}
                    onPress={() => set({ priceMode: m.mode })}
                  />
                ))}
              </View>
            </Field>
            {draft.priceMode === 'price' ? (
              <>
                <View style={styles.priceRow}>
                  <TextInput
                    style={[styles.input, styles.flex]}
                    value={draft.price}
                    onChangeText={(v) => set({ price: groupThousands(v) })}
                    placeholder="0"
                    placeholderTextColor={brand.muted}
                    keyboardType="number-pad"
                    accessibilityLabel={t('Preço em meticais')}
                  />
                  <Text style={styles.currency}>{t('MT')}</Text>
                </View>
                <PriceHintNote
                  category={draft.category}
                  title={draft.title}
                  onUse={(cents) => set({ price: groupThousands(String(Math.round(cents / 100))) })}
                />
                <View style={styles.switchRow}>
                  <Text style={styles.label}>{t('Preço negociável')}</Text>
                  <Switch
                    value={draft.negotiable}
                    onValueChange={(negotiable) => set({ negotiable })}
                    trackColor={{ true: brand.primary, false: brand.border }}
                    accessibilityLabel={t('Preço negociável')}
                  />
                </View>
              </>
            ) : null}

            {placesFailed ? (
              <View style={styles.field}>
                <Text style={styles.error} accessibilityRole="alert">
                  {t('Não foi possível carregar as províncias. Verifique a ligação.')}
                </Text>
                <Pressable
                  style={styles.ghost}
                  onPress={() => void fetchPlaces()}
                  accessibilityRole="button"
                >
                  <Text style={styles.ghostText}>{t('Tentar novamente')}</Text>
                </Pressable>
              </View>
            ) : provinces.length === 0 ? (
              <ActivityIndicator color={brand.primary} />
            ) : (
              <>
                <Field label={t('Província')}>
                  <View style={styles.chips}>
                    {provinces.map((p) => (
                      <Chip
                        key={p.code}
                        label={p.name}
                        on={province === p.code}
                        onPress={() =>
                          set({
                            province: p.code,
                            ...(p.code === province ? {} : { districtId: '' }),
                          })
                        }
                      />
                    ))}
                  </View>
                </Field>
                {province ? (
                  <Field label={t('Distrito ou cidade')}>
                    <View style={styles.chips}>
                      {inProvince.map((d) => (
                        <Chip
                          key={d.id}
                          label={d.name}
                          on={draft.districtId === d.id}
                          onPress={() => set({ province: d.province, districtId: d.id })}
                        />
                      ))}
                    </View>
                  </Field>
                ) : null}
                {draft.districtId ? (
                  <Field label={t('Bairro (opcional)')}>
                    <TextInput
                      style={styles.input}
                      value={draft.attrs['Bairro'] ?? ''}
                      onChangeText={(v) => set({ attrs: withAttr(draft.attrs, 'Bairro', v) })}
                      placeholder={t('Ex.: Polana, perto do Shoprite')}
                      placeholderTextColor={brand.muted}
                      maxLength={120}
                      accessibilityLabel={t('Bairro')}
                    />
                  </Field>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {step === 4 ? (
          <>
            <View style={styles.summary}>
              {photos[0] ? (
                <Image source={{ uri: photos[0] }} style={styles.summaryPhoto} accessible={false} />
              ) : (
                <View style={[styles.summaryPhoto, styles.summaryNoPhoto]}>
                  <Ionicons name="image-outline" size={28} color={brand.muted} />
                </View>
              )}
              <View style={styles.flex}>
                <Text style={styles.summaryTitle} numberOfLines={2}>
                  {draft.title.trim() || t('Sem título')}
                </Text>
                {priceLabel ? <Text style={styles.summaryPrice}>{priceLabel}</Text> : null}
                <Text style={styles.hint}>
                  {[
                    categoryLabel,
                    district?.name,
                    photos.length === 1 ? t('1 foto') : t('{n} fotos', { n: photos.length }),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </Text>
              </View>
            </View>

            {needsShopName ? (
              <Field
                label={t('Nome da sua loja')}
                hint={t('É o nome que os compradores vêem nos seus anúncios. Pode ser o seu.')}
              >
                <TextInput
                  style={styles.input}
                  value={draft.shopName}
                  onChangeText={(shopName) => set({ shopName })}
                  placeholder={t('Ex.: Loja da Ana')}
                  placeholderTextColor={brand.muted}
                  maxLength={80}
                  accessibilityLabel={t('Nome da sua loja')}
                />
              </Field>
            ) : null}

            {!sessionChecked ? (
              <ActivityIndicator color={brand.primary} />
            ) : user ? (
              <Text style={styles.lead}>
                {t(
                  t(
                    'Os compradores contactam-no pelo número confirmado na sua conta, por WhatsApp ou chamada.',
                  ),
                )}
              </Text>
            ) : (
              <SignInInline onSignedIn={setUser} />
            )}
          </>
        ) : null}

        {stepError ? (
          <Text style={styles.error} accessibilityRole="alert">
            {stepError}
          </Text>
        ) : null}
        {problem ? (
          <Text style={styles.error} accessibilityRole="alert">
            {problem}
          </Text>
        ) : null}

        <View style={styles.nav}>
          {step > 1 ? (
            <Pressable
              style={[styles.ghost, styles.navBack]}
              onPress={() => goTo(step - 1)}
              disabled={publishing}
              accessibilityRole="button"
            >
              <Text style={styles.ghostText}>{t('Voltar')}</Text>
            </Pressable>
          ) : null}
          {step < LAST_STEP ? (
            <Pressable style={[styles.cta, styles.flex]} onPress={next} accessibilityRole="button">
              <Text style={styles.ctaText}>
                {step === 1 && photos.length === 0 ? t('Continuar sem fotos') : t('Continuar')}
              </Text>
            </Pressable>
          ) : user ? (
            <Pressable
              style={[styles.cta, styles.flex, publishing && styles.dim]}
              onPress={publish}
              disabled={publishing}
              accessibilityRole="button"
            >
              <Text style={styles.ctaText}>
                {publishing ? 'A publicar…' : t('Publicar anúncio')}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {publishing && photos.length > 0 ? (
          <Text style={styles.hint}>
            {t('A enviar as fotos. Com rede fraca pode levar um minuto; não feche a aplicação.')}
          </Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fieldNote: { marginTop: 6, color: brand.muted, fontSize: 13, lineHeight: 18 },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  page: { padding: space.lg, gap: space.lg, paddingBottom: space.xl * 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepCount: { color: brand.muted, fontSize: 14, fontWeight: '600' },
  stepName: { color: brand.text, fontSize: 24, fontWeight: '800', marginTop: 2 },
  bar: { flexDirection: 'row', gap: space.xs, marginTop: space.md },
  barPart: { flex: 1, height: 4, borderRadius: 2, backgroundColor: brand.border },
  barPartOn: { backgroundColor: brand.primary },
  lead: { color: brand.text, fontSize: 15, lineHeight: 22 },
  field: { gap: space.sm },
  label: { color: brand.text, fontSize: 15, fontWeight: '600' },
  hint: { color: brand.muted, fontSize: 14, lineHeight: 20 },
  error: { color: brand.danger, fontSize: 15, lineHeight: 21 },
  input: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    color: brand.text,
    fontSize: 16,
  },
  textarea: { minHeight: 132, paddingTop: space.md, paddingBottom: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    minHeight: 44,
    paddingHorizontal: space.lg,
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.surface,
  },
  chipOn: { borderColor: brand.primary, backgroundColor: brand.primaryTint },
  chipText: { color: brand.text, fontSize: 15, fontWeight: '500' },
  chipTextOn: { color: brand.primaryDeep, fontWeight: '700' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  currency: { color: brand.text, fontSize: 18, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  photoActions: { flexDirection: 'row', gap: space.md },
  photoBtn: {
    flex: 1,
    minHeight: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.primary,
    backgroundColor: brand.primaryTint,
  },
  photoBtnText: { color: brand.primaryDeep, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  dim: { opacity: 0.5 },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  photoCell: {
    width: '31.5%',
    aspectRatio: 1,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: brand.surfaceSunken,
  },
  photo: { width: '100%', height: '100%' },
  coverTag: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: 4,
    textAlign: 'center',
    color: brand.white,
    fontSize: 13,
    fontWeight: '700',
    backgroundColor: brand.primary,
  },
  coverBtn: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: 32,
    justifyContent: 'center',
    backgroundColor: 'rgba(31, 31, 31, 0.72)',
  },
  coverBtnText: { color: brand.white, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  removeBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(31, 31, 31, 0.72)',
  },
  summary: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.surface,
  },
  summaryPhoto: { width: 84, height: 84, borderRadius: radius.sm },
  summaryNoPhoto: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: brand.surfaceSunken,
  },
  summaryTitle: { color: brand.text, fontSize: 16, fontWeight: '700' },
  summaryPrice: { color: brand.primary, fontSize: 17, fontWeight: '800', marginVertical: 2 },
  nav: { flexDirection: 'row', gap: space.md },
  navBack: { paddingHorizontal: space.xl },
  cta: {
    minHeight: 52,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: { color: brand.white, fontWeight: '800', fontSize: 16 },
  ghost: {
    minHeight: 52,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { color: brand.text, fontWeight: '700', fontSize: 16 },
  done: { flexGrow: 1, padding: space.xl, gap: space.md, justifyContent: 'center' },
  doneTitle: { color: brand.text, fontSize: 24, fontWeight: '800' },
  doneBody: { color: brand.muted, fontSize: 16, lineHeight: 23, marginBottom: space.md },
});
