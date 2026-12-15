import { Pressable, StyleSheet, Text, View } from 'react-native';
import { setLang, useLangChoice } from '@/lib/i18n-store';
import type { Lang } from '@/lib/i18n';
import { brand, radius, space } from '@/lib/theme';

// The first opening of the app (APP-I18N): the person chooses Português or
// English before anything else, and the choice is kept on this phone. Every
// line is in both languages, since the app does not know yet which one they
// read. It can be changed later in Conta → Idioma / Language.
export function LanguageWelcome() {
  const choice = useLangChoice();
  if (choice !== 'needed') return null;
  const opts: { code: Lang; label: string; hint: string }[] = [
    { code: 'pt', label: 'Português', hint: 'Continuar em português' },
    { code: 'en', label: 'English', hint: 'Continue in English' },
  ];
  return (
    <View style={styles.screen} accessibilityViewIsModal>
      <Text style={styles.brand}>Nhonga</Text>
      <Text style={styles.title} accessibilityRole="header">
        Escolha o idioma
      </Text>
      <Text style={styles.titleAlt}>Choose your language</Text>
      <View style={styles.list}>
        {opts.map((o) => (
          <Pressable
            key={o.code}
            onPress={() => setLang(o.code)}
            accessibilityRole="button"
            accessibilityLabel={o.hint}
            style={({ pressed }) => [styles.opt, pressed && styles.optPressed]}
          >
            <Text style={styles.optLabel}>{o.label}</Text>
            <Text style={styles.optHint}>{o.hint}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.note}>
        Pode mudar depois em Conta.{'\n'}You can change it later in Account.
      </Text>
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
    justifyContent: 'center',
    padding: space.xl,
    backgroundColor: brand.primaryDeep,
  },
  brand: { color: brand.primaryBright, fontSize: 18, fontWeight: '800', letterSpacing: 0.2 },
  title: { marginTop: space.md, color: brand.white, fontSize: 30, fontWeight: '800' },
  titleAlt: { marginTop: 2, color: brand.white, fontSize: 20, fontWeight: '600', opacity: 0.85 },
  list: { marginTop: space.xl, gap: space.md },
  opt: {
    minHeight: 72,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.lg,
    backgroundColor: brand.white,
  },
  optPressed: { opacity: 0.85 },
  optLabel: { color: brand.primaryDeep, fontSize: 20, fontWeight: '800' },
  optHint: { marginTop: 2, color: brand.primaryDark, fontSize: 14 },
  note: { marginTop: space.xl, color: brand.white, fontSize: 13, lineHeight: 19, opacity: 0.85 },
});
