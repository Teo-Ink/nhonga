import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { cleanCode } from '@/lib/phone-input';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

const LENGTH = 6;

/**
 * The sign-in code as six boxes over one real input, so paste and the phone's
 * own code suggestion (iOS "From Messages", Android SMS autofill) still work.
 * The sixth digit calls onComplete, so most people never press a button.
 */
export function CodeField({
  value,
  onChange,
  onComplete,
  invalid = false,
  incoming = '',
  waiting = false,
}: {
  value: string;
  onChange: (code: string) => void;
  onComplete: (code: string) => void;
  invalid?: boolean;
  /** A code read from the SMS: filled in and sent without a tap (AUTH-15). */
  incoming?: string;
  /** The app is waiting for that SMS. */
  waiting?: boolean;
}) {
  const input = useRef<TextInputInstance>(null);
  const fill = useRef((_: string) => {});
  useEffect(() => {
    fill.current = (code) => {
      onChange(code);
      onComplete(code);
    };
  });
  useEffect(() => {
    if (incoming) fill.current(incoming);
  }, [incoming]);
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{t('Código de 6 dígitos')}</Text>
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
          const v = cleanCode(t);
          onChange(v);
          if (v.length === LENGTH) onComplete(v);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={LENGTH}
        autoFocus
        caretHidden
        accessibilityLabel={t('Código de 6 dígitos')}
      />
      {waiting ? (
        <Text style={styles.hint}>{t('O código preenche-se sozinho quando o SMS chegar.')}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  hint: { color: brand.muted, fontSize: 13 },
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
