import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { EVERY_MS, nextIndex, shouldMove, slidesFor } from '@/lib/banner';
import { sellsDigitalServices } from '@/lib/store-rules';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

// The banner at the top of the home feed: three slides that take turns, as on
// the website. It stops when the person presses pause or picks a slide, and
// never moves by itself on a phone set to reduce motion.
const TONE = {
  sell: { bg: brand.primary, accent: brand.primaryDeep },
  pro: { bg: brand.primaryDark, accent: brand.primaryDeep },
  ask: { bg: '#1f1f1f', accent: brand.primaryBright },
} as const;

const SLIDES = slidesFor(sellsDigitalServices(Platform.OS));

export function PromoBanner() {
  const [index, setIndex] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => alive && setReduceMotion(v))
      .catch(() => alive && setReduceMotion(false));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  const moving = shouldMove(SLIDES.length, stopped, reduceMotion);
  useEffect(() => {
    if (!moving) return;
    const id = setInterval(() => setIndex((i) => nextIndex(i, SLIDES.length)), EVERY_MS);
    return () => clearInterval(id);
  }, [moving, index]);

  const s = SLIDES[index]!;
  const tone = TONE[s.key];
  return (
    <View
      style={[styles.card, { backgroundColor: tone.bg }]}
      accessibilityLabel={t('Destaque {n} de {total}', { n: index + 1, total: SLIDES.length })}
    >
      <View style={[styles.ring, { borderColor: tone.accent }]} />
      <Text style={styles.title} accessibilityRole="header">
        {t(s.title)}
      </Text>
      <Text style={styles.text}>{t(s.text)}</Text>
      <Pressable
        style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
        onPress={() => router.push(s.href)}
        accessibilityRole="button"
      >
        <Text style={styles.ctaText}>{t(s.cta)}</Text>
      </Pressable>
      <View style={styles.controls}>
        {SLIDES.map((x, i) => (
          <Pressable
            key={x.key}
            onPress={() => {
              setStopped(true);
              setIndex(i);
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={t('Mostrar o destaque {n} de {total}', {
              n: i + 1,
              total: SLIDES.length,
            })}
            accessibilityState={{ selected: i === index }}
          >
            <View style={[styles.dot, i === index && styles.dotOn]} />
          </Pressable>
        ))}
        {reduceMotion === false ? (
          <Pressable
            onPress={() => setStopped((v) => !v)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={
              stopped ? t('Retomar a rotação dos destaques') : t('Parar a rotação dos destaques')
            }
          >
            <Ionicons name={stopped ? 'play' : 'pause'} size={12} color="#fff" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: space.md,
    borderRadius: radius.lg,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.md,
    alignItems: 'center',
    gap: space.sm,
    overflow: 'hidden',
    minHeight: 160,
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 34,
    right: -90,
    bottom: -110,
    opacity: 0.35,
  },
  title: { color: '#fff', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  text: { color: '#fff', fontSize: 14, textAlign: 'center', maxWidth: 300 },
  cta: {
    marginTop: space.xs,
    backgroundColor: '#fff',
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  ctaText: { color: brand.primaryDark, fontWeight: '700', fontSize: 15 },
  pressed: { opacity: 0.85 },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginTop: space.xs,
    backgroundColor: 'rgba(17,17,17,0.35)',
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.55)' },
  dotOn: { width: 18, backgroundColor: '#fff' },
});
