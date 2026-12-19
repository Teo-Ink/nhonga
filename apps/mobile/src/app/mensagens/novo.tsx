import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SignInInline } from '@/components/SignInInline';
import { getToken, startConversation } from '@/lib/api';
import { canSend, firstMessage, linkLabel } from '@/lib/messages';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

/** The first message to a seller, from a listing. Asks to sign in first. */
export default function NewMessageScreen() {
  const params = useLocalSearchParams<{
    vendor: string;
    product?: string;
    title?: string;
    seller?: string;
  }>();
  const { vendor, product } = params;
  // These two come from the link, which anyone can write (SEC-APP-01).
  const title = linkLabel(params.title);
  const seller = linkLabel(params.seller, 60);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [text, setText] = useState(() => firstMessage(title));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    void getToken().then((t) => setSignedIn(t !== null));
  }, []);

  async function send() {
    if (!vendor || busy || !canSend(text)) return;
    setBusy(true);
    setProblem('');
    try {
      const { id } = await startConversation({
        vendorSlug: vendor,
        ...(product ? { productSlug: product } : {}),
        body: text.trim(),
      });
      router.replace({ pathname: '/mensagens/[id]', params: { id } });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : t('Não foi possível enviar. Tente de novo.'));
      setBusy(false);
    }
  }

  if (signedIn === null) {
    return (
      <View style={styles.center}>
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
      <ScrollView
        contentContainerStyle={[styles.page, { paddingBottom: space.xl + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.to}>
          {t('Para:')} {seller ?? 'o vendedor'}
        </Text>
        {title ? (
          <Text style={styles.about}>
            {t('Sobre:')} {title}
          </Text>
        ) : null}
        {signedIn ? (
          <>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              multiline
              maxLength={2000}
              textAlignVertical="top"
              accessibilityLabel={t('Mensagem')}
              autoFocus
            />
            {problem ? (
              <Text style={styles.problem} accessibilityRole="alert">
                {problem}
              </Text>
            ) : null}
            <Pressable
              style={[styles.send, (!canSend(text) || busy) && styles.sendOff]}
              onPress={() => void send()}
              disabled={!canSend(text) || busy}
              accessibilityRole="button"
            >
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.sendText}>{t('Enviar mensagem')}</Text>
              )}
            </Pressable>
            <Text style={styles.hint}>
              {t('A resposta chega a Conta → Mensagens e por notificação.')}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.hint}>
              {t('Para enviar uma mensagem, entre com o seu número.')}
            </Text>
            <SignInInline onSignedIn={() => setSignedIn(true)} />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: brand.page },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  page: { padding: space.lg, gap: space.md },
  to: { fontSize: 17, fontWeight: '800', color: brand.text },
  about: { fontSize: 14, color: brand.primary, fontWeight: '600' },
  input: {
    minHeight: 140,
    backgroundColor: brand.surface,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    padding: space.md,
    fontSize: 16,
    color: brand.text,
  },
  problem: { color: brand.danger, fontSize: 14, fontWeight: '600' },
  send: {
    backgroundColor: brand.primary,
    borderRadius: radius.pill,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendOff: { opacity: 0.5 },
  sendText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  hint: { fontSize: 13, color: brand.muted },
});
