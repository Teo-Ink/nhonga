import { useEffect, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { formatMZN, purchasePhotoSource } from '@/lib/api';
import {
  photoProblemText,
  pickFromGallery,
  takePhoto,
  type PickResult,
} from '@/lib/listing-photos';
import { photoLabel, type Purchase } from '@/lib/purchases';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

// The small pieces the Compra Protegida screens share (BUY-01).

const MAX_PHOTOS = 4;

export function Button({
  label,
  onPress,
  disabled = false,
  quiet = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  quiet?: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.btn,
        quiet && styles.btnQuiet,
        (disabled || pressed) && styles.dim,
      ]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
    >
      <Text style={[styles.btnText, quiet && styles.btnQuietText]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...input}
        style={[styles.input, input.multiline && styles.inputTall]}
        placeholderTextColor={brand.muted}
        accessibilityLabel={label}
      />
    </View>
  );
}

/** One choice out of a few, as buttons that wrap. */
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T | '';
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chips}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              style={[styles.chip, on && styles.chipOn]}
              onPress={() => onChange(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Problem({ text }: { text: string }) {
  return text ? (
    <Text style={styles.problem} accessibilityRole="alert">
      {text}
    </Text>
  ) : null;
}

export function TestNote() {
  return (
    <Text style={styles.test}>
      {t('Teste: aqui o dinheiro é a fingir. Ninguém paga nem recebe nada.')}
    </Text>
  );
}

/** Product, carrier and total, always together. */
export function Sum({ price, shipping }: { price: number; shipping: number }) {
  const row = (label: string, value: string, strong = false) => (
    <View style={[styles.sumRow, strong && styles.sumTotal]}>
      <Text style={[styles.text, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.text, strong && styles.strong]}>{value}</Text>
    </View>
  );
  return (
    <View style={styles.sum}>
      {row(t('Produto'), formatMZN(price))}
      {row(t('Envio (portador)'), shipping === 0 ? t('Incluído') : formatMZN(shipping))}
      {row(t('Total'), formatMZN(price + shipping), true)}
    </View>
  );
}

/** Up to four proof photos, from the camera or the gallery, made small first. */
export function ProofPhotos({
  label,
  photos,
  onChange,
}: {
  label: string;
  photos: string[];
  onChange: (next: string[]) => void;
}) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const room = MAX_PHOTOS - photos.length;

  async function add(from: () => Promise<PickResult>) {
    setBusy(true);
    const r = await from();
    setBusy(false);
    setProblem(r.problem ? photoProblemText(r.problem) : '');
    if (r.photos.length > 0) onChange([...photos, ...r.photos].slice(0, MAX_PHOTOS));
  }

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {photos.length > 0 ? (
        <View style={styles.photos}>
          {photos.map((uri, i) => (
            <Pressable
              key={uri.slice(-40) + i}
              onPress={() => onChange(photos.filter((_, x) => x !== i))}
              accessibilityRole="button"
              accessibilityLabel={t('Remover a fotografia {n}', { n: i + 1 })}
            >
              <Image source={{ uri }} style={styles.photo} />
              <Text style={styles.photoNote}>{t('Remover')}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {room > 0 ? (
        <View style={styles.row}>
          <View style={styles.half}>
            <Button
              quiet
              label={t('Usar a câmara')}
              disabled={busy}
              onPress={() => void add(takePhoto)}
            />
          </View>
          <View style={styles.half}>
            <Button
              quiet
              label={t('Galeria')}
              disabled={busy}
              onPress={() => void add(() => pickFromGallery(room))}
            />
          </View>
        </View>
      ) : null}
      <Problem text={problem} />
    </View>
  );
}

/** The photos already on a purchase. They are private, so each request carries the session. */
export function PhotoStrip({ purchase }: { purchase: Purchase }) {
  const [source, setSource] = useState<((photoId: string) => object) | null>(null);
  const { id } = purchase;
  useEffect(() => {
    let live = true;
    void purchasePhotoSource(id).then((s) => live && setSource(() => s));
    return () => {
      live = false;
    };
  }, [id]);
  if (purchase.photos.length === 0 || !source) return null;
  return (
    <ScrollView horizontal contentContainerStyle={styles.photos}>
      {purchase.photos.map((p) => (
        <View key={p.id}>
          <Image
            source={source(p.id)}
            style={styles.photoBig}
            accessible
            accessibilityLabel={photoLabel(p.step)}
          />
          <Text style={styles.photoNote}>{photoLabel(p.step)}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

export const styles = StyleSheet.create({
  text: { fontSize: 15, lineHeight: 21, color: brand.text },
  strong: { fontWeight: '800' },
  muted: { fontSize: 13, lineHeight: 18, color: brand.muted },
  title: { fontSize: 16, fontWeight: '800', color: brand.text },
  card: {
    padding: space.lg,
    gap: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.surface,
  },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '600', color: brand.text },
  input: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    backgroundColor: brand.white,
    fontSize: 16,
    color: brand.text,
  },
  inputTall: { minHeight: 96, paddingVertical: space.md, textAlignVertical: 'top' },
  btn: {
    minHeight: 48,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: brand.primary,
  },
  btnQuiet: { backgroundColor: brand.white, borderWidth: 1, borderColor: brand.primary },
  btnText: { color: brand.white, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  btnQuietText: { color: brand.primary },
  dim: { opacity: 0.55 },
  row: { flexDirection: 'row', gap: space.sm },
  half: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.white,
  },
  chipOn: { borderColor: brand.primary, backgroundColor: brand.primaryTint },
  chipText: { fontSize: 14, color: brand.text },
  chipTextOn: { fontWeight: '700', color: brand.primaryDark },
  problem: { fontSize: 14, color: brand.danger },
  test: {
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: brand.surfaceSunken,
    fontSize: 13,
    fontWeight: '600',
    color: brand.text,
  },
  sum: { gap: 4 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  sumTotal: { paddingTop: 6, borderTopWidth: 1, borderTopColor: brand.border },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  photo: { width: 72, height: 72, borderRadius: radius.sm, backgroundColor: brand.surfaceSunken },
  photoBig: {
    width: 112,
    height: 112,
    borderRadius: radius.sm,
    backgroundColor: brand.surfaceSunken,
  },
  photoNote: { marginTop: 2, fontSize: 12, color: brand.muted, textAlign: 'center' },
  code: { fontSize: 32, fontWeight: '800', letterSpacing: 6, color: brand.text },
});
