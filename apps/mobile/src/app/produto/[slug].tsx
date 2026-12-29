import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  API_URL,
  getProduct,
  listProducts,
  recordEvent,
  reportListing,
  revealContact,
  formatMZN,
  priceLabel,
  type ReportReason,
  type ProductDetail,
  type ProductListItem,
} from '@/lib/api';
import { ImageGallery } from '@/components/ImageGallery';
import { listingUrl, shareCardUrl, shareMessage, webUrlFor, whatsappShareUrl } from '@/lib/share';
import { ProtectedBuy } from '@/components/purchases/ProtectedBuy';
import { ProductGridCard } from '@/components/ProductGridCard';
import { Skeleton } from '@/components/Skeleton';
import { useFavorites } from '@/lib/favorites';
import { postedLabel } from '@/lib/posted';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';
import { PhoneTrust } from '@/components/PhoneTrust';
import { specLabel, specValue } from '@/lib/spec-label';

const WEB_URL = webUrlFor(API_URL, process.env.EXPO_PUBLIC_WEB_URL);

// Shrinks a button slightly while pressed for tactile feedback.
const pressed = ({ pressed: p }: { pressed: boolean }) =>
  p ? { transform: [{ scale: 0.98 }], opacity: 0.92 } : null;

// Favourite toggle for the header bar (white heart, red when saved).
function HeaderHeart({ productId }: { productId: string }) {
  const { isFavorite, toggle } = useFavorites();
  const on = isFavorite(productId);
  return (
    <Pressable
      onPress={() => toggle(productId)}
      hitSlop={10}
      accessibilityLabel={on ? t('Remover dos favoritos') : t('Guardar nos favoritos')}
      style={(s) => [{ paddingHorizontal: space.sm }, pressed(s)]}
    >
      <Ionicons
        name={on ? 'heart' : 'heart-outline'}
        size={24}
        color={on ? brand.primaryBright : brand.text}
      />
    </Pressable>
  );
}

export default function ProductScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [similar, setSimilar] = useState<ProductListItem[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!slug) return;
    setProduct(null);
    setSimilar([]);
    getProduct(String(slug))
      .then(setProduct)
      .catch(() => setError(true));
  }, [slug]);

  // Once the product is known, pull other listings in the same category.
  const categorySlug = product?.category.slug;
  const currentId = product?.id;
  useEffect(() => {
    if (!categorySlug || !currentId) return;
    void listProducts({ category: categorySlug, limit: 12 })
      .then((r) => setSimilar((r.items ?? []).filter((p) => p.id !== currentId).slice(0, 10)))
      .catch(() => setSimilar([]));
  }, [categorySlug, currentId]);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>{t('Anúncio não encontrado.')}</Text>
      </View>
    );
  }
  if (!product) {
    return (
      <ScrollView style={{ backgroundColor: brand.bg }} contentContainerStyle={styles.content}>
        <Skeleton style={styles.skelGallery} />
        <Skeleton style={styles.skelTitle} />
        <Skeleton style={styles.skelPrice} />
        <Skeleton style={styles.skelSeller} />
        <Skeleton style={styles.skelBtn} />
        <Skeleton style={styles.skelBtn} />
      </ScrollView>
    );
  }

  const gallery =
    product.images && product.images.length > 0
      ? product.images
      : product.image
        ? [product.image]
        : [];
  // "Preço" and "Negociável" are shown with the price, not in the table.
  const specs = Object.entries(product.attributes ?? {}).filter(
    ([k]) => k !== 'Preço' && k !== 'Negociável',
  );
  const price = priceLabel(product.priceCents, product.attributes);
  const negotiable = /^sim$/i.test(product.attributes?.['Negociável'] ?? '');
  const views = product.stats?.views ?? 0;
  const posted = postedLabel(product.postedAt);
  const since = product.vendor.memberSince
    ? new Date(product.vendor.memberSince).getFullYear()
    : null;
  const sellerLine =
    since && Number.isFinite(since) && since < new Date().getFullYear()
      ? t('No Nhonga desde {year}', { year: since })
      : t('Novo no Nhonga');
  const channels = product.vendor.contact;

  // The number is not part of the listing data (PRIV-01): ask for it on tap.
  async function numbers() {
    if (!product) return null;
    const n = await revealContact({ productSlug: product.slug });
    if (!n)
      Alert.alert(
        t('Contacto'),
        t('Não foi possível mostrar o contacto agora. Tente mais tarde ou envie uma mensagem.'),
      );
    return n;
  }
  async function openWhatsApp() {
    const n = await numbers();
    if (!n?.whatsapp || !product) return;
    const msg = t('Olá, vi o seu anúncio no Nhonga: {title}, {price}. Ainda está disponível?', {
      title: product.title,
      price,
    });
    void Linking.openURL(`https://wa.me/${n.whatsapp}?text=${encodeURIComponent(msg)}`);
  }
  async function call() {
    const n = await numbers();
    if (!n?.phone) return;
    void Linking.openURL(`tel:+${n.phone}`);
  }
  // GROW-01: the link is the website's, so people without the app see the
  // listing; WhatsApp comes first, and the share picture can be saved for a
  // WhatsApp Status.
  function share() {
    if (!product) return;
    recordEvent(product.slug, 'share');
    const url = listingUrl(WEB_URL, product.slug);
    const text = shareMessage(product.title, price, url);
    Alert.alert(t('Partilhar anúncio'), undefined, [
      { text: t('WhatsApp'), onPress: () => void Linking.openURL(whatsappShareUrl(text)) },
      {
        text: t('Imagem para o Estado'),
        onPress: () => void Linking.openURL(shareCardUrl(WEB_URL, product.slug)),
      },
      {
        text: t('Outras apps'),
        onPress: () =>
          void Share.share({ message: text, url, title: product.title }).catch(() => {}),
      },
      { text: t('Cancelar'), style: 'cancel' },
    ]);
  }

  const hasContact = Boolean(channels?.whatsapp || channels?.phone);

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: t('Anúncio'),
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => void share()}
                hitSlop={10}
                accessibilityLabel={t('Partilhar anúncio')}
                style={(st) => [{ paddingHorizontal: space.sm }, pressed(st)]}
              >
                <Ionicons name="share-social-outline" size={22} color={brand.text} />
              </Pressable>
              <HeaderHeart productId={product.id} />
            </View>
          ),
        }}
      />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <ImageGallery images={gallery} flush />

        {/* Price block: price first, then what it is, then where and when. */}
        <View style={styles.block}>
          <View style={styles.priceRow}>
            <Text style={styles.price}>{price}</Text>
            {product.compareAtCents ? (
              <Text style={styles.was}>{formatMZN(product.compareAtCents)}</Text>
            ) : null}
            {negotiable ? (
              <View style={styles.tag}>
                <Text style={styles.tagText}>{t('Negociável')}</Text>
              </View>
            ) : null}
          </View>
          <PhoneTrust product={product} />
          <Text style={styles.title} accessibilityRole="header">
            {product.title}
          </Text>
          <View style={styles.facts}>
            {product.location ? <Fact icon="location-outline" text={product.location} /> : null}
            {posted ? <Fact icon="time-outline" text={posted} /> : null}
            {views > 0 ? (
              <Fact
                icon="eye-outline"
                text={views === 1 ? t('1 visualização') : t('{n} visualizações', { n: views })}
              />
            ) : null}
          </View>
          <Pressable
            onPress={() =>
              router.navigate({ pathname: '/', params: { category: product.category.slug } })
            }
            accessibilityRole="link"
            accessibilityLabel={t('Ver mais em {name}', { name: product.category.name })}
            style={styles.crumb}
          >
            <Ionicons name="pricetag-outline" size={13} color={brand.primary} />
            <Text style={styles.crumbText}>{product.category.name}</Text>
            <Ionicons name="chevron-forward" size={12} color={brand.primary} />
          </Pressable>
        </View>

        {specs.length > 0 ? (
          <View style={styles.block}>
            <Text style={styles.sectionTitle}>{t('Detalhes')}</Text>
            <View style={styles.specGrid}>
              {specs.map(([k, v]) => (
                <View style={styles.spec} key={k}>
                  <Text style={styles.specKey}>{specLabel(k)}</Text>
                  <Text style={styles.specVal}>{specValue(k, v)}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {product.description ? (
          <View style={styles.block}>
            <Text style={styles.sectionTitle}>{t('Descrição')}</Text>
            <Text style={styles.desc}>{product.description}</Text>
          </View>
        ) : null}

        <View style={styles.block}>
          <View style={styles.sellerRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {product.vendor.displayName.trim().charAt(0).toUpperCase() || 'N'}
              </Text>
            </View>
            <View style={styles.sellerBody}>
              <View style={styles.sellerNameRow}>
                <Text style={styles.sellerName} numberOfLines={1}>
                  {product.vendor.displayName}
                </Text>
                {product.vendor.isVerified ? (
                  <Ionicons
                    name="shield-checkmark"
                    size={16}
                    color={brand.primary}
                    accessibilityLabel={t('Vendedor verificado')}
                  />
                ) : null}
                {product.vendor.isPro ? (
                  <View style={styles.proTag}>
                    <Text style={styles.proTagText}>{t('Pro')}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.sellerSub}>{sellerLine}</Text>
            </View>
            <Pressable
              style={(st) => [styles.shopBtn, pressed(st)]}
              onPress={() =>
                router.push({ pathname: '/loja/[slug]', params: { slug: product.vendor.slug } })
              }
              accessibilityRole="link"
              accessibilityLabel={t('Ver a loja de {name}', { name: product.vendor.displayName })}
            >
              <Text style={styles.shopBtnText}>{t('Ver loja')}</Text>
            </Pressable>
          </View>
          <View style={styles.safeBox}>
            <Ionicons name="shield-checkmark-outline" size={18} color={brand.primary} />
            <Text style={styles.safe}>
              {t(
                t(
                  'Encontre-se num local público e verifique o produto antes de pagar. Nunca envie dinheiro adiantado nem partilhe códigos ou PIN.',
                ),
              )}
            </Text>
          </View>
          <Pressable
            style={(st) => [styles.reportBtn, pressed(st)]}
            onPress={() => askReport(product.slug)}
            accessibilityRole="button"
            accessibilityLabel={t('Denunciar este anúncio')}
          >
            <Ionicons name="flag-outline" size={15} color={brand.muted} />
            <Text style={styles.reportText}>{t('Denunciar anúncio')}</Text>
          </Pressable>
        </View>

        <ProtectedBuy slug={product.slug} />

        {similar.length > 0 ? (
          <View style={styles.similar}>
            <View style={styles.similarHead}>
              <Text style={styles.similarTitle}>{t('Também lhe pode interessar')}</Text>
              <Pressable
                style={(s) => [styles.seeAll, pressed(s)]}
                onPress={() =>
                  router.navigate({ pathname: '/', params: { category: product.category.slug } })
                }
                accessibilityRole="link"
                accessibilityLabel={t('Ver mais em {name}', { name: product.category.name })}
              >
                <Text style={styles.seeAllText}>{t('Ver mais')}</Text>
                <Ionicons name="chevron-forward" size={14} color={brand.primary} />
              </Pressable>
            </View>
            {/* The same two-column cards as the home feed. */}
            <View style={styles.grid}>
              {similar.slice(0, 6).map((item) => (
                <View style={styles.gridCell} key={item.id}>
                  <ProductGridCard
                    item={item}
                    onPress={() =>
                      router.push({ pathname: '/produto/[slug]', params: { slug: item.slug } })
                    }
                  />
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Contact is always one tap away, whatever the scroll position. */}
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.sm) }]}>
        <View style={styles.barRow}>
          <Pressable
            style={(st) => [styles.barIcon, pressed(st)]}
            onPress={() =>
              router.push({ pathname: '/loja/[slug]', params: { slug: product.vendor.slug } })
            }
            accessibilityRole="link"
            accessibilityLabel={t('Ver a loja de {name}', { name: product.vendor.displayName })}
          >
            <Ionicons name="storefront-outline" size={22} color={brand.text} />
            <Text style={styles.barIconText}>{t('Loja')}</Text>
          </Pressable>
          <Pressable
            style={(st) => [styles.barIcon, pressed(st)]}
            onPress={() =>
              router.push({
                pathname: '/mensagens/novo',
                params: {
                  vendor: product.vendor.slug,
                  product: product.slug,
                  title: product.title,
                  seller: product.vendor.displayName,
                },
              })
            }
            accessibilityRole="button"
            accessibilityLabel={t('Enviar mensagem a {name}', { name: product.vendor.displayName })}
          >
            <Ionicons name="chatbubble-outline" size={22} color={brand.text} />
            <Text style={styles.barIconText}>{t('Mensagem')}</Text>
          </Pressable>
          {hasContact ? (
            <View style={styles.barBtns}>
              {channels?.whatsapp ? (
                <Pressable
                  style={(st) => [styles.barBtn, styles.wa, pressed(st)]}
                  onPress={() => void openWhatsApp()}
                  accessibilityRole="button"
                  accessibilityLabel={t('Contactar pelo WhatsApp')}
                >
                  <Ionicons name="logo-whatsapp" size={19} color="#fff" />
                  <Text style={styles.barBtnText}>{t('WhatsApp')}</Text>
                </Pressable>
              ) : null}
              {channels?.phone ? (
                <Pressable
                  style={(st) => [styles.barBtn, styles.call, pressed(st)]}
                  onPress={() => void call()}
                  accessibilityRole="button"
                  accessibilityLabel={t('Ligar ao vendedor')}
                >
                  <Ionicons name="call" size={17} color="#fff" />
                  <Text style={styles.barBtnText}>{t('Ligar')}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <Text style={styles.barNone}>{t('Este vendedor não deixou contacto.')}</Text>
          )}
        </View>
      </View>
    </View>
  );
}

type IconName = keyof typeof Ionicons.glyphMap;

/** One short fact under the title: where, when, how many views. */
function Fact({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.fact}>
      <Ionicons name={icon} size={14} color={brand.muted} />
      <Text style={styles.factText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  muted: { color: brand.muted },
  skelGallery: { width: '100%', aspectRatio: 1, borderRadius: radius.lg },
  skelTitle: { marginTop: space.md, height: 22, width: '80%', borderRadius: radius.sm },
  skelPrice: { marginTop: space.sm, height: 24, width: '40%', borderRadius: radius.sm },
  skelSeller: { marginTop: space.sm, height: 16, width: '55%', borderRadius: radius.sm },
  skelBtn: { marginTop: space.sm, height: 50, width: '100%', borderRadius: radius.md },
  screen: { flex: 1, backgroundColor: brand.bg },
  scroll: { flex: 1 },
  // Full-width white blocks on the grey page, 8px apart (UX-16).
  content: {
    paddingBottom: space.lg,
    gap: space.sm,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  block: {
    backgroundColor: brand.white,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: space.sm,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  priceRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  price: { fontSize: 26, fontWeight: '800', color: brand.primary, letterSpacing: -0.6 },
  was: { fontSize: 15, color: brand.muted, textDecorationLine: 'line-through' },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: brand.primaryTint,
  },
  tagText: { fontSize: 12, fontWeight: '700', color: brand.primaryDark },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: brand.text },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 4 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  factText: { fontSize: 13, color: brand.muted },
  crumb: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: brand.primaryTint,
  },
  crumbText: { fontSize: 13, color: brand.primaryDark, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: brand.text },
  specGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  spec: { width: '50%', paddingHorizontal: 4, paddingVertical: 6 },
  specKey: { fontSize: 12, color: brand.muted },
  specVal: { fontSize: 15, color: brand.text, fontWeight: '600', marginTop: 1 },
  desc: { fontSize: 15, lineHeight: 22, color: brand.text },
  sellerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: radius.pill,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontSize: 18, fontWeight: '800' },
  sellerBody: { flex: 1, gap: 2 },
  sellerNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sellerName: { fontSize: 15, fontWeight: '700', color: brand.text, flexShrink: 1 },
  sellerSub: { fontSize: 13, color: brand.muted },
  proTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.sm,
    backgroundColor: brand.accent,
  },
  proTagText: { fontSize: 11, fontWeight: '800', color: brand.ink },
  shopBtn: {
    minHeight: 36,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shopBtnText: { color: brand.primary, fontWeight: '700', fontSize: 14 },
  safeBox: {
    flexDirection: 'row',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: brand.primaryTint,
  },
  safe: { flex: 1, fontSize: 12.5, color: brand.text, lineHeight: 18 },
  reportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    minHeight: 40,
  },
  reportText: { fontSize: 13, color: brand.muted },
  similar: { paddingHorizontal: space.md, paddingTop: space.sm },
  similarHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.sm,
    paddingHorizontal: 4,
  },
  similarTitle: { fontSize: 16, fontWeight: '800', color: brand.text },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: space.xs },
  seeAllText: { color: brand.primary, fontWeight: '700', fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  gridCell: { width: '50%', paddingHorizontal: 4 },
  bar: {
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    backgroundColor: brand.white,
    borderTopWidth: 1,
    borderTopColor: brand.border,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  barIcon: { width: 62, alignItems: 'center', justifyContent: 'center', gap: 1 },
  barIconText: { fontSize: 11, color: brand.text, fontWeight: '600' },
  barBtns: { flex: 1, flexDirection: 'row', gap: space.sm },
  barBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    height: 46,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  barNone: { flex: 1, color: brand.muted, textAlign: 'center', paddingVertical: space.sm },
  // WhatsApp green, darkened so white text passes 4.5:1.
  wa: { backgroundColor: '#15803D' },
  call: { backgroundColor: brand.primary },
});

/** Report flow (P0-18): pick a reason, send, thank. */
function askReport(slug: string): void {
  const send = (reason: ReportReason) => {
    reportListing(slug, reason)
      .then(() => Alert.alert(t('Obrigado'), t('A equipa Nhonga vai rever este anúncio.')))
      .catch(() => Alert.alert(t('Denúncia'), t('Não foi possível enviar. Tente de novo.')));
  };
  Alert.alert(t('Denunciar anúncio'), t('Qual é o problema?'), [
    { text: t('Burla ou fraude'), onPress: () => send('fraud') },
    { text: t('Produto proibido'), onPress: () => send('prohibited') },
    { text: t('Spam ou repetido'), onPress: () => send('spam') },
    { text: t('Ofensivo'), onPress: () => send('offensive') },
    { text: t('Cancelar'), style: 'cancel' },
  ]);
}
