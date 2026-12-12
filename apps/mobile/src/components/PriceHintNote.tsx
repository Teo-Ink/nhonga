import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatMZN, priceHint, type PriceHint } from '@/lib/api';
import { t } from '@/lib/i18n';
import { brand, radius, space } from '@/lib/theme';

// GROW-06: what similar listings ask, under the price field, as on the
// website. Waits until the title settles; shows nothing with too few listings.
export function PriceHintNote({
  category,
  title,
  onUse,
}: {
  category: string;
  title: string;
  onUse: (cents: number) => void;
}) {
  const [hint, setHint] = useState<PriceHint | null>(null);
  useEffect(() => {
    let active = true;
    setHint(null);
    if (!category || title.trim().length < 3) return;
    const timer = setTimeout(() => {
      priceHint(category, title.trim())
        .then((h) => active && setHint(h))
        .catch(() => {});
    }, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [category, title]);

  if (!hint) return null;
  return (
    <View style={styles.box} accessibilityRole="summary">
      <Text style={styles.text}>
        {t('{n} anúncios parecidos pedem entre {low} e {high}.', {
          n: hint.count,
          low: formatMZN(hint.lowCents),
          high: formatMZN(hint.highCents),
        })}
      </Text>
      <Pressable onPress={() => onUse(hint.midCents)} hitSlop={8} accessibilityRole="button">
        <Text style={styles.use}>{t('Usar {mid}', { mid: formatMZN(hint.midCents) })}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginTop: space.sm,
    padding: space.sm,
    borderRadius: radius.sm,
    backgroundColor: brand.primaryTint,
    gap: 4,
  },
  text: { color: brand.text, fontSize: 13, lineHeight: 18 },
  use: { color: brand.primary, fontWeight: '700', fontSize: 14, textDecorationLine: 'underline' },
});
