import { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ExpoLinking from 'expo-linking';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  imageUri,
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
import { Skeleton } from '@/components/Skeleton';
import { useFavorites } from '@/lib/favorites';
import { postedLabel } from '@/lib/posted';
import { brand, radius, space, shadow } from '@/lib/theme';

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
      accessibilityLabel={on ? 'Remover dos favoritos' : 'Guardar nos favoritos'}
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
        <Text style={styles.muted}>Anúncio não encontrado.</Text>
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
  const meta = [
    product.location,
    postedLabel(product.postedAt),
    views > 0 ? `${views} ${views === 1 ? 'visualização' : 'visualizações'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const since = product.vendor.memberSince
    ? new Date(product.vendor.memberSince).getFullYear()
    : null;
  const sellerLine =
    since && Number.isFinite(since) && since < new Date().getFullYear()
      ? `No Nhonga desde ${since}`
      : 'Novo no Nhonga';
  const channels = product.vendor.contact;

  // The number is not part of the listing data (PRIV-01): ask for it on tap.
  async function numbers() {
    if (!product) return null;
    const n = await revealContact({ productSlug: product.slug });
    if (!n)
      Alert.alert(
        'Contacto',
        'Não foi possível mostrar o contacto agora. Tente mais tarde ou envie uma mensagem.',
      );
    return n;
  }
  async function openWhatsApp() {
    const n = await numbers();
    if (!n?.whatsapp || !product) return;
    const msg = `Olá, vi o seu anúncio no Nhonga: ${product.title}, ${price}. Ainda está disponível?`;
    void Linking.openURL(`https://wa.me/${n.whatsapp}?text=${encodeURIComponent(msg)}`);
  }
  async function call() {
    const n = await numbers();
    if (!n?.phone) return;
    void Linking.openURL(`tel:+${n.phone}`);
  }
  async function share() {
    if (!product) return;
    recordEvent(product.slug, 'share');
    // Deep link that reopens this exact listing (nhonga://produto/slug on a
    // device, the web URL on Expo web).
    const url = ExpoLinking.createURL(`/produto/${product.slug}`);
    try {
      await Share.share({
        message: `${product.title} — ${price} · Nhonga\n${url}`,
        url,
        title: product.title,
      });
    } catch {
      /* cancelled */
    }
  }

  const hasContact = Boolean(channels?.whatsapp || channels?.phone);

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: 'Anúncio',
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => void share()}
                hitSlop={10}
                accessibilityLabel="Partilhar anúncio"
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
        <ImageGallery images={gallery} />

        <Pressable
          onPress={() =>
            router.navigate({ pathname: '/', params: { category: product.category.slug } })
          }
          accessibilityRole="link"
          accessibilityLabel={`Ver mais em ${product.category.name}`}
          style={styles.crumb}
        >
          <Text style={styles.crumbText}>{product.category.name}</Text>
          <Ionicons name="chevron-forward" size={12} color={brand.muted} />
        </Pressable>

        {/* Price first, then what it is, then where and when (UX-15). */}
        <View style={styles.priceRow}>
          <Text style={styles.price}>{price}</Text>
          {product.compareAtCents ? (
            <Text style={styles.was}>{formatMZN(product.compareAtCents)}</Text>
          ) : null}
          {negotiable ? (
            <View style={styles.tag}>
              <Text style={styles.tagText}>Negociável</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {product.title}
        </Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}

        {product.description ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Descrição</Text>
            <Text style={styles.desc}>{product.description}</Text>
          </View>
        ) : null}

        {specs.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Detalhes</Text>
            {specs.map(([k, v]) => (
              <View style={styles.specRow} key={k}>
                <Text style={styles.specKey}>{k}</Text>
                <Text style={styles.specVal}>{v}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Vendedor</Text>
          <Pressable
            style={(st) => [styles.sellerCard, pressed(st)]}
            onPress={() =>
              router.push({ pathname: '/loja/[slug]', params: { slug: product.vendor.slug } })
            }
            accessibilityRole="link"
            accessibilityLabel={`Ver a loja de ${product.vendor.displayName}`}
          >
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
                    accessibilityLabel="Vendedor verificado"
                  />
                ) : null}
                {product.vendor.isPro ? (
                  <View style={styles.proTag}>
                    <Text style={styles.proTagText}>Pro</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.sellerSub}>{sellerLine}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={brand.muted} />
          </Pressable>
        </View>

        <View style={styles.safeBox}>
          <Ionicons name="shield-checkmark-outline" size={18} color={brand.primary} />
          <Text style={styles.safe}>
            Encontre-se num local público e verifique o produto antes de pagar. Nunca envie dinheiro
            adiantado nem partilhe códigos ou PIN.
          </Text>
        </View>
        <Pressable
          style={(st) => [styles.reportBtn, pressed(st)]}
          onPress={() => askReport(product.slug)}
          accessibilityRole="button"
          accessibilityLabel="Denunciar este anúncio"
        >
          <Ionicons name="flag-outline" size={16} color={brand.muted} />
          <Text style={styles.muted}>Denunciar anúncio</Text>
        </Pressable>

        {similar.length > 0 ? (
          <View style={styles.similar}>
            <View style={styles.similarHead}>
              <Text style={styles.similarTitle}>Anúncios semelhantes</Text>
              <Pressable
                style={(s) => [styles.seeAll, pressed(s)]}
                onPress={() =>
                  router.navigate({ pathname: '/', params: { category: product.category.slug } })
                }
                accessibilityRole="link"
                accessibilityLabel={`Ver mais em ${product.category.name}`}
              >
                <Text style={styles.seeAllText}>Ver mais</Text>
                <Ionicons name="chevron-forward" size={14} color={brand.primary} />
              </Pressable>
            </View>
            <FlatList
              data={similar}
              keyExtractor={(p) => p.id}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.similarRow}
              renderItem={({ item }) => (
                <SimilarCard
                  item={item}
                  onPress={() =>
                    router.push({ pathname: '/produto/[slug]', params: { slug: item.slug } })
                  }
                />
              )}
            />
          </View>
        ) : null}
      </ScrollView>

      {/* Contact is always one tap away, whatever the scroll position. */}
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.sm) }]}>
        {hasContact ? (
          <View style={styles.barBtns}>
            {channels?.whatsapp ? (
              <Pressable
                style={(st) => [styles.barBtn, styles.wa, pressed(st)]}
                onPress={() => void openWhatsApp()}
                accessibilityRole="button"
                accessibilityLabel="Contactar pelo WhatsApp"
              >
                <Ionicons name="logo-whatsapp" size={20} color="#fff" />
                <Text style={styles.barBtnText}>WhatsApp</Text>
              </Pressable>
            ) : null}
            {channels?.phone ? (
              <Pressable
                style={(st) => [styles.barBtn, styles.call, pressed(st)]}
                onPress={() => void call()}
                accessibilityRole="button"
                accessibilityLabel="Ligar ao vendedor"
              >
                <Ionicons name="call" size={18} color="#fff" />
                <Text style={styles.barBtnText}>Ligar</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <Text style={styles.barNone}>Este vendedor não deixou contacto.</Text>
        )}
      </View>
    </View>
  );
}

// A compact fixed-width card for the horizontal "similar listings" carousel.
function SimilarCard({ item, onPress }: { item: ProductListItem; onPress: () => void }) {
  return (
    <Pressable style={(s) => [styles.simCard, pressed(s)]} onPress={onPress}>
      <View style={styles.simMedia}>
        {item.image ? (
          <Image
            source={{ uri: imageUri(item.image.url) ?? undefined }}
            style={styles.simImage}
            resizeMode="cover"
          />
        ) : null}
      </View>
      <Text style={styles.simPrice}>{formatMZN(item.priceCents)}</Text>
      <Text style={styles.simTitle} numberOfLines={2}>
        {item.title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  muted: { color: brand.muted },
  skelGallery: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.lg },
  skelTitle: { marginTop: space.md, height: 22, width: '80%', borderRadius: radius.sm },
  skelPrice: { marginTop: space.sm, height: 24, width: '40%', borderRadius: radius.sm },
  skelSeller: { marginTop: space.sm, height: 16, width: '55%', borderRadius: radius.sm },
  skelBtn: { marginTop: space.sm, height: 50, width: '100%', borderRadius: radius.md },
  screen: { flex: 1, backgroundColor: brand.bg },
  scroll: { flex: 1 },
  content: {
    padding: space.lg,
    paddingBottom: space.xl,
    gap: space.sm,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  crumb: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    alignSelf: 'flex-start',
    marginTop: space.sm,
    minHeight: 32,
  },
  crumbText: { fontSize: 13, color: brand.muted, fontWeight: '600' },
  priceRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  price: { fontSize: 28, fontWeight: '800', color: brand.text, letterSpacing: -0.6 },
  was: { fontSize: 15, color: brand.muted, textDecorationLine: 'line-through' },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: brand.primaryTint,
  },
  tagText: { fontSize: 12, fontWeight: '700', color: brand.primaryDark },
  title: { fontSize: 18, lineHeight: 24, fontWeight: '600', color: brand.text },
  meta: { fontSize: 13, color: brand.muted },
  section: {
    marginTop: space.sm,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: brand.white,
    gap: space.sm,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: brand.text },
  sellerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.white,
  },
  avatar: {
    width: 44,
    height: 44,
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
  bar: {
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    backgroundColor: brand.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    ...shadow.md,
  },
  barBtns: {
    flexDirection: 'row',
    gap: space.sm,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  barBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: space.sm,
    height: 50,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barBtnText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  barNone: { color: brand.muted, textAlign: 'center', paddingVertical: space.sm },
  wa: { backgroundColor: '#25D366' },
  call: { backgroundColor: brand.primary },
  reportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 10,
    minHeight: 44,
  },
  safeBox: {
    marginTop: space.sm,
    flexDirection: 'row',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    borderWidth: 1,
    borderColor: brand.border,
  },
  safe: { flex: 1, fontSize: 12, color: brand.muted, lineHeight: 18 },
  desc: { fontSize: 15, lineHeight: 22, color: brand.text },
  specRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: brand.border,
  },
  specKey: { color: brand.muted },
  specVal: { color: brand.text, fontWeight: '500' },
  similar: { marginTop: space.lg },
  similarHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.sm,
  },
  similarTitle: { fontSize: 16, fontWeight: '700', color: brand.text },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: space.xs },
  seeAllText: { color: brand.primary, fontWeight: '700', fontSize: 14 },
  similarRow: { gap: space.md, paddingRight: space.md },
  simCard: { width: 150 },
  simMedia: {
    width: 150,
    aspectRatio: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: brand.surfaceSunken,
    marginBottom: space.xs,
  },
  simImage: { width: '100%', height: '100%' },
  simTitle: { fontSize: 13, color: brand.text, lineHeight: 17 },
  simPrice: { fontSize: 15, fontWeight: '800', color: brand.text },
});

/** Report flow (P0-18): pick a reason, send, thank. */
function askReport(slug: string): void {
  const send = (reason: ReportReason) => {
    reportListing(slug, reason)
      .then(() => Alert.alert('Obrigado', 'A equipa Nhonga vai rever este anúncio.'))
      .catch(() => Alert.alert('Denúncia', 'Não foi possível enviar. Tente de novo.'));
  };
  Alert.alert('Denunciar anúncio', 'Qual é o problema?', [
    { text: 'Burla ou fraude', onPress: () => send('fraud') },
    { text: 'Produto proibido', onPress: () => send('prohibited') },
    { text: 'Spam ou repetido', onPress: () => send('spam') },
    { text: 'Ofensivo', onPress: () => send('offensive') },
    { text: 'Cancelar', style: 'cancel' },
  ]);
}
