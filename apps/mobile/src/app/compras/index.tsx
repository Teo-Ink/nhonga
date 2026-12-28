import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { styles } from '@/components/purchases/parts';
import { SignInInline } from '@/components/SignInInline';
import { formatMZN, getToken, listPurchases } from '@/lib/api';
import { statusText, type Purchase } from '@/lib/purchases';
import { brand, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

/** What I bought and sold with the Compra Protegida, newest first (BUY-01). */
export default function PurchasesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [items, setItems] = useState<Purchase[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const token = await getToken();
    setSignedIn(token !== null);
    if (!token) return;
    try {
      setItems((await listPurchases()).items);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (signedIn === false) {
    return (
      <View style={{ padding: space.lg }}>
        <SignInInline onSignedIn={() => void load()} />
      </View>
    );
  }
  if (signedIn === null || (items === null && !failed)) {
    return <ActivityIndicator style={{ marginTop: space.xl }} color={brand.primary} />;
  }
  return (
    <FlatList
      data={items ?? []}
      keyExtractor={(p) => `${p.id}-${p.side}`}
      contentContainerStyle={{
        padding: space.md,
        gap: space.sm,
        paddingBottom: space.xl + insets.bottom,
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
      ListEmptyComponent={
        <Text style={[styles.text, { textAlign: 'center', padding: space.xl }]}>
          {failed
            ? t('Não foi possível carregar. Puxe para tentar de novo.')
            : t('Ainda não tem compras nem vendas com proteção.')}
        </Text>
      }
      renderItem={({ item }) => (
        <Pressable
          style={({ pressed }) => [styles.card, { gap: 4 }, pressed && styles.dim]}
          onPress={() => router.push({ pathname: '/compras/[id]', params: { id: item.id } })}
          accessibilityRole="button"
        >
          <Text style={styles.title}>{item.product.title}</Text>
          <Text style={styles.text}>
            {item.side === 'buyer'
              ? t('Comprado a {name}', { name: item.otherName })
              : t('Vendido a {name}', { name: item.otherName })}
            {', '}
            {formatMZN(item.totalCents)}
          </Text>
          <Text style={[styles.text, styles.strong]}>{statusText(item.status)}</Text>
        </Pressable>
      )}
    />
  );
}
