import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getProduct, imageUri, updateListing, type ProductDetail } from '@/lib/api';
import { checkEdit, formFrom, type EditForm } from '@/lib/listing-edit';
import { MAX_PHOTOS, groupThousands, photosFit } from '@/lib/listing-form';
import { photoProblemText, pickFromGallery, takePhoto } from '@/lib/listing-photos';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

/** Edit one of my listings: photos, title, price and description. */
export default function EditListingScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<EditForm | null>(null);
  const [problem, setProblem] = useState('');
  const [photoNote, setPhotoNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  useEffect(() => {
    if (!slug) return;
    getProduct(slug)
      .then((p) => {
        setProduct(p);
        setForm(formFrom(p));
      })
      .catch(() => setFailed(true));
  }, [slug]);

  const set = (patch: Partial<EditForm>) => setForm((f) => (f ? { ...f, ...patch } : f));

  async function addPhotos(from: 'gallery' | 'camera') {
    if (!form || photoBusy) return;
    const room = MAX_PHOTOS - form.photos.length;
    if (room <= 0) return;
    setPhotoNote('');
    setPhotoBusy(true);
    const r = from === 'gallery' ? await pickFromGallery(room) : await takePhoto();
    setPhotoBusy(false);
    const next = [...form.photos];
    let left = false;
    for (const p of r.photos) {
      if (next.length < MAX_PHOTOS && photosFit([...next, p])) next.push(p);
      else left = true;
    }
    set({ photos: next });
    if (left)
      setPhotoNote(t('Nem todas as fotos couberam. Um anúncio leva até {n}.', { n: MAX_PHOTOS }));
    else if (r.problem) setPhotoNote(photoProblemText(r.problem));
  }

  async function save() {
    if (!form || !product || busy) return;
    const check = checkEdit(form, product.category.slug);
    if (!check.ok) {
      setProblem(check.problem);
      return;
    }
    setProblem('');
    setBusy(true);
    try {
      await updateListing(product.id, check.edit);
      Alert.alert(t('Anúncio'), t('Alterações guardadas.'));
      router.back();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t('Não foi possível guardar. Tente de novo.'));
    } finally {
      setBusy(false);
    }
  }

  if (failed) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: t('Editar anúncio') }} />
        <Text style={styles.muted}>{t('Não foi possível abrir o anúncio.')}</Text>
      </View>
    );
  }
  if (!form || !product) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: t('Editar anúncio') }} />
        <ActivityIndicator color={brand.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      <Stack.Screen options={{ title: t('Editar anúncio') }} />
      <ScrollView
        contentContainerStyle={[styles.page, { paddingBottom: space.xl * 2 + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.label}>{t('Fotografias')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.photoRow}>
          {form.photos.map((p, i) => (
            <View key={`${i}-${p.slice(-24)}`} style={styles.photo}>
              <Pressable
                onPress={() =>
                  i > 0 &&
                  set({ photos: [form.photos[i]!, ...form.photos.filter((_, n) => n !== i)] })
                }
                accessibilityRole="button"
                accessibilityLabel={
                  i === 0 ? t('Fotografia de capa') : t('Usar a foto {n} como capa', { n: i + 1 })
                }
              >
                <Image source={{ uri: imageUri(p) ?? p }} style={styles.photoImg} />
              </Pressable>
              {i === 0 ? <Text style={styles.cover}>{t('Capa')}</Text> : null}
              <Pressable
                style={styles.remove}
                hitSlop={8}
                onPress={() => set({ photos: form.photos.filter((_, n) => n !== i) })}
                accessibilityRole="button"
                accessibilityLabel={t('Tirar a foto {n}', { n: i + 1 })}
              >
                <Ionicons name="close" size={16} color="#fff" />
              </Pressable>
            </View>
          ))}
          {form.photos.length < MAX_PHOTOS ? (
            <View style={styles.addCol}>
              <Pressable
                style={styles.add}
                onPress={() => void addPhotos('gallery')}
                disabled={photoBusy}
                accessibilityRole="button"
                accessibilityLabel={t('Juntar fotografias da galeria')}
              >
                <Ionicons name="images-outline" size={22} color={brand.primary} />
                <Text style={styles.addText}>{t('Galeria')}</Text>
              </Pressable>
              <Pressable
                style={styles.add}
                onPress={() => void addPhotos('camera')}
                disabled={photoBusy}
                accessibilityRole="button"
                accessibilityLabel={t('Tirar uma fotografia')}
              >
                <Ionicons name="camera-outline" size={22} color={brand.primary} />
                <Text style={styles.addText}>{t('Câmara')}</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
        <Text style={styles.hint}>
          {photoBusy ? t('A preparar as fotografias…') : t('Toque numa foto para a pôr como capa.')}
        </Text>
        {photoNote ? <Text style={styles.problem}>{photoNote}</Text> : null}

        <Text style={styles.label}>{t('Título')}</Text>
        <TextInput
          style={styles.input}
          value={form.title}
          onChangeText={(title) => set({ title })}
          maxLength={140}
          accessibilityLabel={t('Título')}
        />

        <Text style={styles.label}>{t('Preço')}</Text>
        <View style={styles.priceRow}>
          <TextInput
            style={[styles.input, styles.priceInput]}
            value={form.price}
            onChangeText={(v) => set({ price: groupThousands(v) })}
            keyboardType="number-pad"
            placeholder={t('A combinar')}
            accessibilityLabel={t('Preço em meticais')}
          />
          <Text style={styles.currency}>{t('MT')}</Text>
        </View>

        <Text style={styles.label}>{t('Descrição')}</Text>
        <TextInput
          style={[styles.input, styles.multiline]}
          value={form.description}
          onChangeText={(description) => set({ description })}
          multiline
          maxLength={4000}
          textAlignVertical="top"
          accessibilityLabel={t('Descrição')}
        />

        <Text style={styles.hint}>
          {t('Categoria: {name} (não muda).', { name: product.category.name })}
        </Text>
        {problem ? (
          <Text style={styles.problem} accessibilityRole="alert">
            {problem}
          </Text>
        ) : null}
        <Pressable
          style={[styles.save, busy && styles.saveBusy]}
          onPress={() => void save()}
          disabled={busy}
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.saveText}>{t('Guardar alterações')}</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: brand.page },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  muted: { color: brand.muted, fontSize: 15 },
  page: { padding: space.lg, gap: space.sm },
  label: { fontSize: 14, fontWeight: '700', color: brand.text, marginTop: space.md },
  hint: { fontSize: 13, color: brand.muted },
  problem: { fontSize: 14, color: brand.danger, fontWeight: '600' },
  input: {
    backgroundColor: brand.surface,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    fontSize: 16,
    color: brand.text,
  },
  multiline: { minHeight: 140 },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  priceInput: { flex: 1 },
  currency: { fontSize: 16, fontWeight: '700', color: brand.text },
  photoRow: { flexGrow: 0 },
  photo: { marginRight: space.sm },
  photoImg: { width: 96, height: 96, borderRadius: radius.md, backgroundColor: brand.border },
  cover: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    backgroundColor: brand.primaryDeep,
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  remove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addCol: { gap: space.xs },
  add: {
    width: 96,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.primary,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 4,
    backgroundColor: brand.surface,
  },
  addText: { fontSize: 13, fontWeight: '700', color: brand.primary },
  save: {
    marginTop: space.lg,
    backgroundColor: brand.primary,
    borderRadius: radius.pill,
    paddingVertical: space.md + 2,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  saveBusy: { opacity: 0.7 },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
