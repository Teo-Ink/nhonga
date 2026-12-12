import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLang, type Lang } from '@/lib/i18n';
import { setLang } from '@/lib/i18n-store';
import { brand, radius, space } from '@/lib/theme';

// "Idioma / Language" (APP-I18N): Português or English, kept on this phone.
// The label is in both languages so anyone can find it.
export function LanguageSwitch() {
  const lang = useLang();
  const opts: { code: Lang; label: string }[] = [
    { code: 'pt', label: 'Português' },
    { code: 'en', label: 'English' },
  ];
  return (
    <View style={styles.row}>
      <Text style={styles.label}>Idioma / Language</Text>
      <View style={styles.group} accessibilityRole="radiogroup">
        {opts.map((o) => {
          const on = lang === o.code;
          return (
            <Pressable
              key={o.code}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => setLang(o.code)}
              style={[styles.opt, on && styles.optOn]}
              hitSlop={4}
            >
              <Text style={[styles.optText, on && styles.optTextOn]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  label: { color: brand.text, fontWeight: '600', fontSize: 14 },
  group: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  opt: { minHeight: 40, paddingHorizontal: space.md, justifyContent: 'center' },
  optOn: { backgroundColor: brand.primary },
  optText: { color: brand.text, fontSize: 14 },
  optTextOn: { color: '#fff', fontWeight: '700' },
});
