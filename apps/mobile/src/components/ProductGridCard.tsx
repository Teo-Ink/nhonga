import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatMZN, type ProductListItem } from '@/lib/api';
import { photoUri, useDataSaver } from '@/lib/data-saver';
import { FavoriteButton } from './FavoriteButton';
import { postedLabel } from '@/lib/posted';
import { brand, radius, space, shadow } from '@/lib/theme';
import { t } from '@/lib/i18n';

// A single listing card for the lists (home, favourites, shop). Keeps `flex: 1`
// so it fills its column, with a max width so a lone card on a tablet stays tidy.
// `wide`: the card is alone on its row (phones), so it takes the whole width,
// with a larger photo and larger text.
export function ProductGridCard({
  item,
  onPress,
  wide = false,
}: {
  item: ProductListItem;
  onPress: () => void;
  wide?: boolean;
}) {
  const meta = [item.location, postedLabel(item.postedAt)].filter(Boolean).join(' · ');
  // A photo as wide as the screen needs a larger copy than a grid card.
  const photo = photoUri(item.image?.url, wide ? 'wide' : 'card', useDataSaver());
  return (
    <Pressable
      // A link (it opens the listing), so the heart button inside it is not a
      // button within a button.
      accessibilityRole="link"
      accessibilityLabel={`${item.title}, ${formatMZN(item.priceCents)}`}
      style={({ pressed }) => [
        styles.card,
        wide && styles.cardWide,
        pressed && { transform: [{ scale: wide ? 0.985 : 0.97 }], opacity: 0.92 },
      ]}
      onPress={onPress}
    >
      <View style={[styles.media, wide && styles.mediaWide]}>
        {photo ? <Image source={{ uri: photo }} style={styles.image} resizeMode="cover" /> : null}
        {item.featured ? (
          <View style={styles.featured}>
            <Ionicons name="star" size={10} color="#fff" />
            <Text style={styles.featuredText}>{t('Destaque')}</Text>
          </View>
        ) : null}
        {item.discountPercent ? (
          <View style={[styles.badge, item.featured && styles.badgeBelow]}>
            <Text style={styles.badgeText}>-{item.discountPercent}%</Text>
          </View>
        ) : null}
        <FavoriteButton productId={item.id} />
      </View>
      {/* A white card with the title over the price, as in the large
          marketplace apps. */}
      <View style={[styles.body, wide && styles.bodyWide]}>
        <Text style={[styles.title, wide && styles.titleWide]} numberOfLines={2}>
          {item.title}
        </Text>
        <Text style={[styles.price, wide && styles.priceWide]}>{formatMZN(item.priceCents)}</Text>
        {meta ? (
          <Text style={[styles.meta, wide && styles.metaWide]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    marginBottom: space.sm,
    maxWidth: 260,
    backgroundColor: brand.white,
    borderRadius: radius.md,
    overflow: 'hidden',
    ...shadow.sm,
  },
  cardWide: { maxWidth: undefined, marginBottom: space.md, borderRadius: radius.lg },
  media: {
    aspectRatio: 1,
    overflow: 'hidden',
    backgroundColor: brand.surfaceSunken,
  },
  // Wider than tall, so the next listing still shows at the bottom of the screen.
  mediaWide: { aspectRatio: 4 / 3 },
  body: { paddingHorizontal: space.sm, paddingTop: 6, paddingBottom: space.sm },
  bodyWide: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.md },
  image: { width: '100%', height: '100%' },
  badge: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: brand.accent,
    borderRadius: radius.md,
    paddingHorizontal: 8,
    paddingVertical: 3,
    ...shadow.sm,
  },
  badgeText: { color: brand.ink, fontWeight: '800', fontSize: 11, letterSpacing: 0.2 },
  badgeBelow: { top: 34 },
  featured: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: brand.primary,
    borderRadius: radius.md,
    paddingHorizontal: 7,
    paddingVertical: 2,
    ...shadow.sm,
  },
  featuredText: { color: '#fff', fontWeight: '800', fontSize: 10, letterSpacing: 0.2 },
  title: { fontSize: 13.5, lineHeight: 18, color: brand.text, minHeight: 36 },
  price: {
    marginTop: 4,
    fontSize: 16,
    fontWeight: '800',
    color: brand.text,
    letterSpacing: -0.2,
  },
  meta: { marginTop: 2, fontSize: 11.5, color: brand.muted },
  titleWide: { fontSize: 16, lineHeight: 21, minHeight: 0 },
  priceWide: { fontSize: 20 },
  metaWide: { marginTop: 4, fontSize: 13 },
});
