import { useEffect, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {
  API_URL,
  imageUri,
  boostListing,
  clearToken,
  deleteAccount,
  exchangeAppCode,
  formatMZN,
  getWalletPlans,
  me,
  myListings,
  removeListing,
  requestOtp,
  setListingStatus,
  setToken,
  socialProviders,
  verifyOtp,
  type AuthUser,
  type BoostPlan,
  type MineResponse,
} from '@/lib/api';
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
import { brand, radius, space, shadow } from '@/lib/theme';

type Step = 'phone' | 'code' | 'done';
const WEB_URL = webUrlFor(API_URL, process.env.EXPO_PUBLIC_WEB_URL);
/** Expo's native secure UUID source, for engines without crypto.getRandomValues. */
const nativeUuid = (globalThis as { expo?: { uuidv4?: () => string } }).expo?.uuidv4;
const PROVIDER_LABEL: Record<SocialProvider, string> = {
  google: 'Continuar com Google',
  facebook: 'Continuar com Facebook',
};
type PushState = 'unknown' | 'on' | 'off' | 'unavailable';

export default function AccountScreen() {
  const payKeys = useRef(new ActionKeys());
  const router = useRouter();
  const { count: favCount } = useFavorites();
  const [step, setStep] = useState<Step>('phone');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mine, setMine] = useState<MineResponse | null>(null);
  const [phone, setPhone] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [devCode, setDevCode] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<SocialProvider[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [push, setPush] = useState<PushState>('unknown');
  const [walletSignal, setWalletSignal] = useState(0);
  const [plans, setPlans] = useState<BoostPlan[]>([]);
  const [boostFor, setBoostFor] = useState<string | null>(null);
  const [boostBusy, setBoostBusy] = useState<string | null>(null);

  function openBoost(id: string) {
    setBoostFor((cur) => (cur === id ? null : id));
    if (plans.length === 0) {
      getWalletPlans()
        .then((d) => setPlans(Array.isArray(d) ? d : []))
        .catch(() => setPlans([]));
    }
  }
  async function doBoost(productId: string, planCode: string) {
    setBoostBusy(productId);
    try {
      const r = await boostListing(
        productId,
        planCode,
        payKeys.current.keyFor(`boost:${productId}:${planCode}`),
      );
      payKeys.current.done();
      setBoostFor(null);
      setWalletSignal((s) => s + 1);
      loadMine();
      Alert.alert('Anúncio promovido', `Plano aplicado: ${r.planName}.`);
    } catch (e) {
      Alert.alert('Destaque', e instanceof Error ? e.message : 'Não foi possível destacar.');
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
  }

  function onSignedIn(u: AuthUser) {
    setUser(u);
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
    Alert.alert('Remover anúncio', 'Tem a certeza que quer remover este anúncio?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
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
    socialProviders().then((p) => alive && setProviders(p));
    return () => {
      alive = false;
    };
  }, []);

  async function onRequest() {
    setError('');
    setBusy(true);
    try {
      const r = await requestOtp(phone.trim());
      setChallengeId(r.challengeId);
      setDevCode(r.devCode ?? '');
      setStep('code');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro');
    } finally {
      setBusy(false);
    }
  }

  async function onVerify() {
    setError('');
    setBusy(true);
    try {
      const r = await verifyOtp(challengeId, code.trim());
      await setToken(r.sessionToken);
      onSignedIn(r.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro');
    } finally {
      setBusy(false);
    }
  }

  // Google/Facebook (AUTH-13): the website does the provider sign-in in a
  // secure browser tab and hands back a one-time code only this app can use.
  async function onSocial(provider: SocialProvider) {
    setError('');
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
            ? 'Esta conta está suspensa.'
            : 'Não foi possível entrar. Tente de novo ou use o número de telemóvel.',
        );
        return;
      }
      const r = await exchangeAppCode(back.code, verifier);
      await setToken(r.sessionToken);
      onSignedIn(r.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro');
    } finally {
      setBusy(false);
    }
  }

  // Account deletion from inside the app (P0-06; required by both stores).
  function onDeleteAccount() {
    Alert.alert(
      'Eliminar a conta',
      'A eliminação é imediata e não pode ser desfeita. Os seus anúncios saem do Nhonga e sai de todos os dispositivos. Guardamos só pagamentos e encomendas, por obrigação contabilística.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => {
            deleteAccount()
              .then(async () => {
                await onSignOut();
                Alert.alert('Conta eliminada', 'A sua conta foi eliminada.');
              })
              .catch((e: unknown) =>
                Alert.alert('Eliminar a conta', e instanceof Error ? e.message : 'Tente de novo.'),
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
    setPhone('');
    setCode('');
    setStep('phone');
    setPush('unknown');
  }

  if (step === 'done' && user) {
    const firstName = user.displayName.split(' ')[0] ?? user.displayName;
    const isSeller = mine?.shop != null;
    const stats = mine?.stats;
    const items = mine?.items ?? [];

    return (
      <ScrollView style={{ backgroundColor: brand.bg }} contentContainerStyle={styles.content}>
        {/* Identity */}
        <View style={styles.idRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(firstName[0] ?? 'U').toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.hello}>{firstName}</Text>
            <Text style={styles.muted}>{user.phoneE164}</Text>
            <View style={[styles.badge, isSeller && styles.badgeSeller]}>
              <Text style={[styles.badgeText, isSeller && styles.badgeTextSeller]}>
                {isSeller ? 'Vendedor' : 'Comprador'}
              </Text>
            </View>
          </View>
        </View>

        {/* Notifications */}
        <View style={styles.notifyRow}>
          <Ionicons
            name={push === 'on' ? 'notifications' : 'notifications-outline'}
            size={20}
            color={push === 'on' ? brand.primary : brand.muted}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.notifyTitle}>
              {push === 'on'
                ? 'Alertas ativados'
                : push === 'unavailable'
                  ? 'Alertas no telemóvel'
                  : 'Ativar alertas'}
            </Text>
            <Text style={styles.notifyHint}>
              {push === 'on'
                ? 'Avisamos por notificação e SMS quando surgir algo nas suas pesquisas guardadas.'
                : push === 'unavailable'
                  ? 'As notificações push funcionam na app instalada; aqui usamos SMS.'
                  : 'Recebe uma notificação quando surgirem novos anúncios para ti.'}
            </Text>
          </View>
          {push !== 'on' && push !== 'unavailable' ? (
            <Pressable onPress={enablePush} hitSlop={6}>
              <Text style={styles.notifyAction}>Ativar</Text>
            </Pressable>
          ) : null}
        </View>

        {isSeller ? (
          <>
            <Text style={styles.sectionTitle}>A minha carteira</Text>
            <WalletCard reloadSignal={walletSignal} />
            <Text style={styles.sectionTitle}>Os meus anúncios</Text>
            <View style={styles.statsRow}>
              <Stat n={stats?.active ?? 0} label="Activos" />
              <Stat n={stats?.sold ?? 0} label="Vendidos" />
              <Stat n={stats?.views ?? 0} label="Vistas" />
              <Stat n={stats?.contacts ?? 0} label="Contactos" />
            </View>
            {items.length === 0 ? (
              <Text style={styles.muted}>Ainda não tem anúncios.</Text>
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
                          {statusLabel(it.status)} · {it.views} vistas · {it.contacts} contactos
                        </Text>
                        {it.featured ? (
                          <View style={styles.featBadge}>
                            <Ionicons name="star" size={11} color="#fff" />
                            <Text style={styles.featText}>Destacado</Text>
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
                              router.push({ pathname: '/banner/[slug]', params: { slug: it.slug } })
                            }
                          >
                            <Ionicons name="sparkles-outline" size={16} color={brand.primary} />
                            <Text style={[styles.actText, { color: brand.primary }]}>Banner</Text>
                          </Pressable>
                          <Pressable
                            style={styles.act}
                            disabled={boostBusy === it.id}
                            onPress={() => openBoost(it.id)}
                          >
                            <Ionicons name="star-outline" size={16} color={brand.primary} />
                            <Text style={[styles.actText, { color: brand.primary }]}>
                              {it.featured ? 'Renovar' : 'Destacar'}
                            </Text>
                          </Pressable>
                          <Pressable
                            style={styles.act}
                            onPress={() => void changeStatus(it.id, 'sold')}
                          >
                            <Ionicons
                              name="checkmark-circle-outline"
                              size={16}
                              color={brand.text}
                            />
                            <Text style={styles.actText}>Marcar vendido</Text>
                          </Pressable>
                        </>
                      ) : (
                        <Pressable
                          style={styles.act}
                          onPress={() => void changeStatus(it.id, 'active')}
                        >
                          <Ionicons name="refresh-outline" size={16} color={brand.text} />
                          <Text style={styles.actText}>Reativar</Text>
                        </Pressable>
                      )}
                      <Pressable
                        style={styles.act}
                        disabled={rowBusy}
                        onPress={() => confirmRemove(it.id)}
                      >
                        <Ionicons name="trash-outline" size={16} color={brand.danger} />
                        <Text style={[styles.actText, { color: brand.danger }]}>Remover</Text>
                      </Pressable>
                    </View>

                    {boostFor === it.id ? (
                      <View style={styles.boostPanel}>
                        <Text style={styles.boostLabel}>Promover com saldo:</Text>
                        {plans.length === 0 ? (
                          <Text style={styles.muted}>A carregar planos…</Text>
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
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </>
        ) : (
          <>
            <Text style={styles.sectionTitle}>A minha atividade</Text>
            <View style={styles.statsRow}>
              <Stat n={favCount} label="Favoritos" />
            </View>
            <Pressable
              style={styles.sellBox}
              onPress={() => router.push('/publicar')}
              accessibilityRole="button"
            >
              <Ionicons name="storefront-outline" size={22} color={brand.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.sellTitle}>Vender no Nhonga</Text>
                <Text style={styles.notifyHint}>
                  Publique o seu primeiro anúncio. É grátis e leva poucos minutos.
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={brand.muted} />
            </Pressable>
          </>
        )}

        <Pressable style={styles.secondary} onPress={onSignOut}>
          <Text style={styles.secondaryText}>Terminar sessão</Text>
        </Pressable>
        <Pressable
          style={styles.secondary}
          onPress={onDeleteAccount}
          accessibilityRole="button"
          accessibilityHint="Elimina a conta de forma permanente"
        >
          <Text style={[styles.secondaryText, { color: '#b42318' }]}>Eliminar a minha conta</Text>
        </Pressable>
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
          Entrar ou criar conta
        </Text>
        <View style={styles.onbSteps}>
          <View style={[styles.onbStep, step === 'phone' && styles.onbStepOn]}>
            <Text style={[styles.onbStepText, step === 'phone' && styles.onbStepTextOn]}>
              1. O seu número
            </Text>
          </View>
          <View style={[styles.onbStep, step === 'code' && styles.onbStepOn]}>
            <Text style={[styles.onbStepText, step === 'code' && styles.onbStepTextOn]}>
              2. Código por SMS
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.onbCard}>
        {step === 'phone' ? (
          <>
            <Text style={styles.onbLead}>Introduza o seu número e enviamos um código por SMS.</Text>
            <Text style={styles.onbLabel}>Telemóvel</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              placeholder="84 123 4567"
              placeholderTextColor={brand.muted}
              keyboardType="phone-pad"
              accessibilityLabel="Telemóvel"
            />
            <Text style={styles.onbHint}>9 dígitos, começa por 8</Text>
            <Pressable style={styles.onbCta} onPress={onRequest} disabled={busy}>
              <Text style={styles.onbCtaText}>{busy ? 'A enviar…' : 'Enviar código'}</Text>
            </Pressable>
            {providers.length > 0 ? (
              <>
                <View style={styles.orRow}>
                  <View style={styles.orLine} />
                  <Text style={styles.orText}>ou</Text>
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
                    <Text style={styles.socialText}>{PROVIDER_LABEL[p]}</Text>
                  </Pressable>
                ))}
              </>
            ) : null}
          </>
        ) : (
          <>
            <Text style={styles.onbLead}>Enviámos um código para {phone}.</Text>
            {devCode ? <Text style={styles.dev}>Código de teste: {devCode}</Text> : null}
            <Text style={styles.onbLabel}>Código</Text>
            <TextInput
              style={[styles.input, styles.onbCode]}
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              placeholderTextColor={brand.muted}
              keyboardType="number-pad"
              accessibilityLabel="Código"
            />
            <Pressable style={styles.onbCta} onPress={onVerify} disabled={busy}>
              <Text style={styles.onbCtaText}>{busy ? 'A verificar…' : 'Confirmar'}</Text>
            </Pressable>
            <Pressable onPress={() => setStep('phone')}>
              <Text style={styles.link}>Usar outro número</Text>
            </Pressable>
          </>
        )}

        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
      <View style={styles.onbPerks}>
        {[
          'Publique anúncios grátis, em minutos',
          'Guarde favoritos e pesquisas',
          'Fale com vendedores por mensagem',
        ].map((x) => (
          <View key={x} style={styles.onbPerk}>
            <Ionicons name="checkmark-circle" size={20} color={brand.primaryBright} />
            <Text style={styles.onbPerkText}>{x}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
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
  return s === 'active' ? 'Activo' : s === 'sold' ? 'Vendido' : s === 'archived' ? 'Arquivado' : s;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: space.xl, gap: space.md, backgroundColor: brand.bg },
  content: { padding: space.lg, gap: space.md },
  title: { fontSize: 20, fontWeight: '700', color: brand.text },
  hello: { fontSize: 20, fontWeight: '700', color: brand.text },
  muted: { color: brand.muted },
  idRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 20 },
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
  statsRow: { flexDirection: 'row', gap: space.sm },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.md,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    borderWidth: 1,
    borderColor: brand.border,
  },
  statN: { fontSize: 18, fontWeight: '800', color: brand.text },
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
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    borderWidth: 1,
    borderColor: brand.border,
    ...shadow.sm,
  },
  sellTitle: { fontSize: 14, fontWeight: '700', color: brand.text },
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
  primary: {
    height: 48,
    borderRadius: radius.md,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondary: {
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.md,
  },
  secondaryText: { color: brand.text, fontWeight: '600' },
  notifyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    borderWidth: 1,
    borderColor: brand.border,
  },
  notifyTitle: { color: brand.text, fontWeight: '600', fontSize: 14 },
  notifyHint: { color: brand.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  notifyAction: { color: brand.primary, fontWeight: '700' },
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
});
