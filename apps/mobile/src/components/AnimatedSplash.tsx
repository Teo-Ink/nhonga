import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import splashIcon from '@/assets/images/splash-icon.png';
import { t } from '@/lib/i18n';

// The opening of the app (BRAND-03). The system splash shows the Nhonga
// symbol on green; this view starts as the very same picture, at the same
// size and place, so the hand-over is invisible. Then the symbol springs, a
// deep-green ring spreads from it, the name and the line come up beneath, and the
// whole screen opens onto the app. About 1.6 seconds; for people who ask for
// less motion it only fades. It never waits on the network.

const GREEN = '#0AA557';
const RING = '#065C33';
/** Same width as the system splash (app.json, expo-splash-screen imageWidth). */
const ICON = 76;
const HOLD_MS = 1250;
const OUT_MS = 380;

export function AnimatedSplash() {
  const calm = useReducedMotion();
  const [gone, setGone] = useState(false);

  const logo = useSharedValue(1);
  const tilt = useSharedValue(0);
  const ring = useSharedValue(0);
  const words = useSharedValue(0);
  const screen = useSharedValue(1);

  useEffect(() => {
    const ease = Easing.out(Easing.cubic);
    if (calm) {
      words.value = 1;
      screen.value = withDelay(500, withTiming(0, { duration: 250 }));
    } else {
      logo.value = withSequence(
        withTiming(0.88, { duration: 140, easing: ease }),
        withSpring(1.12, { damping: 7, stiffness: 180 }),
        withTiming(1, { duration: 260, easing: ease }),
      );
      tilt.value = withSequence(
        withTiming(-8, { duration: 140 }),
        withSpring(0, { damping: 9, stiffness: 160 }),
      );
      ring.value = withDelay(180, withTiming(1, { duration: 900, easing: ease }));
      words.value = withDelay(380, withTiming(1, { duration: 420, easing: ease }));
      logo.value = withDelay(
        HOLD_MS,
        withTiming(1.7, { duration: OUT_MS, easing: Easing.in(Easing.cubic) }),
      );
      screen.value = withDelay(HOLD_MS, withTiming(0, { duration: OUT_MS, easing: ease }));
    }
    const t = setTimeout(() => setGone(true), (calm ? 750 : HOLD_MS + OUT_MS) + 50);
    return () => clearTimeout(t);
    // The values are stable; the opening runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calm]);

  const screenStyle = useAnimatedStyle(() => ({ opacity: screen.value }));
  const logoStyle = useAnimatedStyle(() => ({
    transform: [{ scale: logo.value }, { rotate: `${tilt.value}deg` }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: (1 - ring.value) * 0.55,
    transform: [{ scale: 0.6 + ring.value * 2.2 }],
  }));
  const wordStyle = useAnimatedStyle(() => ({
    opacity: words.value,
    transform: [{ translateY: (1 - words.value) * 14 }],
  }));

  if (gone) return null;
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.screen, screenStyle]}
      pointerEvents="none"
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('Nhonga')}
      onLayout={() => {
        // This view now covers the screen with the same picture: hand over.
        SplashScreen.hide();
      }}
    >
      <View style={styles.centre}>
        <Animated.View style={[styles.ring, ringStyle]} />
        <Animated.Image source={splashIcon} style={[styles.icon, logoStyle]} />
      </View>
      <Animated.View style={[styles.words, wordStyle]}>
        <Text style={styles.name}>{t('Nhonga')}</Text>
        <Text style={styles.line}>{t('Compre e venda em Moçambique')}</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    elevation: 1000,
  },
  centre: { width: ICON, height: ICON, alignItems: 'center', justifyContent: 'center' },
  icon: { width: ICON, height: ICON },
  ring: {
    position: 'absolute',
    width: ICON,
    height: ICON,
    borderRadius: ICON / 2,
    borderWidth: 3,
    borderColor: RING,
  },
  // Below the symbol, so the symbol itself stays where the system put it.
  words: { position: 'absolute', top: '50%', marginTop: ICON / 2 + 28, alignItems: 'center' },
  name: { color: '#FFFFFF', fontSize: 30, fontWeight: '800', letterSpacing: -0.5 },
  line: { color: '#E8FFF5', fontSize: 14, fontWeight: '500', marginTop: 4 },
});
