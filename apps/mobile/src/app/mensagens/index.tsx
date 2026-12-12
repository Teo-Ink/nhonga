import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SignInInline } from '@/components/SignInInline';
import { getToken, listConversations, type Conversation } from '@/lib/api';
import { whenLabel } from '@/lib/messages';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

/** My conversations with sellers and buyers, newest first. */
export default function MessagesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [items, setItems] = useState<Conversation[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const token = await getToken();
    setSignedIn(token !== null);
    if (!token) return;
    try {
      const r = await listConversations();
      setItems(r.items);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  // Reload whenever the screen comes back (after reading a conversation).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (signedIn === false) {
    return (
      <View style={styles.page}>
        <Text style={styles.lead}>{t('Entre para ver as suas mensagens.')}</Text>
        <SignInInline onSignedIn={() => void load()} />
      </View>
    );
  }
  if (signedIn === null || (items === null && !failed)) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={brand.primary} />
      </View>
    );
  }

  return (
    <FlatList
      data={items ?? []}
      keyExtractor={(c) => c.id}
      contentContainerStyle={[styles.list, { paddingBottom: space.xl + insets.bottom }]}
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
        <View style={styles.empty}>
          <Ionicons name="chatbubbles-outline" size={40} color={brand.muted} />
          <Text style={styles.lead}>
            {failed
              ? t('Não foi possível carregar as mensagens. Puxe para tentar de novo.')
              : t(
                  'Ainda não tem mensagens. Abra um anúncio e toque em «Mensagem» para falar com o vendedor.',
                )}
          </Text>
        </View>
      }
      renderItem={({ item }) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          onPress={() => router.push({ pathname: '/mensagens/[id]', params: { id: item.id } })}
          accessibilityRole="button"
          accessibilityLabel={
            t('Conversa com {name}', { name: item.counterpart }) +
            (item.unread > 0 ? t(', {n} por ler', { n: item.unread }) : '')
          }
        >
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{item.counterpart.slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={styles.body}>
            <View style={styles.topLine}>
              <Text style={styles.name} numberOfLines={1}>
                {item.counterpart}
              </Text>
              <Text style={styles.when}>{whenLabel(item.lastMessageAt)}</Text>
            </View>
            {item.productTitle ? (
              <Text style={styles.product} numberOfLines={1}>
                {item.role === 'seller' ? t('Sobre o seu anúncio: ') : ''}
                {item.productTitle}
              </Text>
            ) : null}
            <Text style={[styles.last, item.unread > 0 && styles.lastUnread]} numberOfLines={1}>
              {item.lastMessage ?? ''}
            </Text>
          </View>
          {item.unread > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{item.unread}</Text>
            </View>
          ) : null}
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: space.lg, gap: space.md, backgroundColor: brand.page },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  lead: { fontSize: 15, color: brand.muted, textAlign: 'center', lineHeight: 21 },
  list: { padding: space.md, gap: space.sm, flexGrow: 1 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    padding: space.xl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    backgroundColor: brand.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
  },
  pressed: { opacity: 0.7 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: brand.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 18, fontWeight: '800', color: brand.primary },
  body: { flex: 1, gap: 2 },
  topLine: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  name: { flex: 1, fontSize: 15, fontWeight: '700', color: brand.text },
  when: { fontSize: 12, color: brand.muted },
  product: { fontSize: 13, color: brand.primary, fontWeight: '600' },
  last: { fontSize: 14, color: brand.muted },
  lastUnread: { color: brand.text, fontWeight: '600' },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
});
