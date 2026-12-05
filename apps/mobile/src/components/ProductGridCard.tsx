import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatMZN, type ProductListItem } from '@/lib/api';
import { FavoriteButton } from './FavoriteButton';
import { postedLabel } from '@/lib/posted';
import { brand, radius, space, shadow } from '@/lib/theme';

// A single listing card for the grids (home + favourites). Keeps `flex: 1` so it
// fills its column, with a max width so a lone card on a wide screen stays tidy.
export function ProductGridCard({ item, onPress }: { item: ProductListItem; onPress: () => void }) {
  const meta = [item.location, postedLabel(item.postedAt)].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${formatMZN(item.priceCents)}`}
      style={({ pressed }) => [
        styles.card,
        pressed && { transform: [{ scale: 0.97 }], opacity: 0.92 },
      ]}
      onPress={onPress}
    >
      <View style={styles.media}>
        {item.image ? (
          <Image source={{ uri: item.image.url }} style={styles.image} resizeMode="cover" />
        ) : null}
        {item.featured ? (
          <View style={styles.featured}>
            <Ionicons name="star" size={10} color="#fff" />
            <Text style={styles.featuredText}>Destaque</Text>
          </View>
        ) : null}
        {item.discountPercent ? (
          <View style={[styles.badge, item.featured && styles.badgeBelow]}>
            <Text style={styles.badgeText}>-{item.discountPercent}%</Text>
          </View>
        ) : null}
        <FavoriteButton productId={item.id} />
      </View>
      {/* Price first, like the website: it is what people compare. */}
      <Text style={styles.price}>{formatMZN(item.priceCents)}</Text>
      <Text style={styles.title} numberOfLines={2}>
        {item.title}
      </Text>
      {meta ? (
        <Text style={styles.meta} numberOfLines={1}>
          {meta}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, marginBottom: space.md, maxWidth: 260 },
  media: {
    aspectRatio: 4 / 3,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: brand.surfaceSunken,
    ...shadow.sm,
  },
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
  price: {
    marginTop: space.sm,
    fontSize: 17,
    fontWeight: '800',
    color: brand.text,
    letterSpacing: -0.2,
  },
  title: { marginTop: 2, fontSize: 14, lineHeight: 19, color: brand.text },
  meta: { marginTop: 4, fontSize: 12, color: brand.muted },
});
