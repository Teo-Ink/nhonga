import {
  ConsentCheck,
  START_NOW,
  START_NOW_REQUIRED,
  TRANSFER_CONSENT,
  TRANSFER_REQUIRED,
} from '@/components/ConsentCheck';
import { useCallback, useEffect, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { VerificationCard } from '@/components/VerificationCard';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { setDataSaver, useDataSaver } from '@/lib/data-saver';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import {
  API_URL,
  imageUri,
  boostListing,
  recordTransferConsent,
  clearToken,
  deleteAccount,
  exchangeAppCode,
  formatMZN,
  getWalletPlans,
  listConversations,
  listSavedSearches,
  myVerification,
  type Verification,
  me,
  myListings,
  removeListing,
  removeSavedSearch,
  requestOtp,
  setListingStatus,
  setToken,
  signInWithApple,
  socialProviders,
  verifyOtp,
  type AuthUser,
  type BoostPlan,
  type MineResponse,
  type SavedSearch,
} from '@/lib/api';
import { searchFromHref } from '@/lib/saved-search';
import { ActionKeys } from '@/lib/action-key';
import {
  SOCIAL_RETURN,
  challengeFor,
  newVerifier,
  readReturn,
  startUrl,
  webUrlFor,
  type SocialProvider,
} from '@/lib/social';
import { registerForPush, unregisterForPush } from '@/lib/push';
import { useFavorites } from '@/lib/favorites';
import { WalletCard } from '@/components/WalletCard';
import { offersSocialSignIn, sellsDigitalServices } from '@/lib/store-rules';
import { PhoneField } from '@/components/auth/PhoneField';
import { CodeField } from '@/components/auth/CodeField';
import { PhoneConfirm } from '@/components/auth/PhoneConfirm';
import { phoneDigits, phoneOperator } from '@/lib/phone-input';
import { brand, radius, space, shadow } from '@/lib/theme';
import { t } from '@/lib/i18n';

// 'confirm-phone': signed in (Google, Facebook, Apple, or an older account)
// without a confirmed number; every account needs one (20 Dec 2026).
type Step = 'phone' | 'code' | 'confirm-phone' | 'done';
const WEB_URL = webUrlFor(API_URL, process.env.EXPO_PUBLIC_WEB_URL);
/** Expo's native secure UUID source, for engines without crypto.getRandomValues. */
const nativeUuid = (globalThis as { expo?: { uuidv4?: () => string } }).expo?.uuidv4;
const PROVIDER_LABEL = (): Record<SocialProvider, string> => ({
  google: t('Continuar com Google'),
  facebook: t('Continuar com Facebook'),
});
type PushState = 'unknown' | 'on' | 'off' | 'unavailable';

// The iPhone app sells no digital services (App Store rules, lib/store-rules).
const SELLS = sellsDigitalServices(Platform.OS);
// On the iPhone, Google/Facebook only beside Sign in with Apple (lib/store-rules).
const IOS = Platform.OS === 'ios';

export default function AccountScreen() {
  const payKeys = useRef(new ActionKeys());
  const router = useRouter();
  const { count: favCount } = useFavorites();
  const [step, setStep] = useState<Step>('phone');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mine, setMine] = useState<MineResponse | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const saver = useDataSaver();
  const [phone, setPhone] = useState('');
  const [challengeId, setChallengeId] = useState('');
  // LEGAL-01: no account without agreeing to the data being handled abroad.
  const [transferOk, setTransferOk] = useState(false);
  const [devCode, setDevCode] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<SocialProvider[]>([]);
  // Sign in with Apple: set up on the server and supported by this iPhone.
  const [appleReady, setAppleReady] = useState(false);
  // Digits in the code that was sent (8 from Cognito's SMS, 6 in tests).
  const [codeLength, setCodeLength] = useState(8);
  const SOCIAL = offersSocialSignIn(Platform.OS, appleReady);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [push, setPush] = useState<PushState>('unknown');
  const [walletSignal, setWalletSignal] = useState(0);
  const [plans, setPlans] = useState<BoostPlan[]>([]);
  const [boostFor, setBoostFor] = useState<string | null>(null);
  const [boostBusy, setBoostBusy] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [saved, setSaved] = useState<SavedSearch[]>([]);

  // LEGAL-01: a highlight starts at once, so the seller asks for that by ticking a box.
  const [startNow, setStartNow] = useState(false);
  function openBoost(id: string) {
    setBoostFor((cur) => (cur === id ? null : id));
    if (plans.length === 0) {
      getWalletPlans()
        .then((d) => setPlans(Array.isArray(d) ? d : []))
        .catch(() => setPlans([]));
    }
  }
  async function doBoost(productId: string, planCode: string) {
    if (!startNow) {
      Alert.alert(t('Destaque'), t(START_NOW_REQUIRED));
      return;
    }
    setBoostBusy(productId);
    try {
      const r = await boostListing(
        productId,
        planCode,
        payKeys.current.keyFor(`boost:${productId}:${planCode}`),
        true,
      );
      payKeys.current.done();
      setBoostFor(null);
      setWalletSignal((s) => s + 1);
      loadMine();
      Alert.alert(t('Anúncio promovido'), `Plano aplicado: ${r.planName}.`);
    } catch (e) {
      Alert.alert(t('Destaque'), e instanceof Error ? e.message : t('Não foi possível destacar.'));
    } finally {
      setBoostBusy(null);
    }
  }

  function enablePush() {
    if (Platform.OS === 'web') {
      setPush('unavailable');
      return;
    }
    registerForPush()
      .then((token) => setPush(token ? 'on' : 'off'))
      .catch(() => setPush('off'));
  }

  // After a session is known, load the user's shop + listings (seller vs buyer).
  function loadMine() {
    myListings()
      .then(setMine)
      .catch(() => setMine(null));
    myVerification()
      .then(setVerification)
      .catch(() => setVerification(null));
    listConversations()
      .then((r) => setUnread(r.unread))
      .catch(() => setUnread(0));
    listSavedSearches()
      .then((l) => setSaved(Array.isArray(l) ? l : []))
      .catch(() => setSaved([]));
  }

  // Coming back to the tab (after reading messages or editing a listing).
  useFocusEffect(
    useCallback(() => {
      if (user) loadMine();
    }, [user]),
  );

  async function forgetSearch(id: string) {
    setSaved((l) => l.filter((x) => x.id !== id));
    await removeSavedSearch(id);
  }

  function onSignedIn(u: AuthUser) {
    setUser(u);
    if (!u.phoneVerified) {
      // Nothing else works until the number is confirmed by SMS.
      setStep('confirm-phone');
      return;
    }
    setStep('done');
    enablePush();
    loadMine();
  }

  // Seller actions: change a listing's status / remove it, then re-sync.
  async function changeStatus(id: string, status: 'active' | 'sold') {
    setBusyId(id);
    setMine((d) =>
      d ? { ...d, items: d.items.map((i) => (i.id === id ? { ...i, status } : i)) } : d,
    );
    try {
      await setListingStatus(id, status);
    } finally {
      loadMine();
      setBusyId(null);
    }
  }

  function confirmRemove(id: string) {
    Alert.alert(t('Remover anúncio'), t('Tem a certeza que quer remover este anúncio?'), [
      { text: t('Cancelar'), style: 'cancel' },
      {
        text: t('Remover'),
        style: 'destructive',
        onPress: () => void doRemove(id),
      },
    ]);
  }
  async function doRemove(id: string) {
    setBusyId(id);
    setMine((d) => (d ? { ...d, items: d.items.filter((i) => i.id !== id) } : d));
    try {
      await removeListing(id);
    } finally {
      loadMine();
      setBusyId(null);
    }
  }

  // Restore an existing session on mount.
  useEffect(() => {
    me()
      .then((r) => {
        if (r.user) onSignedIn(r.user);
      })
      .catch(() => {});
    // Once, when the screen mounts: onSignedIn is a new function on every
    // render, so listing it would ask the server on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const s = await socialProviders();
      const device = IOS ? await AppleAuthentication.isAvailableAsync().catch(() => false) : false;
      if (!alive) return;
      setProviders(s.providers);
      setAppleReady(s.apple && device);
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function onRequest() {
    setError('');
    if (!transferOk) {
      setError(t(TRANSFER_REQUIRED));
      return;
    }
    setBusy(true);
    try {
      const r = await requestOtp(phoneDigits(phone));
      setChallengeId(r.challengeId);
      setCodeLength(r.codeLength === 6 ? 6 : 8);
      setDevCode(r.devCode ?? '');
      setCode('');
      setStep('code');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Não foi possível enviar o código.'));
    } finally {
      setBusy(false);
    }
  }

  async function onVerify(typed?: string) {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const r = await verifyOtp(challengeId, (typed ?? code).trim(), transferOk);
      await setToken(r.sessionToken);
      onSignedIn(r.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('O código não está certo.'));
    } finally {
      setBusy(false);
    }
  }

  // Google/Facebook (AUTH-13): the website does the provider sign-in in a
  // secure browser tab and hands back a one-time code only this app can use.
  async function onSocial(provider: SocialProvider) {
    setError('');
    if (!transferOk) {
      setError(t(TRANSFER_REQUIRED));
      return;
    }
    setBusy(true);
    try {
      const verifier = newVerifier(nativeUuid);
      const result = await WebBrowser.openAuthSessionAsync(
        startUrl(WEB_URL, provider, challengeFor(verifier)),
        SOCIAL_RETURN,
      );
      if (result.type !== 'success') return;
      const back = readReturn(result.url);
      if (back.kind === 'cancelled') return;
      if (back.kind === 'error') {
        setError(
          back.reason === 'suspensa'
            ? t('Esta conta está suspensa.')
            : t('Não foi possível entrar. Tente de novo ou use o número de telemóvel.'),
        );
        return;
      }
      const r = await exchangeAppCode(back.code, verifier);
      await setToken(r.sessionToken);
      // The box was ticked before leaving for the provider: keep it on the account.
      await recordTransferConsent().catch(() => undefined);
      onSignedIn(r.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Erro'));
    } finally {
      setBusy(false);
    }
  }

  // Sign in with Apple (iPhone; App Store rule 4.8). A new account then
  // confirms a number by SMS, like Google and Facebook.
  async function onApple() {
    setError('');
    if (!transferOk) {
      setError(t(TRANSFER_REQUIRED));
      return;
    }
    setBusy(true);
    try {
      const nonce = newVerifier(nativeUuid);
      const cred = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
        nonce,
      });
      if (!cred.identityToken) throw new Error(t('Não foi possível entrar. Tente de novo.'));
      const name = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ');
      const r = await signInWithApple({
        identityToken: cred.identityToken,
        nonce,
        name: name || null,
      });
      await setToken(r.sessionToken);
      await recordTransferConsent().catch(() => undefined);
      onSignedIn(r.user);
    } catch (e) {
      // Closing Apple's sheet is not an error.
      if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return;
      setError(e instanceof Error ? e.message : t('Erro'));
    } finally {
      setBusy(false);
    }
  }

  // Account deletion from inside the app (P0-06; required by both stores).
  function onDeleteAccount() {
    Alert.alert(
      t('Eliminar a conta'),
      t(
        'A eliminação é imediata e não pode ser desfeita. Os seus anúncios saem do Nhonga e sai de todos os dispositivos. Guardamos só pagamentos e encomendas, por obrigação contabilística.',
      ),
      [
        { text: t('Cancelar'), style: 'cancel' },
        {
          text: t('Eliminar'),
          style: 'destructive',
          onPress: () => {
            deleteAccount()
              .then(async () => {
                await onSignOut();
                Alert.alert(t('Conta eliminada'), t('A sua conta foi eliminada.'));
              })
              .catch((e: unknown) =>
                Alert.alert(
                  t('Eliminar a conta'),
                  e instanceof Error ? e.message : t('Tente de novo.'),
                ),
              );
          },
        },
      ],
    );
  }

  async function onSignOut() {
    await unregisterForPush();
    await clearToken();
    setUser(null);
    setMine(null);
    setVerification(null);
    setPhone('');
    setCode('');
    setStep('phone');
    setPush('unknown');
  }

  if (step === 'confirm-phone' && user) {
    return (
      <ScrollView
        style={{ backgroundColor: brand.soft }}
        contentContainerStyle={styles.onb}
        keyboardShouldPersistTaps="handled"
      >
        <PhoneConfirm onDone={onSignedIn} onSignOut={() => void onSignOut()} />
      </ScrollView>
    );
  }

  if (step === 'done' && user) {
    const firstName = user.displayName.split(' ')[0] ?? user.displayName;
    const isSeller = mine?.shop != null;
    const stats = mine?.stats;
    const items = mine?.items ?? [];

    return (
      <ScrollView style={{ backgroundColor: brand.bg }} contentContainerStyle={styles.meContent}>
        {/* Header in the brand tint, with who is signed in and their numbers
            on a card over its lower edge (as in the large marketplace apps). */}
        <View style={styles.meBand}>
          <View style={styles.meId}>
            <View style={styles.meAvatar}>
              <Text style={styles.meAvatarText}>{(firstName[0] ?? 'U').toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.meName} numberOfLines={1}>
                {user.displayName || firstName}
              </Text>
              {user.phoneE164 ? <Text style={styles.mePhone}>{user.phoneE164}</Text> : null}
              <View style={[styles.badge, isSeller && styles.badgeSeller]}>
                <Text style={[styles.badgeText, isSeller && styles.badgeTextSeller]}>
                  {isSeller ? t('Vendedor') : t('Comprador')}
                </Text>
              </View>
            </View>
          </View>
        </View>
        <View style={styles.meStats}>
          {isSeller ? (
            <>
              <Stat n={stats?.active ?? 0} label={t('Activos')} />
              <Stat n={stats?.sold ?? 0} label={t('Vendidos')} />
              <Stat n={stats?.views ?? 0} label={t('Vistas')} />
              <Stat n={stats?.contacts ?? 0} label={t('Contactos')} />
            </>
          ) : (
            <>
              <Stat n={favCount} label={t('Favoritos')} />
              <Stat n={items.length} label={t('Anúncios')} />
            </>
          )}
        </View>

        {/* Shortcuts: one tap to the things people come back for. */}
        <View style={styles.block}>
          <View style={styles.tools}>
            <Tool
              icon="heart-outline"
              label={t('Favoritos')}
              onPress={() => router.push('/favoritos')}
            />
            <Tool
              icon="chatbubbles-outline"
              label={t('Mensagens')}
              badge={unread}
              onPress={() => router.push('/mensagens')}
            />
            <Tool
              icon="add-circle-outline"
              label={t('Publicar')}
              onPress={() => router.push('/publicar')}
            />
            {SELLS ? (
              <Tool
                icon="diamond-outline"
                label={t('Planos Pro')}
                onPress={() => router.push('/planos')}
              />
            ) : null}
            {isSeller && mine?.shop ? (
              <Tool
                icon="storefront-outline"
                label={t('A minha loja')}
                onPress={() =>
                  router.push({ pathname: '/loja/[slug]', params: { slug: mine.shop!.slug } })
                }
              />
            ) : (
              <Tool
                icon="chatbubble-ellipses-outline"
                label={t('Assistente')}
                onPress={() => router.push('/assistente')}
              />
            )}
          </View>
        </View>

        {isSeller && verification ? (
          <View style={styles.block}>
            <VerificationCard key={verification.state} initial={verification} />
          </View>
        ) : null}

        {/* Notifications */}
        <View style={[styles.block, styles.notifyBlock]}>
          <Ionicons
            name={push === 'on' ? 'notifications' : 'notifications-outline'}
            size={20}
            color={push === 'on' ? brand.primary : brand.muted}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.notifyTitle}>
              {push === 'on'
                ? t('Alertas ativados')
                : push === 'unavailable'
                  ? t('Alertas no telemóvel')
                  : t('Ativar alertas')}
            </Text>
            <Text style={styles.notifyHint}>
              {push === 'on'
                ? t(
                    'Avisamos por notificação e WhatsApp (ou SMS) quando surgir algo nas suas pesquisas guardadas.',
                  )
                : push === 'unavailable'
                  ? t('As notificações push funcionam na app instalada; aqui usamos SMS.')
                  : t('Recebe uma notificação quando surgirem novos anúncios para ti.')}
            </Text>
          </View>
          {push !== 'on' && push !== 'unavailable' ? (
            <Pressable onPress={enablePush} hitSlop={6} style={styles.notifyBtn}>
              <Text style={styles.notifyBtnText}>{t('Ativar')}</Text>
            </Pressable>
          ) : null}
        </View>

        {/* "Poupar dados" (GROW-04) */}
        <View style={[styles.block, styles.notifyBlock]}>
          <Ionicons name="cellular-outline" size={20} color={saver ? brand.primary : brand.muted} />
          <View style={{ flex: 1 }}>
            <Text style={styles.notifyTitle}>{t('Poupar dados')}</Text>
            <Text style={styles.notifyHint}>
              {t('Fotos mais pequenas e leves. Útil com saldo de dados limitado.')}
            </Text>
          </View>
          <Switch
            value={saver}
            onValueChange={setDataSaver}
            accessibilityLabel={t('Poupar dados')}
            trackColor={{ true: brand.primary, false: brand.border }}
          />
        </View>

        <View style={styles.block}>
          <LanguageSwitch />
        </View>

        {saved.length > 0 ? (
          <View style={styles.block}>
            <Text style={styles.sectionTitle}>{t('Pesquisas guardadas')}</Text>
            <Text style={styles.muted}>{t('Avisamos quando aparecer um anúncio novo.')}</Text>
            {saved.map((sv) => (
              <View key={sv.id} style={styles.savedRow}>
                <Pressable
                  style={styles.savedOpen}
                  onPress={() =>
                    router.navigate({ pathname: '/', params: searchFromHref(sv.href) })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={t('Abrir a pesquisa {name}', { name: sv.label })}
                >
                  <Ionicons name="search" size={16} color={brand.primary} />
                  <Text style={styles.savedLabel} numberOfLines={1}>
                    {sv.label}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void forgetSearch(sv.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t('Deixar de avisar sobre {name}', { name: sv.label })}
                >
                  <Ionicons name="trash-outline" size={18} color={brand.muted} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {isSeller ? (
          <View style={styles.sellerArea}>
            {SELLS ? (
              <>
                <Text style={styles.sectionTitle}>{t('A minha carteira')}</Text>
                <WalletCard reloadSignal={walletSignal} />
              </>
            ) : null}
            <Text style={styles.sectionTitle}>{t('Os meus anúncios')}</Text>
            {items.length === 0 ? (
              <Text style={styles.muted}>{t('Ainda não tem anúncios.')}</Text>
            ) : (
              items.map((it) => {
                const rowBusy = busyId === it.id;
                return (
                  <View style={styles.listing} key={it.id}>
                    <Pressable
                      style={({ pressed }) => [styles.listingMain, pressed && { opacity: 0.7 }]}
                      onPress={() =>
                        router.push({ pathname: '/produto/[slug]', params: { slug: it.slug } })
                      }
                    >
                      <View style={styles.listingThumb}>
                        {it.imageUrl ? (
                          <Image
                            source={{ uri: imageUri(it.imageUrl) ?? undefined }}
                            style={styles.listingImg}
                            resizeMode="cover"
                          />
                        ) : null}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.listingTitle} numberOfLines={1}>
                          {it.title}
                        </Text>
                        <Text style={styles.listingPrice}>{formatMZN(it.priceCents)}</Text>
                        <Text style={styles.listingMeta}>
                          {t('{status} · {views} vistas · {contacts} contactos', {
                            status: statusLabel(it.status),
                            views: it.views,
                            contacts: it.contacts,
                          })}
                        </Text>
                        {it.featured ? (
                          <View style={styles.featBadge}>
                            <Ionicons name="star" size={11} color="#fff" />
                            <Text style={styles.featText}>{t('Destacado')}</Text>
                          </View>
                        ) : null}
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={brand.muted} />
                    </Pressable>

                    <View style={styles.rowActions}>
                      {rowBusy ? (
                        <ActivityIndicator size="small" color={brand.muted} />
                      ) : it.status === 'active' ? (
                        <>
                          <Pressable
                            style={styles.act}
                            onPress={() =>
                              router.push({ pathname: '/editar/[slug]', params: { slug: it.slug } })
                            }
                            accessibilityLabel={t('Editar {name}', { name: it.title })}
                          >
                            <Ionicons name="create-outline" size={16} color={brand.primary} />
                            <Text style={[styles.actText, { color: brand.primary }]}>
                              {t('Editar')}
                            </Text>
                          </Pressable>
                          <Pressable
                            style={styles.act}
                            onPress={() =>
                              router.push({ pathname: '/banner/[slug]', params: { slug: it.slug } })
                            }
                          >
                            <Ionicons name="sparkles-outline" size={16} color={brand.primary} />
                            <Text style={[styles.actText, { color: brand.primary }]}>
                              {t('Banner')}
                            </Text>
                          </Pressable>
                          {SELLS ? (
                            <Pressable
                              style={styles.act}
                              disabled={boostBusy === it.id}
                              onPress={() => openBoost(it.id)}
                            >
                              <Ionicons name="star-outline" size={16} color={brand.primary} />
                              <Text style={[styles.actText, { color: brand.primary }]}>
                                {it.featured ? t('Renovar') : t('Destacar')}
                              </Text>
                            </Pressable>
                          ) : null}
                          <Pressable
                            style={styles.act}
                            onPress={() => void changeStatus(it.id, 'sold')}
                          >
                            <Ionicons
                              name="checkmark-circle-outline"
                              size={16}
                              color={brand.text}
                            />
                            <Text style={styles.actText}>{t('Marcar vendido')}</Text>
                          </Pressable>
                        </>
                      ) : (
                        <Pressable
                          style={styles.act}
                          onPress={() => void changeStatus(it.id, 'active')}
                        >
                          <Ionicons name="refresh-outline" size={16} color={brand.text} />
                          <Text style={styles.actText}>{t('Reativar')}</Text>
                        </Pressable>
                      )}
                      <Pressable
                        style={styles.act}
                        disabled={rowBusy}
                        onPress={() => confirmRemove(it.id)}
                      >
                        <Ionicons name="trash-outline" size={16} color={brand.danger} />
                        <Text style={[styles.actText, { color: brand.danger }]}>
                          {t('Remover')}
                        </Text>
                      </Pressable>
                    </View>

                    {boostFor === it.id ? (
                      <View style={styles.boostPanel}>
                        <Text style={styles.boostLabel}>{t('Promover com saldo:')}</Text>
                        {plans.length === 0 ? (
                          <Text style={styles.muted}>{t('A carregar planos…')}</Text>
                        ) : (
                          plans.map((pl) => (
                            <Pressable
                              key={pl.code}
                              style={({ pressed }) => [
                                styles.boostPlan,
                                pressed && { opacity: 0.85 },
                              ]}
                              disabled={boostBusy === it.id}
                              onPress={() => void doBoost(it.id, pl.code)}
                            >
                              <Text style={styles.boostPlanName}>{pl.name}</Text>
                              <Text style={styles.boostPlanPrice}>
                                {pl.kind === 'bump'
                                  ? `${pl.pointsCost} pts`
                                  : `${formatMZN(pl.priceCents)} · ${pl.durationDays}d`}
                              </Text>
                            </Pressable>
                          ))
                        )}
                        <ConsentCheck
                          checked={startNow}
                          onChange={setStartNow}
                          label={t(START_NOW)}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>
        ) : (
          <Pressable
            style={({ pressed }) => [styles.sellBox, pressed && { opacity: 0.9 }]}
            onPress={() => router.push('/publicar')}
            accessibilityRole="button"
          >
            <View style={styles.sellIcon}>
              <Ionicons name="storefront" size={22} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sellTitle}>{t('Vender no Nhonga')}</Text>
              <Text style={styles.sellHint}>
                {t('Publique o seu primeiro anúncio. É grátis e leva poucos minutos.')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={brand.primaryDark} />
          </Pressable>
        )}

        <View style={[styles.block, styles.rows]}>
          <Pressable style={styles.rowItem} onPress={onSignOut} accessibilityRole="button">
            <Ionicons name="log-out-outline" size={20} color={brand.text} />
            <Text style={styles.rowText}>{t('Terminar sessão')}</Text>
          </Pressable>
          <View style={styles.rowLine} />
          <Pressable
            style={styles.rowItem}
            onPress={onDeleteAccount}
            accessibilityRole="button"
            accessibilityHint={t('Elimina a conta de forma permanente')}
          >
            <Ionicons name="trash-outline" size={20} color={brand.danger} />
            <Text style={[styles.rowText, { color: brand.danger }]}>
              {t('Eliminar a minha conta')}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: brand.soft }}
      contentContainerStyle={styles.onb}
      keyboardShouldPersistTaps="handled"
    >
      {/* Focused sign-in (UX-14, same as the site): brand band with the title
          and the two steps, and the form on a card over its lower edge. */}
      <View style={styles.onbBand}>
        <Text style={styles.onbTitle} accessibilityRole="header">
          {t('Entrar ou criar conta')}
        </Text>
        <View style={styles.onbSteps}>
          <View style={[styles.onbStep, step === 'phone' && styles.onbStepOn]}>
            <Text style={[styles.onbStepText, step === 'phone' && styles.onbStepTextOn]}>
              {t('1. O seu número')}
            </Text>
          </View>
          <View style={[styles.onbStep, step === 'code' && styles.onbStepOn]}>
            <Text style={[styles.onbStepText, step === 'code' && styles.onbStepTextOn]}>
              {t('2. Código por SMS')}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.onbCard}>
        {step === 'phone' ? (
          <>
            <Text style={styles.onbLead}>
              {t('Introduza o seu número e enviamos um código por SMS.')}
            </Text>
            <PhoneField
              value={phone}
              onChange={setPhone}
              onSubmit={() => phoneOperator(phone) !== null && void onRequest()}
            />
            <ConsentCheck
              checked={transferOk}
              onChange={(v) => {
                setTransferOk(v);
                if (v) setError('');
              }}
              label={t(TRANSFER_CONSENT)}
            />
            <Pressable
              style={[styles.onbCta, (busy || phoneOperator(phone) === null) && styles.onbCtaOff]}
              onPress={onRequest}
              disabled={busy || phoneOperator(phone) === null}
              accessibilityRole="button"
            >
              <Text style={styles.onbCtaText}>{busy ? 'A enviar…' : t('Enviar código')}</Text>
            </Pressable>
            {SOCIAL && (providers.length > 0 || appleReady) ? (
              <>
                <View style={styles.orRow}>
                  <View style={styles.orLine} />
                  <Text style={styles.orText}>{t('ou')}</Text>
                  <View style={styles.orLine} />
                </View>
                {providers.map((p) => (
                  <Pressable
                    key={p}
                    style={styles.socialBtn}
                    onPress={() => onSocial(p)}
                    disabled={busy}
                    accessibilityRole="button"
                  >
                    <Ionicons
                      name={p === 'google' ? 'logo-google' : 'logo-facebook'}
                      size={20}
                      color={p === 'google' ? '#DB4437' : '#1877F2'}
                    />
                    <Text style={styles.socialText}>{PROVIDER_LABEL()[p]}</Text>
                  </Pressable>
                ))}
                {appleReady ? (
                  <AppleAuthentication.AppleAuthenticationButton
                    buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                    buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                    cornerRadius={radius.md}
                    style={styles.appleBtn}
                    onPress={() => void onApple()}
                  />
                ) : null}
              </>
            ) : null}
          </>
        ) : (
          <>
            <Text style={styles.onbLead}>
              {t('Enviámos um código por SMS para +258')} {phone}.
            </Text>
            {devCode ? (
              <Text style={styles.dev}>
                {t('Código de teste:')} {devCode}
              </Text>
            ) : null}
            <CodeField
              value={code}
              onChange={setCode}
              onComplete={(c) => void onVerify(c)}
              invalid={error !== ''}
              length={codeLength}
            />
            <Pressable
              style={[styles.onbCta, (busy || code.length !== codeLength) && styles.onbCtaOff]}
              onPress={() => void onVerify()}
              disabled={busy || code.length !== codeLength}
              accessibilityRole="button"
            >
              <Text style={styles.onbCtaText}>{busy ? 'A verificar…' : t('Entrar')}</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setStep('phone');
                setError('');
              }}
              accessibilityRole="button"
              hitSlop={8}
            >
              <Text style={styles.link}>{t('Usar outro número')}</Text>
            </Pressable>
          </>
        )}

        {error ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
      <View style={styles.onbPerks}>
        {(
          [
            ['pricetag-outline', t('Publique anúncios grátis, em minutos')],
            ['heart-outline', t('Guarde favoritos e pesquisas')],
            ['chatbubbles-outline', t('Fale com vendedores por mensagem')],
          ] as const
        ).map(([icon, x]) => (
          <View key={x} style={styles.onbPerk}>
            <View style={styles.onbPerkIcon}>
              <Ionicons name={icon} size={18} color={brand.primary} />
            </View>
            <Text style={styles.onbPerkText}>{x}</Text>
          </View>
        ))}
        <View style={styles.onbTrust}>
          <Ionicons name="shield-checkmark-outline" size={16} color={brand.muted} />
          <Text style={styles.onbTrustText}>
            {t('Sem palavra-passe: entra com um código enviado para o seu telemóvel.')}
          </Text>
        </View>
        <View style={{ marginTop: space.lg }}>
          <LanguageSwitch />
        </View>
      </View>
    </ScrollView>
  );
}

type ToolIcon = keyof typeof Ionicons.glyphMap;

/** A round shortcut with a label, four to a row. */
function Tool({
  icon,
  label,
  onPress,
  badge = 0,
}: {
  icon: ToolIcon;
  label: string;
  onPress: () => void;
  badge?: number;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.tool, pressed && { opacity: 0.7 }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? t('{label}, {n} por ler', { label, n: badge }) : label}
    >
      <View style={styles.toolIcon}>
        <Ionicons name={icon} size={22} color={brand.primary} />
        {badge > 0 ? (
          <View style={styles.toolBadge}>
            <Text style={styles.toolBadgeText}>{badge > 99 ? '99+' : badge}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.toolText} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statN}>{n}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function statusLabel(s: string): string {
  return s === 'active'
    ? t('Activo')
    : s === 'sold'
      ? t('Vendido')
      : s === 'archived'
        ? t('Arquivado')
        : s;
}

const styles = StyleSheet.create({
  muted: { color: brand.muted },
  badge: {
    alignSelf: 'flex-start',
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.md,
    backgroundColor: brand.surfaceSunken,
  },
  badgeSeller: { backgroundColor: '#e8f2ec' },
  badgeText: { fontSize: 11, fontWeight: '800', color: brand.muted },
  badgeTextSeller: { color: brand.primaryDark },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: brand.text, marginTop: space.sm },
  toolBadge: {
    position: 'absolute',
    top: -4,
    right: -6,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: brand.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
    borderTopWidth: 1,
    borderTopColor: brand.border,
  },
  savedOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40 },
  savedLabel: { flex: 1, fontSize: 15, color: brand.text, fontWeight: '600' },
  stat: { flex: 1, alignItems: 'center', paddingVertical: space.sm },
  statN: { fontSize: 20, fontWeight: '800', color: brand.text },
  statLabel: { fontSize: 11, color: brand.muted, marginTop: 2 },
  listing: {
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    borderWidth: 1,
    borderColor: brand.border,
    overflow: 'hidden',
  },
  listingMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.sm,
  },
  rowActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderTopWidth: 1,
    borderTopColor: brand.border,
    backgroundColor: brand.surfaceSunken,
    minHeight: 40,
  },
  act: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: 4,
  },
  actText: { fontSize: 12, fontWeight: '600', color: brand.text },
  featBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 3,
    marginTop: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.md,
    backgroundColor: brand.primary,
  },
  featText: { fontSize: 10, fontWeight: '800', color: '#fff' },
  boostPanel: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    borderTopWidth: 1,
    borderTopColor: brand.border,
  },
  boostLabel: { fontSize: 12, fontWeight: '600', color: brand.muted, width: '100%' },
  boostPlan: {
    borderWidth: 1,
    borderColor: brand.primary,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    alignItems: 'center',
  },
  boostPlanName: { fontSize: 13, fontWeight: '700', color: brand.text },
  boostPlanPrice: { fontSize: 11, color: brand.primary, fontWeight: '600' },
  listingThumb: {
    width: 52,
    height: 52,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: brand.surfaceSunken,
  },
  listingImg: { width: '100%', height: '100%' },
  listingTitle: { fontSize: 14, fontWeight: '600', color: brand.text },
  listingPrice: { fontSize: 14, fontWeight: '800', color: brand.primary, marginTop: 1 },
  listingMeta: { fontSize: 11, color: brand.muted, marginTop: 1 },
  sellBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginHorizontal: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: brand.primaryTintStrong,
  },
  sellIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sellTitle: { fontSize: 15, fontWeight: '800', color: brand.text },
  sellHint: { color: brand.text, fontSize: 13, lineHeight: 18, marginTop: 2 },
  // Signed-in account (UX-16): tinted header, numbers card, white blocks.
  meContent: { paddingBottom: space.xl, gap: space.sm },
  meBand: {
    backgroundColor: brand.soft,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: 44,
  },
  meId: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  meAvatar: {
    width: 60,
    height: 60,
    borderRadius: radius.pill,
    backgroundColor: brand.primary,
    borderWidth: 3,
    borderColor: brand.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meAvatarText: { color: '#fff', fontWeight: '800', fontSize: 24 },
  meName: { fontSize: 21, fontWeight: '800', color: brand.text },
  mePhone: { fontSize: 14, color: brand.muted },
  meStats: {
    flexDirection: 'row',
    marginTop: -36,
    marginHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.lg,
    backgroundColor: brand.white,
    ...shadow.md,
  },
  block: { backgroundColor: brand.white, paddingHorizontal: space.lg, paddingVertical: space.md },
  tools: { flexDirection: 'row' },
  tool: { flex: 1, alignItems: 'center', gap: 6, minHeight: 64 },
  toolIcon: {
    width: 46,
    height: 46,
    borderRadius: radius.pill,
    backgroundColor: brand.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolText: { fontSize: 12, color: brand.text, fontWeight: '600' },
  notifyBlock: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  notifyBtn: {
    minHeight: 34,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifyBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  sellerArea: { paddingHorizontal: space.md, gap: space.md },
  rows: { paddingVertical: 0 },
  rowItem: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  rowText: { fontSize: 15, color: brand.text, fontWeight: '600' },
  rowLine: { height: 1, backgroundColor: brand.border },
  input: {
    height: 48,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    color: brand.text,
    fontSize: 16,
  },
  notifyTitle: { color: brand.text, fontWeight: '600', fontSize: 14 },
  notifyHint: { color: brand.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  link: { color: brand.primary, textAlign: 'center', marginTop: space.sm },
  dev: {
    color: brand.primary,
    backgroundColor: brand.surfaceSunken,
    padding: space.sm,
    borderRadius: radius.sm,
  },
  error: { color: brand.danger },
  onb: { flexGrow: 1, paddingBottom: space.xl },
  onbBand: {
    paddingTop: space.xl * 2,
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    alignItems: 'center',
    gap: space.lg,
  },
  onbTitle: { color: brand.text, fontSize: 26, fontWeight: '800', textAlign: 'center' },
  onbSteps: { flexDirection: 'row', gap: space.sm },
  onbStep: {
    paddingVertical: 6,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.white,
  },
  onbStepOn: { backgroundColor: brand.primary, borderColor: brand.primary },
  onbStepText: { color: brand.text, fontWeight: '700', fontSize: 14 },
  onbStepTextOn: { color: '#fff' },
  onbCard: {
    marginHorizontal: space.lg,
    padding: space.xl,
    gap: space.sm,
    borderRadius: 20,
    backgroundColor: brand.white,
    ...shadow.md,
  },
  onbPerks: { marginTop: space.xl, marginHorizontal: space.xl, gap: space.md },
  onbPerk: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  onbPerkText: { color: brand.text, fontSize: 15 },
  onbLead: { color: brand.muted, fontSize: 15, textAlign: 'center', marginBottom: space.sm },
  onbLabel: { color: brand.text, fontSize: 15, fontWeight: '600' },
  onbHint: { color: brand.muted, fontSize: 13 },
  onbCode: { fontSize: 22, letterSpacing: 6, textAlign: 'center' },
  onbCta: {
    marginTop: space.sm,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onbCtaText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  onbCtaOff: { opacity: 0.5 },
  onbPerkIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: brand.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onbTrust: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, marginTop: space.sm },
  onbTrustText: { flex: 1, color: brand.muted, fontSize: 13, lineHeight: 18 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginVertical: space.xs },
  orLine: { flex: 1, height: 1, backgroundColor: brand.border },
  orText: { color: brand.muted, fontSize: 13 },
  socialBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: '#fff',
  },
  socialText: { color: brand.text, fontWeight: '700', fontSize: 15 },
  appleBtn: { height: 48, width: '100%' },
});
