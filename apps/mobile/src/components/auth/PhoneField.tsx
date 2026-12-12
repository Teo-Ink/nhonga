import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatPhone, phoneOperator } from '@/lib/phone-input';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

/**
 * The phone number on the sign-in screens: +258 fixed in front, the number
 * spaced as it is typed (84 123 4567), a pasted +258 dropped, and a tick with
 * the network once the number is complete.
 */
export function PhoneField({
  value,
  onChange,
  onSubmit,
  autoFocus = false,
}: {
  value: string;
  onChange: (formatted: string) => void;
  onSubmit?: () => void;
  autoFocus?: boolean;
}) {
  const operator = phoneOperator(value);
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{t('Telemóvel')}</Text>
      <View style={[styles.field, operator !== null && styles.fieldOk]}>
        <Text style={styles.cc} accessibilityElementsHidden importantForAccessibility="no">
          +258
        </Text>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={(t) => onChange(formatPhone(t))}
          onSubmitEditing={onSubmit}
          placeholder="84 123 4567"
          placeholderTextColor={brand.muted}
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          returnKeyType="send"
          autoFocus={autoFocus}
          maxLength={11}
          accessibilityLabel={t('Telemóvel, sem o 258')}
        />
        {operator !== null ? (
          <View style={styles.tick} accessibilityElementsHidden importantForAccessibility="no">
            <Ionicons name="checkmark" size={14} color="#fff" />
          </View>
        ) : null}
      </View>
      <Text
        style={[styles.hint, operator !== null && styles.hintOk]}
        accessibilityLiveRegion="polite"
      >
        {operator !== null
          ? t('Número {op} válido', { op: operator })
          : t('9 dígitos, começa por 82 a 87')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { color: brand.text, fontSize: 15, fontWeight: '600' },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    overflow: 'hidden',
  },
  fieldOk: { borderColor: brand.primary },
  cc: {
    alignSelf: 'stretch',
    textAlignVertical: 'center',
    lineHeight: 50,
    paddingHorizontal: space.md,
    backgroundColor: brand.surfaceSunken,
    color: brand.text,
    fontSize: 16,
    fontWeight: '700',
  },
  input: {
    flex: 1,
    // Without this the input can be wider than the room left by +258 and,
    // as it scrolls to the caret, push the prefix out of view.
    minWidth: 0,
    height: '100%',
    paddingHorizontal: space.md,
    color: brand.text,
    fontSize: 18,
    letterSpacing: 0.5,
  },
  tick: {
    width: 22,
    height: 22,
    borderRadius: 11,
    marginRight: space.md,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { color: brand.muted, fontSize: 13 },
  hintOk: { color: brand.primary, fontWeight: '600' },
});
