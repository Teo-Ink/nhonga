import { PromoBanner } from '@/components/PromoBanner';
import { gridColumns } from '@/lib/banner';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  aiSearch,
  createSavedSearch,
  getToken,
  listProducts,
  listProvinces,
  type ProductListItem,
  type Province,
  type SortKey,
} from '@/lib/api';
import { usePlace } from '@/lib/place';
import { canLocate, locateProvince } from '@/lib/locate';
import { savedSearchFor } from '@/lib/saved-search';
import { ProductGridCard } from '@/components/ProductGridCard';
import { ProductGridSkeleton } from '@/components/Skeleton';
import { HomeOutro } from '@/components/HomeSections';
import { CategoryShortcuts, PopularPicks, TrustStrip } from '@/components/HomeModules';
import { brand, radius, space } from '@/lib/theme';
import symbol from '@/assets/images/simbolo-cor.png';
import { locale, t } from '@/lib/i18n';

type IconName = keyof typeof Ionicons.glyphMap;
const SORTS = (): { key: SortKey; label: string }[] => [
  { key: 'relevance', label: t('Mais relevantes') },
  { key: 'newest', label: t('Mais recentes') },
  { key: 'price_asc', label: t('Preço: mais baixo') },
  { key: 'price_desc', label: t('Preço: mais alto') },
];
const CATEGORIES = (): { slug: string; label: string; icon: IconName }[] => [
  { slug: '', label: t('Todos'), icon: 'apps-outline' },
  { slug: 'telemoveis', label: t('Telemóveis'), icon: 'phone-portrait-outline' },
  { slug: 'beleza', label: t('Perfumes e Beleza'), icon: 'sparkles-outline' },
  { slug: 'moda', label: t('Moda'), icon: 'shirt-outline' },
  { slug: 'electronica', label: t('Eletrónica'), icon: 'tv-outline' },
  { slug: 'viaturas', label: t('Viaturas'), icon: 'car-sport-outline' },
  { slug: 'imoveis', label: t('Imóveis'), icon: 'home-outline' },
  { slug: 'servicos', label: t('Serviços'), icon: 'construct-outline' },
  { slug: 'eventos', label: t('Eventos'), icon: 'ticket-outline' },
];

const AI_EXAMPLES = () => [
  t('Toyota até 500 mil em Maputo'),
  t('Casa T3 para arrendar na Matola'),
  t('O telemóvel mais barato na Beira'),
];

// The categories people look for most, shown with a photo under the banner.
const POPULAR = ['telemoveis', 'beleza', 'moda'];

const TRUST = (): { title: string; icon: IconName }[] => [
  { title: t('Vendedores verificados'), icon: 'shield-checkmark-outline' },
  { title: t('Veja antes de pagar'), icon: 'eye-outline' },
  { title: t('Publicar é grátis'), icon: 'pricetag-outline' },
];

export default function HomeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ category?: string; q?: string }>();
  const { width } = useWindowDimensions();
  // Responsive grid: 2 columns on a phone, more on tablets / wide (web) screens.
  const numColumns = gridColumns(width);

  const insets = useSafeAreaInsets();
  // Android draws the app behind its navigation bar, so a bottom sheet keeps
  // its buttons above the bar.
  const sheetBottom = space.xl + insets.bottom;
  const { place, setPlace } = usePlace();
  const [items, setItems] = useState<ProductListItem[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  // Place picker: the provinces are fetched the first time it opens.
  const [placeOpen, setPlaceOpen] = useState(false);
  const [provinces, setProvinces] = useState<Province[] | null>(null);
  const [provincesError, setProvincesError] = useState(false);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  // Modo IA (AI-02): the box takes a whole sentence; on "search" the AI turns
  // it into a query with category, place, price range and order.
  const [aiMode, setAiMode] = useState(false);
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  // Applied filters (drive the fetch).
  const [sort, setSort] = useState<SortKey>('relevance');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  // Draft filters (edited in the modal, committed on "Aplicar").
  const [filterOpen, setFilterOpen] = useState(false);
  const [dSort, setDSort] = useState<SortKey>('relevance');
  const [dMin, setDMin] = useState('');
  const [dMax, setDMax] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toCents = (s: string): number | undefined => {
    const n = Number(s.replace(/[^\d]/g, ''));
    return s.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : undefined;
  };
  const minCents = toCents(minPrice);
  const maxCents = toCents(maxPrice);
  const filtersActive = sort !== 'relevance' || minCents !== undefined || maxCents !== undefined;

  // Preselect a category when arriving from a "Ver mais" link (e.g. the
  // similar-listings carousel on a product), or a saved search (category and
  // text). A category alone clears any text search.
  useEffect(() => {
    if (typeof params.category === 'string' || typeof params.q === 'string') {
      setCategory(typeof params.category === 'string' ? params.category : '');
      setQuery(typeof params.q === 'string' ? params.q : '');
    }
  }, [params.category, params.q]);

  const listRef = useRef<FlatList<ProductListItem>>(null);
  // "Início" and the logo take you back to the home page: no search, no
  // category (also one that came from a product's "Ver mais"), no filters,
  // top of the list. The chosen place stays, as on the website.
  const resetHome = useCallback(() => {
    setQuery('');
    setCategory('');
    setAiMode(false);
    setAiText('');
    setSort('relevance');
    setMinPrice('');
    setMaxPrice('');
    setFilterOpen(false);
    if (params.category || params.q) router.setParams({ category: undefined, q: undefined });
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [params.category, params.q, router]);
  const navigation = useNavigation();
  useEffect(() => navigation.addListener('tabPress' as never, resetHome), [navigation, resetHome]);

  // "Avisar-me": save this search so new matching listings are announced.
  const [saving, setSaving] = useState(false);
  const toSave = savedSearchFor({
    q: query,
    category,
    categoryLabel: CATEGORIES().find((c) => c.slug === category)?.label,
    minCents,
    maxCents,
    sort,
  });
  async function saveSearch() {
    if (!toSave || saving) return;
    if (!(await getToken())) {
      Alert.alert(t('Avisar-me'), t('Entre na sua conta para receber avisos de anúncios novos.'), [
        { text: t('Agora não'), style: 'cancel' },
        { text: t('Entrar'), onPress: () => router.push('/conta') },
      ]);
      return;
    }
    setSaving(true);
    try {
      await createSavedSearch(toSave);
      Alert.alert(
        t('Pesquisa guardada'),
        t('Avisamos quando aparecer um anúncio novo. Veja as suas pesquisas em Conta.'),
      );
    } catch (e) {
      Alert.alert(
        t('Avisar-me'),
        e instanceof Error ? e.message : t('Não foi possível guardar agora.'),
      );
    } finally {
      setSaving(false);
    }
  }

  function openFilters() {
    setDSort(sort);
    setDMin(minPrice);
    setDMax(maxPrice);
    setFilterOpen(true);
  }
  function applyFilters() {
    setSort(dSort);
    setMinPrice(dMin);
    setMaxPrice(dMax);
    setFilterOpen(false);
  }
  // Limpar removes the filters that are in use, not only the choices in the
  // sheet, and closes it so the full list shows straight away.
  function clearFilters() {
    setDSort('relevance');
    setDMin('');
    setDMax('');
    setSort('relevance');
    setMinPrice('');
    setMaxPrice('');
    setFilterOpen(false);
  }

  const loadProvinces = useCallback(() => {
    setProvincesError(false);
    listProvinces()
      .then(setProvinces)
      .catch(() => setProvincesError(true));
  }, []);
  function openPlace() {
    setPlaceOpen(true);
    if (!provinces) loadProvinces();
  }
  async function runAi(textArg?: string) {
    const text = (textArg ?? aiText).trim();
    if (!text || aiBusy) return;
    setAiBusy(true);
    try {
      const r = await aiSearch({ text });
      if (!r.configured) {
        // No AI: search for the sentence as written.
        setCategory('');
        setQuery(text);
      } else {
        setQuery(r.query ?? '');
        setCategory(r.category ?? '');
        setSort(SORTS().some((x) => x.key === r.sort) ? (r.sort as SortKey) : 'relevance');
        setMinPrice(r.minPriceCents ? String(Math.round(r.minPriceCents / 100)) : '');
        setMaxPrice(r.maxPriceCents ? String(Math.round(r.maxPriceCents / 100)) : '');
        if (r.province) {
          const list = provinces ?? (await listProvinces().catch(() => null));
          if (list && !provinces) setProvinces(list);
          const found = list?.find((p) => p.code === r.province);
          if (found) setPlace(found);
        }
      }
      setAiMode(false);
      setAiText('');
    } catch {
      Alert.alert(t('Modo IA'), t('Não foi possível pesquisar agora. Tente novamente.'));
    } finally {
      setAiBusy(false);
    }
  }
  function choosePlace(p: Province | null) {
    setPlace(p);
    setPlaceOpen(false);
  }
  // GROW-05: "Perto de mim" — the province the phone is in.
  const [locating, setLocating] = useState(false);
  async function nearMe() {
    setLocating(true);
    const r = await locateProvince();
    setLocating(false);
    const found = r.ok ? provinces?.find((x) => x.code === r.province) : undefined;
    if (found) {
      choosePlace(found);
      return;
    }
    Alert.alert(
      t('Perto de mim'),
      r.ok || r.reason === 'far'
        ? t('Não encontrámos a sua província. Escolha-a na lista.')
        : r.reason === 'denied'
          ? t('Sem acesso à localização. Escolha a província na lista.')
          : t('Não foi possível saber onde está. Escolha a província na lista.'),
    );
  }

  const searchByImage = useCallback(async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      base64: true,
      quality: 0.6,
    });
    if (res.canceled || !res.assets?.[0]?.base64) return;
    const a = res.assets[0];
    const image = `data:${a.mimeType ?? 'image/jpeg'};base64,${a.base64}`;
    setImgBusy(true);
    try {
      const r = await aiSearch({ image });
      if (!r.configured) {
        Alert.alert(
          t('Pesquisa por imagem'),
          t('A pesquisa por IA ainda não está ligada nesta demonstração.'),
        );
        return;
      }
      if (r.query) {
        setCategory('');
        setQuery(r.query);
      }
    } catch {
      Alert.alert(
        t('Pesquisa por imagem'),
        t('Não foi possível pesquisar agora. Tente novamente.'),
      );
    } finally {
      setImgBusy(false);
    }
  }, []);

  const fetchList = useCallback(() => {
    setError(false);
    return listProducts({
      limit: 48,
      q: query,
      category: category || undefined,
      sort,
      minPriceCents: minCents,
      maxPriceCents: maxCents,
      province: place?.code,
    })
      .then((r) => {
        setItems(r.items ?? []);
        setTotal(typeof r.total === 'number' ? r.total : null);
      })
      .catch(() => setError(true));
  }, [query, category, sort, minCents, maxCents, place?.code]);

  // Re-fetch whenever a filter/query/category changes. Typed queries are
  // debounced; other changes (category, sort, price) apply right away.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const typed = query.trim().length > 0;
    if (typed) setSearching(true);
    debounceRef.current = setTimeout(
      () => {
        void fetchList().finally(() => setSearching(false));
      },
      typed ? 350 : 0,
    );
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [fetchList, query]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchList().finally(() => setRefreshing(false));
  }, [fetchList]);

  // The plain home (no search text, category or filter) is a feed of the newest
  // listings in the chosen place. As soon as the person narrows down, it is a
  // results list with a count and the sort order.
  const browsing = !query.trim() && !category && !filtersActive;
  const placeName = place?.name ?? t('Todo o país');
  const sortLabel = SORTS().find((x) => x.key === sort)?.label ?? '';
  const count = total ?? items?.length ?? 0;
  // The home, top to bottom, after the large marketplace apps: one tap into a
  // category, the banner, the most searched categories with a photo, a line
  // on trust, then the feed of white cards.
  const shortcuts = CATEGORIES().filter((c) => c.slug);
  const listHeader = browsing ? (
    <View>
      <CategoryShortcuts items={shortcuts} onPick={setCategory} />
      <PromoBanner />
      <PopularPicks
        picks={shortcuts.filter((c) => POPULAR.includes(c.slug))}
        items={items ?? []}
        onPick={setCategory}
      />
      <TrustStrip items={TRUST()} />
      <View style={styles.feedHead}>
        <Text style={styles.feedTitle} accessibilityRole="header">
          {place ? t('Novos em {place}', { place: place.name }) : t('Novos anúncios')}
        </Text>
      </View>
    </View>
  ) : (
    <View style={styles.feedHead}>
      <Text style={styles.resultCount}>
        {count === 1 ? t('1 anúncio') : t('{n} anúncios', { n: count.toLocaleString(locale()) })}
      </Text>
      <Pressable onPress={openFilters} hitSlop={8} style={styles.sortBtn}>
        <Ionicons name="swap-vertical" size={16} color={brand.primary} />
        <Text style={styles.sortBtnText}>{sortLabel}</Text>
      </Pressable>
    </View>
  );

  let body: React.ReactNode;
  if (error) {
    body = (
      <View style={styles.center}>
        <Text style={styles.muted}>{t('Não foi possível carregar os produtos.')}</Text>
        <Pressable style={styles.retry} onPress={() => void fetchList()}>
          <Text style={styles.retryText}>{t('Tentar de novo')}</Text>
        </Pressable>
      </View>
    );
  } else if (items === null) {
    body = (
      <ScrollView style={styles.listWrap} contentContainerStyle={{ paddingBottom: space.md }}>
        <ProductGridSkeleton numColumns={numColumns} count={numColumns * 3} />
      </ScrollView>
    );
  } else {
    body = (
      <FlatList
        ref={listRef}
        key={`cols-${numColumns}`}
        data={items}
        keyExtractor={(p) => p.id}
        numColumns={numColumns}
        style={styles.listWrap}
        contentContainerStyle={styles.list}
        columnWrapperStyle={numColumns > 1 ? styles.row : undefined}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={brand.primary}
            colors={[brand.primary]}
          />
        }
        ListHeaderComponent={listHeader}
        ListFooterComponent={
          browsing ? (
            <HomeOutro
              onBrowse={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
              onSell={() => router.push('/publicar')}
            />
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="search-outline" size={32} color={brand.muted} />
            <Text style={styles.muted}>
              {query.trim()
                ? place
                  ? t('Sem resultados para “{q}” em {place}.', {
                      q: query.trim(),
                      place: place.name,
                    })
                  : t('Sem resultados para “{q}”.', { q: query.trim() })
                : place
                  ? t('{place} está a começar. Veja o que há no resto do país.', {
                      place: place.name,
                    })
                  : t('Ainda não há anúncios.')}
            </Text>
            {place ? (
              <Pressable style={styles.retry} onPress={() => choosePlace(null)}>
                <Text style={styles.retryText}>{t('Ver todo o país')}</Text>
              </Pressable>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <ProductGridCard
            item={item}
            wide={numColumns === 1}
            onPress={() =>
              router.push({ pathname: '/produto/[slug]', params: { slug: item.slug } })
            }
          />
        )}
      />
    );
  }

  return (
    <View style={styles.screen}>
      {/* One brand-colour bar with the symbol and the search field (UX-15): the
          search is always one tap away and the feed starts right below. */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <View style={styles.topRow}>
          <Pressable
            onPress={resetHome}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('Nhonga, voltar ao início')}
          >
            <Image source={symbol} style={styles.logo} />
          </Pressable>
          <View style={styles.searchBar}>
            <Ionicons name="search" size={18} color={brand.muted} />
            <TextInput
              style={styles.searchInput}
              value={aiMode ? aiText : query}
              onChangeText={aiMode ? setAiText : setQuery}
              onSubmitEditing={aiMode ? () => void runAi() : undefined}
              placeholder={aiMode ? t('Descreva o que procura…') : t('O que procura?')}
              placeholderTextColor={brand.muted}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              clearButtonMode="never"
              accessibilityLabel={aiMode ? t('Descreva o que procura') : t('Pesquisar no Nhonga')}
            />
            {searching || aiBusy ? (
              <ActivityIndicator size="small" color={brand.muted} />
            ) : query ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={8}
                accessibilityLabel={t('Limpar pesquisa')}
              >
                <Ionicons name="close-circle" size={18} color={brand.muted} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => void searchByImage()}
              hitSlop={8}
              disabled={imgBusy}
              accessibilityLabel={t('Pesquisar por imagem')}
              style={styles.camBtn}
            >
              {imgBusy ? (
                <ActivityIndicator size="small" color={brand.primary} />
              ) : (
                <Ionicons name="camera-outline" size={20} color={brand.primary} />
              )}
            </Pressable>
          </View>
        </View>
      </View>

      <View style={styles.inner}>
        {/* The categories as tabs, only over a list of results: the home already
            shows them as icons, right below (UX-31). */}
        {browsing || aiMode ? null : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsBar}
            contentContainerStyle={styles.chips}
          >
            {CATEGORIES().map((c) => {
              const on = category === c.slug;
              return (
                <Pressable
                  key={c.slug || 'all'}
                  onPress={() => setCategory(c.slug)}
                  style={[styles.chip, on && styles.chipOn]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {/* One line: where, then Modo IA on the home or the filters on results */}
        <View style={styles.toolRow}>
          <Pressable
            onPress={openPlace}
            style={styles.placeBtn}
            accessibilityRole="button"
            accessibilityLabel={t('Local: {place}. Mudar', { place: placeName })}
          >
            <Ionicons name="location" size={16} color={brand.primary} />
            <Text style={styles.placeText} numberOfLines={1}>
              {placeName}
            </Text>
            <Ionicons name="chevron-down" size={14} color={brand.muted} />
          </Pressable>
          <View style={styles.toolBtns}>
            {toSave && !aiMode ? (
              <Pressable
                onPress={() => void saveSearch()}
                style={styles.filterBtn}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel={t('Avisar-me de anúncios novos nesta pesquisa')}
              >
                <Ionicons name="notifications-outline" size={18} color={brand.primary} />
                {/* The bell alone on narrow phones: the place keeps its name whole. */}
                {width >= 380 ? (
                  <Text style={[styles.filterText, { color: brand.primary }]}>
                    {t('Avisar-me')}
                  </Text>
                ) : null}
              </Pressable>
            ) : null}
            {browsing || aiMode ? (
              <Pressable
                onPress={() => setAiMode((v) => !v)}
                style={[styles.filterBtn, styles.aiBtn, aiMode && styles.aiBtnOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: aiMode }}
                accessibilityLabel={aiMode ? t('Sair do Modo IA') : t('Modo IA')}
              >
                <Ionicons
                  name={aiMode ? 'close' : 'sparkles'}
                  size={16}
                  color={aiMode ? brand.white : brand.primary}
                />
                <Text style={[styles.filterText, { color: aiMode ? brand.white : brand.primary }]}>
                  {t('Modo IA')}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={openFilters}
                style={styles.filterBtn}
                accessibilityRole="button"
                accessibilityLabel={t('Filtros')}
              >
                <Ionicons
                  name="options-outline"
                  size={18}
                  color={filtersActive ? brand.primary : brand.text}
                />
                <Text style={[styles.filterText, filtersActive && { color: brand.primary }]}>
                  {t('Filtros')}
                </Text>
                {filtersActive ? <View style={styles.filterDot} /> : null}
              </Pressable>
            )}
          </View>
        </View>

        {aiMode ? (
          <View style={styles.aiPanel}>
            <Text style={styles.aiHint}>
              {t(
                t(
                  'Escreva uma frase com o que procura, o local e o preço. A IA escolhe os filtros; pode enganar-se, por isso confira-os nos resultados.',
                ),
              )}
            </Text>
            {AI_EXAMPLES().map((x) => (
              <Pressable
                key={x}
                style={styles.aiExample}
                disabled={aiBusy}
                onPress={() => {
                  setAiText(x);
                  void runAi(x);
                }}
                accessibilityRole="button"
              >
                <Ionicons name="sparkles-outline" size={16} color={brand.primaryBright} />
                <Text style={styles.aiExampleText}>{x}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          body
        )}
      </View>

      <Modal
        visible={placeOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPlaceOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setPlaceOpen(false)}>
          <Pressable
            style={[styles.sheet, styles.placeSheet, { paddingBottom: sheetBottom }]}
            onPress={() => {}}
          >
            <View style={styles.handle} />
            <Text style={styles.sheetTitle}>{t('Onde procura?')}</Text>
            <ScrollView>
              {canLocate && provinces ? (
                <Pressable
                  style={styles.sortRow}
                  onPress={() => void nearMe()}
                  disabled={locating}
                  accessibilityRole="button"
                >
                  {locating ? (
                    <ActivityIndicator color={brand.primary} />
                  ) : (
                    <Ionicons name="navigate" size={20} color={brand.primary} />
                  )}
                  <Text style={[styles.sortLabel, { color: brand.primary, fontWeight: '700' }]}>
                    {locating ? t('A localizar…') : t('Perto de mim')}
                  </Text>
                </Pressable>
              ) : null}
              {[null, ...(provinces ?? [])].map((p) => {
                const on = (p?.code ?? '') === (place?.code ?? '');
                return (
                  <Pressable
                    key={p?.code ?? 'all'}
                    style={styles.sortRow}
                    onPress={() => choosePlace(p)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                  >
                    <Ionicons
                      name={on ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={on ? brand.primary : brand.muted}
                    />
                    <Text style={styles.sortLabel}>{p?.name ?? t('Todo o país')}</Text>
                  </Pressable>
                );
              })}
              {provinces === null && !provincesError ? (
                <ActivityIndicator style={{ marginVertical: space.md }} color={brand.primary} />
              ) : null}
              {provincesError ? (
                <Pressable style={styles.sortRow} onPress={loadProvinces}>
                  <Ionicons name="refresh" size={20} color={brand.primary} />
                  <Text style={styles.sortLabel}>
                    {t('Não foi possível carregar as províncias. Tentar de novo')}
                  </Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={filterOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setFilterOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: sheetBottom }]} onPress={() => {}}>
            <View style={styles.handle} />
            <Text style={styles.sheetTitle}>{t('Filtros')}</Text>

            <Text style={styles.sheetLabel}>{t('Ordenar')}</Text>
            {SORTS().map((s) => (
              <Pressable key={s.key} style={styles.sortRow} onPress={() => setDSort(s.key)}>
                <Ionicons
                  name={dSort === s.key ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={dSort === s.key ? brand.primary : brand.muted}
                />
                <Text style={styles.sortLabel}>{s.label}</Text>
              </Pressable>
            ))}

            <Text style={styles.sheetLabel}>{t('Preço (MT)')}</Text>
            <View style={styles.priceRow}>
              <TextInput
                style={styles.priceInput}
                value={dMin}
                onChangeText={setDMin}
                placeholder={t('Mín')}
                placeholderTextColor={brand.muted}
                keyboardType="numeric"
              />
              <Text style={styles.priceDash}>–</Text>
              <TextInput
                style={styles.priceInput}
                value={dMax}
                onChangeText={setDMax}
                placeholder={t('Máx')}
                placeholderTextColor={brand.muted}
                keyboardType="numeric"
              />
            </View>

            <View style={styles.sheetActions}>
              <Pressable style={styles.sheetClear} onPress={clearFilters}>
                <Text style={styles.sheetClearText}>{t('Limpar')}</Text>
              </Pressable>
              <Pressable style={styles.sheetApply} onPress={applyFilters}>
                <Text style={styles.sheetApplyText}>{t('Ver resultados')}</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: brand.page },
  // Centre + cap the content so it doesn't stretch on tablet / web widths.
  inner: { flex: 1, width: '100%', maxWidth: 1100, alignSelf: 'center' },
  topBar: { backgroundColor: brand.soft, paddingHorizontal: space.md, paddingBottom: 10 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    width: '100%',
    maxWidth: 1100,
    alignSelf: 'center',
  },
  logo: { width: 32, height: 32 },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: brand.primaryBright,
    backgroundColor: brand.white,
  },
  // minWidth 0 lets the field shrink, so the clear and camera buttons stay inside.
  searchInput: { flex: 1, minWidth: 0, color: brand.text, fontSize: 16, paddingVertical: 0 },
  camBtn: { width: 28, height: 44, alignItems: 'center', justifyContent: 'center' },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: 10,
    paddingBottom: space.sm,
  },
  placeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, flexShrink: 1 },
  placeText: { fontSize: 15, fontWeight: '700', color: brand.text, flexShrink: 1 },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
  },
  filterText: { fontSize: 14, fontWeight: '600', color: brand.text },
  aiBtn: {
    paddingHorizontal: 14,
    borderRadius: 22,
    borderColor: brand.primaryBright,
    backgroundColor: brand.white,
  },
  aiBtnOn: { backgroundColor: brand.primary, borderColor: brand.primary },
  toolBtns: { flexDirection: 'row', gap: 6 },
  filterDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: brand.primary,
  },
  feedHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    marginBottom: space.md,
  },
  feedTitle: { fontSize: 18, fontWeight: '800', color: brand.text, letterSpacing: -0.2 },
  resultCount: { fontSize: 14, fontWeight: '600', color: brand.muted },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  sortBtnText: { fontSize: 14, fontWeight: '700', color: brand.primary },
  placeSheet: { maxHeight: '75%' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: brand.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: space.lg,
    paddingBottom: space.xl,
    gap: space.xs,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: brand.border,
    marginBottom: space.sm,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: brand.text, marginBottom: space.xs },
  sheetLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: brand.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: space.md,
  },
  sortRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 8 },
  sortLabel: { fontSize: 15, color: brand.text },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs },
  priceInput: {
    flex: 1,
    // Without this a text field keeps its default width on the web and the
    // second field is pushed off the sheet.
    minWidth: 0,
    height: 46,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    backgroundColor: brand.bg,
    color: brand.text,
    fontSize: 15,
  },
  priceDash: { color: brand.muted, fontSize: 16 },
  sheetActions: { flexDirection: 'row', gap: space.sm, marginTop: space.lg },
  sheetClear: {
    flex: 1,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetClearText: { color: brand.text, fontWeight: '700' },
  sheetApply: {
    flex: 2,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetApplyText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  chipsBar: { flexGrow: 0, flexShrink: 0, backgroundColor: brand.soft },
  chips: { paddingHorizontal: space.md, gap: space.lg, alignItems: 'center' },
  chip: {
    height: 40,
    justifyContent: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  chipOn: { borderBottomColor: brand.primaryBright },
  aiPanel: { padding: space.md, gap: space.sm },
  aiHint: { color: brand.muted, fontSize: 14, lineHeight: 20, marginBottom: space.xs },
  aiExample: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 48,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: brand.white,
  },
  aiExampleText: { color: brand.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  chipText: { fontSize: 16, fontWeight: '700', color: brand.text },
  chipTextOn: { color: brand.primaryDark },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    padding: space.xl,
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: space.xl * 2,
  },
  muted: { color: brand.muted, textAlign: 'center' },
  retry: {
    backgroundColor: brand.primary,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.md,
  },
  retryText: { color: '#fff', fontWeight: '600' },
  listWrap: { flex: 1, width: '100%' },
  list: { padding: space.md, paddingTop: space.sm, backgroundColor: brand.page, flexGrow: 1 },
  row: { gap: space.md },
});
