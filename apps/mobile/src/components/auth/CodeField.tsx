import { useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { cleanCode } from '@/lib/phone-input';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

/**
 * The sign-in code as one box per digit over one real input, so paste and the
 * phone's own code suggestion (iOS "From Messages", Android SMS autofill)
 * still work. The last digit calls onComplete, so most people never press a
 * button. Cognito's SMS codes have 8 digits; the test simulator's have 6.
 */
export function CodeField({
  value,
  onChange,
  onComplete,
  invalid = false,
  length = 8,
}: {
  value: string;
  onChange: (code: string) => void;
  onComplete: (code: string) => void;
  invalid?: boolean;
  length?: number;
}) {
  const LENGTH = length;
  const input = useRef<TextInputInstance>(null);
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{t('Código recebido por SMS')}</Text>
      <Pressable
        onPress={() => input.current?.focus()}
        style={styles.boxes}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length: LENGTH }, (_, i) => {
          const next = i === Math.min(value.length, LENGTH - 1);
          return (
            <View
              key={i}
              style={[
                styles.box,
                value[i] !== undefined && styles.boxFilled,
                next && styles.boxNext,
                invalid && styles.boxInvalid,
              ]}
            >
              <Text style={styles.digit}>{value[i] ?? ''}</Text>
            </View>
          );
        })}
      </Pressable>
      <TextInput
        ref={input}
        style={styles.hidden}
        value={value}
        onChangeText={(t) => {
          const v = cleanCode(t, LENGTH);
          onChange(v);
          if (v.length === LENGTH) onComplete(v);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={LENGTH}
        autoFocus
        caretHidden
        accessibilityLabel={t('Código recebido por SMS')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { color: brand.text, fontSize: 15, fontWeight: '600' },
  boxes: { flexDirection: 'row', gap: space.sm },
  box: {
    flex: 1,
    height: 56,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxFilled: { borderColor: brand.primary },
  boxNext: { borderColor: brand.primary, borderWidth: 2 },
  boxInvalid: { borderColor: brand.danger },
  digit: { fontSize: 24, fontWeight: '800', color: brand.text },
  // Kept on screen (not display:none) so it can take focus and autofill.
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
