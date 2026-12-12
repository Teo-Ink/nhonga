import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { type ProductListItem } from '@/lib/api';
import { photoUri, useDataSaver } from '@/lib/data-saver';
import { pickCovers } from '@/lib/home-modules';
import { brand, radius, shadow, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

type IconName = keyof typeof Ionicons.glyphMap;
export interface Shortcut {
  slug: string;
  label: string;
  icon: IconName;
}

// Round category shortcuts under the search, in one row that scrolls sideways
// (the pattern of the large marketplace apps: one tap into a category).
export function CategoryShortcuts({
  items,
  onPick,
}: {
  items: Shortcut[];
  onPick: (slug: string) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.shortcuts}
      style={styles.shortcutsBar}
    >
      {items.map((c) => (
        <Pressable
          key={c.slug}
          onPress={() => onPick(c.slug)}
          style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={c.label}
        >
          <View style={styles.shortcutIcon}>
            <Ionicons name={c.icon} size={26} color={brand.primary} />
          </View>
          <Text style={styles.shortcutLabel} numberOfLines={1}>
            {c.label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

// "Mais procurados": three categories side by side, each with the newest
// photo found in the feed already on screen (no extra request).
export function PopularPicks({
  picks,
  items,
  onPick,
}: {
  picks: Shortcut[];
  items: ProductListItem[];
  onPick: (slug: string) => void;
}) {
  const saver = useDataSaver();
  const covers = pickCovers(
    items,
    picks.map((p) => p.slug),
  );
  return (
    <View style={styles.module}>
      <Text style={styles.moduleTitle} accessibilityRole="header">
        {t('Mais procurados')}
      </Text>
      <View style={styles.picks}>
        {picks.map((p) => {
          const cover = photoUri(covers[p.slug], 'card', saver);
          return (
            <Pressable
              key={p.slug}
              onPress={() => onPick(p.slug)}
              style={({ pressed }) => [styles.pick, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={t('Mais procurados: {name}', { name: p.label })}
            >
              <View style={styles.pickMedia}>
                {cover ? (
                  <Image source={{ uri: cover }} style={styles.pickImage} resizeMode="cover" />
                ) : (
                  <Ionicons name={p.icon} size={34} color={brand.primary} />
                )}
              </View>
              <Text style={styles.pickLabel} numberOfLines={1}>
                {p.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// Three reasons to trust the site, on one thin line instead of three boxes.
export function TrustStrip({ items }: { items: { title: string; icon: IconName }[] }) {
  return (
    <View style={styles.trust}>
      {items.map((x) => (
        <View key={x.title} style={styles.trustItem}>
          <Ionicons name={x.icon} size={15} color={brand.primary} />
          <Text style={styles.trustText} numberOfLines={2}>
            {x.title}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  shortcutsBar: { flexGrow: 0, marginHorizontal: -space.md, marginBottom: space.md },
  shortcuts: { paddingHorizontal: space.md, gap: space.sm },
  shortcut: { width: 68, alignItems: 'center', gap: 6 },
  shortcutIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: brand.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.sm,
  },
  shortcutLabel: { fontSize: 12, fontWeight: '600', color: brand.text },
  module: {
    backgroundColor: brand.white,
    borderRadius: radius.lg,
    padding: space.md,
    marginBottom: space.md,
    ...shadow.sm,
  },
  moduleTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: brand.text,
    letterSpacing: -0.2,
    marginBottom: space.sm,
  },
  picks: { flexDirection: 'row', gap: space.sm },
  pick: { flex: 1, gap: 6 },
  pickMedia: {
    aspectRatio: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: brand.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickImage: { width: '100%', height: '100%' },
  pickLabel: { fontSize: 13, fontWeight: '700', color: brand.text },
  trust: {
    flexDirection: 'row',
    gap: space.sm,
    backgroundColor: brand.white,
    borderRadius: radius.lg,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    marginBottom: space.lg,
    ...shadow.sm,
  },
  trustItem: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  trustText: { flex: 1, fontSize: 11.5, fontWeight: '600', color: brand.text, lineHeight: 14 },
});
