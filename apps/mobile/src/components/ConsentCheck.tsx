import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { brand, radius, space } from '@/lib/theme';

/**
 * A consent the person gives by ticking a box (LEGAL-01). Never ticked for
 * them: the data-transfer consent at sign-in and the "start now" request on a
 * paid service only count when the person does it.
 */
export function ConsentCheck({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <Pressable
      style={styles.row}
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      hitSlop={6}
    >
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked ? <Ionicons name="checkmark" size={16} color={brand.white} /> : null}
      </View>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

/** The two consents, worded once for every screen that asks for them. */
export const TRANSFER_CONSENT =
  'Aceito que os meus dados sejam tratados fora de Moçambique (África do Sul, Estados Unidos da América, Alemanha e outros países da União Europeia), como explica a Política de privacidade.';
export const TRANSFER_REQUIRED =
  'Para continuar, assinale que aceita o tratamento dos seus dados fora de Moçambique.';
export const START_NOW =
  'Quero que o serviço comece já. Depois de activado, deixo de poder cancelar a compra.';
export const START_NOW_REQUIRED =
  'Assinale a caixa para confirmar que quer que o serviço comece já.';

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    marginVertical: space.sm,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: brand.white,
  },
  boxOn: { backgroundColor: brand.primary },
  label: { flex: 1, color: brand.ink, fontSize: 14, lineHeight: 20 },
});
