import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { applyLang, t, useLang, type Lang } from '@/lib/i18n';
import { setLang, useLangChoice } from '@/lib/i18n-store';
import { canLocate, locateProvince } from '@/lib/locate';
import { usePlace, type Place } from '@/lib/place';
import { brand, radius, space } from '@/lib/theme';
import { PROVINCES, phoneLang } from '@/lib/welcome';

// The first opening of the app (UX-32): a welcome and "Onde está?", then real
// listings. No account, no tour. The language follows the phone and can be
// changed on the first screen. People who already used the app never see this.
// Nothing here waits on the network.
export function Welcome() {
  // The words change while this screen is open, and the compiler would keep the
  // first ones: t() reads the language from outside React.
  'use no memo';
  const choice = useLangChoice();
  const lang = useLang();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { setPlace } = usePlace();
  const [step, setStep] = useState<1 | 2>(1);
  const [chosen, setChosen] = useState<Place | null>(null);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (choice === 'needed') applyLang(phoneLang(Intl.DateTimeFormat().resolvedOptions().locale));
  }, [choice]);

  if (choice !== 'needed') return null;

  async function locate() {
    setLocating(true);
    setNote('');
    const r = await locateProvince();
    setLocating(false);
    const found = r.ok ? PROVINCES.find((p) => p.code === r.province) : undefined;
    if (found) setChosen(found);
    else setNote(t('Não conseguimos saber onde está. Escolha na lista.'));
  }

  // Saving the language is what marks the welcome as seen.
  function enter(place: Place | null) {
    if (place) setPlace(place);
    setLang(lang);
  }

  const pad = { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.lg };

  if (step === 1) {
    return (
      <View style={[styles.screen, pad]} accessibilityViewIsModal>
        <View style={styles.langs}>
          {(['pt', 'en'] as Lang[]).map((l) => (
            <Pressable
              key={l}
              onPress={() => applyLang(l)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityState={{ selected: lang === l }}
              accessibilityLabel={l === 'pt' ? 'Português' : 'English'}
              style={[styles.lang, lang === l && styles.langOn]}
            >
              <Text style={[styles.langText, lang === l && styles.langTextOn]}>
                {l.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.middle}>
          <Stall />
          <Text style={styles.title} accessibilityRole="header">
            {t('Bem-vindo ao Nhonga')}
          </Text>
          <Text style={styles.body}>
            {t('Compre e venda perto de si, com calma e em segurança.')}
          </Text>
        </View>
        <Pressable
          style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
          onPress={() => setStep(2)}
          accessibilityRole="button"
        >
          <Text style={styles.ctaText}>{t('Dar uma volta')}</Text>
        </Pressable>
        <Text style={styles.note}>{t('Não precisa de conta para ver anúncios.')}</Text>
        <Pressable
          onPress={() => {
            enter(null);
            router.navigate('/conta');
          }}
          accessibilityRole="button"
          style={styles.linkBtn}
        >
          <Text style={styles.link}>{t('Já tenho conta')}</Text>
        </Pressable>
      </View>
    );
  }

  const options: { key: string; label: string; place: Place | null }[] = [
    { key: 'all', label: t('Todo o país'), place: null },
    ...PROVINCES.map((p) => ({ key: p.code, label: p.name, place: p })),
  ];
  return (
    <View style={[styles.screen, pad]} accessibilityViewIsModal>
      <Text style={styles.title} accessibilityRole="header">
        {t('Onde está?')}
      </Text>
      <Text style={styles.body}>
        {t('Mostramos primeiro o que há aí perto. Pode mudar quando quiser.')}
      </Text>
      <ScrollView style={styles.list} contentContainerStyle={styles.listIn}>
        {options.map((o) => {
          const on = (chosen?.code ?? 'all') === o.key;
          return (
            <Pressable
              key={o.key}
              onPress={() => setChosen(o.place)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.opt, on && styles.optOn]}
            >
              <Text style={[styles.optText, on && styles.optTextOn]}>{o.label}</Text>
              {on ? <Ionicons name="checkmark" size={20} color={brand.primary} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
      {canLocate ? (
        <Pressable
          onPress={() => void locate()}
          disabled={locating}
          accessibilityRole="button"
          style={styles.locate}
        >
          {locating ? (
            <ActivityIndicator color={brand.primary} />
          ) : (
            <Ionicons name="navigate-outline" size={18} color={brand.primary} />
          )}
          <Text style={styles.link}>{t('Usar a minha localização')}</Text>
        </Pressable>
      ) : null}
      {note ? (
        <Text style={styles.note} accessibilityRole="alert">
          {note}
        </Text>
      ) : canLocate ? (
        <Text style={styles.note}>{t('Só usamos para escolher a província.')}</Text>
      ) : null}
      <Pressable
        style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
        onPress={() => enter(chosen)}
        accessibilityRole="button"
      >
        <Text style={styles.ctaText}>{t('Ver anúncios')}</Text>
      </Pressable>
    </View>
  );
}

/** A street stall drawn with plain shapes: a phone, a perfume and clothes. */
function Stall() {
  return (
    <View style={styles.stall} accessible={false} importantForAccessibility="no-hide-descendants">
      <View style={styles.sun} />
      <View style={styles.awning}>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <View key={i} style={[styles.stripe, i % 2 === 1 && styles.stripeAlt]} />
        ))}
      </View>
      <View style={styles.shelf}>
        {(['phone-portrait-outline', 'rose-outline', 'shirt-outline'] as const).map((name) => (
          <View key={name} style={styles.item}>
            <Ionicons name={name} size={34} color={brand.primary} />
          </View>
        ))}
      </View>
      <View style={styles.table} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    paddingHorizontal: space.xl,
    backgroundColor: brand.soft,
  },
  langs: { flexDirection: 'row', alignSelf: 'flex-end', gap: space.xs },
  lang: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill },
  langOn: { backgroundColor: brand.white },
  langText: { color: brand.muted, fontSize: 14, fontWeight: '700' },
  langTextOn: { color: brand.primary },
  middle: { flex: 1, justifyContent: 'center' },
  title: { color: brand.primaryDeep, fontSize: 30, fontWeight: '800' },
  body: { marginTop: space.sm, color: brand.text, fontSize: 17, lineHeight: 25 },
  cta: {
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.md,
    borderRadius: radius.pill,
    backgroundColor: brand.primary,
  },
  pressed: { backgroundColor: brand.primaryDark },
  ctaText: { color: brand.white, fontSize: 17, fontWeight: '800' },
  note: { marginTop: space.sm, color: brand.muted, fontSize: 14, textAlign: 'center' },
  linkBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  link: { color: brand.primary, fontSize: 16, fontWeight: '700' },
  list: { flex: 1, marginTop: space.lg },
  listIn: { gap: space.sm, paddingBottom: space.sm },
  opt: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.white,
  },
  optOn: { borderColor: brand.primary },
  optText: { color: brand.text, fontSize: 16 },
  optTextOn: { fontWeight: '800' },
  locate: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  stall: { alignItems: 'center', marginBottom: space.xl },
  sun: {
    position: 'absolute',
    top: -26,
    right: 44,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: brand.primaryTintStrong,
  },
  awning: { flexDirection: 'row', width: 252 },
  stripe: {
    width: 36,
    height: 46,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    backgroundColor: brand.primary,
  },
  stripeAlt: { backgroundColor: brand.white },
  shelf: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
  item: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: brand.white,
  },
  table: {
    width: 252,
    height: 12,
    marginTop: 6,
    borderRadius: 6,
    backgroundColor: brand.primaryDeep,
  },
});
