import { MESSAGE_RISK_TEXT, messageRisk } from '@/lib/message-risk';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import {
  blockConversation,
  getThread,
  notificationPrefs,
  reportMessage,
  sendMessage,
  setWhatsappNotice,
  unblockConversation,
  type MessageReportReason,
  type Thread,
} from '@/lib/api';
import { NotifyAsk } from '@/components/NotifyAsk';
import { canSend, whenLabel } from '@/lib/messages';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

/** Remembers, on this device, that the WhatsApp offer was answered. */
const WA_OFFER_KEY = 'nhonga.wa-offer';

/** Why a message is reported (AUD-14), in the order shown. */
const REPORT_REASONS: readonly [MessageReportReason, string][] = [
  ['scam', 'Burla'],
  ['offensive', 'Ofensiva'],
  ['spam', 'Spam'],
  ['other', 'Outro motivo'],
];

/** How often an open conversation looks for new messages. */
const REFRESH_MS = 8000;

/** One conversation: the messages, a box to answer, and a way to block. */
export default function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const [blocked, setBlocked] = useState(false);
  // AUD-14: the message being reported, and the ones already reported here.
  const [reporting, setReporting] = useState<string | null>(null);
  const [reported, setReported] = useState<ReadonlySet<string>>(new Set());
  // MSG-WA: offer WhatsApp notices once, to people who have not chosen yet.
  const [waOffer, setWaOffer] = useState<'hidden' | 'offer' | 'done'>('hidden');

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        if ((await SecureStore.getItemAsync(WA_OFFER_KEY)) === '1') return;
        const p = await notificationPrefs();
        if (live && p.whatsappAvailable && !p.whatsapp) setWaOffer('offer');
      } catch {
        // No offer when the choice cannot be read.
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  function closeWaOffer(next: 'hidden' | 'done') {
    setWaOffer(next);
    void SecureStore.setItemAsync(WA_OFFER_KEY, '1').catch(() => {});
  }
  async function acceptWa() {
    try {
      await setWhatsappNotice(true);
      closeWaOffer('done');
    } catch (e) {
      setNote(e instanceof Error ? e.message : t('Não foi possível guardar. Tente de novo.'));
    }
  }

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setThread(await getThread(id));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [id]);

  // Load on open and keep looking for answers while the screen is in front.
  useFocusEffect(
    useCallback(() => {
      void load();
      const t = setInterval(() => void load(), REFRESH_MS);
      return () => clearInterval(t);
    }, [load]),
  );

  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [thread?.messages.length]);

  async function send() {
    if (!id || sending || !canSend(text)) return;
    setSending(true);
    setNote('');
    try {
      await sendMessage(id, text.trim());
      setText('');
      await load();
    } catch (e) {
      setNote(e instanceof Error ? e.message : t('Não foi possível enviar. Tente de novo.'));
    } finally {
      setSending(false);
    }
  }

  async function report(messageId: string, reason: MessageReportReason) {
    if (!id) return;
    setReporting(null);
    try {
      await reportMessage(id, messageId, reason);
      setReported((prev) => new Set(prev).add(messageId));
      setNote('');
    } catch (e) {
      setNote(e instanceof Error ? e.message : t('Não foi possível denunciar. Tente de novo.'));
    }
  }

  function askBlock() {
    if (!id || !thread) return;
    if (blocked) {
      unblockConversation(id)
        .then(() => {
          setBlocked(false);
          setNote('');
        })
        .catch((e: unknown) => setNote(e instanceof Error ? e.message : t('Tente de novo.')));
      return;
    }
    Alert.alert(
      t('Bloquear {name}?', { name: thread.counterpart }),
      t('Deixam de poder trocar mensagens. Pode desbloquear mais tarde nesta conversa.'),
      [
        { text: t('Cancelar'), style: 'cancel' },
        {
          text: t('Bloquear'),
          style: 'destructive',
          onPress: () => {
            blockConversation(id)
              .then(() => {
                setBlocked(true);
                setNote(t('Bloqueado. Nenhum dos dois pode enviar mensagens nesta conversa.'));
              })
              .catch((e: unknown) =>
                setNote(e instanceof Error ? e.message : t('Não foi possível bloquear agora.')),
              );
          },
        },
      ],
    );
  }

  const header = (
    <Stack.Screen
      options={{
        title: thread?.counterpart ?? t('Conversa'),
        headerRight: () =>
          thread ? (
            <Pressable
              onPress={askBlock}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={blocked ? t('Desbloquear') : `Bloquear ${thread.counterpart}`}
            >
              <Text style={styles.block}>{blocked ? t('Desbloquear') : t('Bloquear')}</Text>
            </Pressable>
          ) : null,
      }}
    />
  );

  if (!thread) {
    return (
      <View style={styles.center}>
        {header}
        {failed ? (
          <Text style={styles.muted}>{t('Não foi possível abrir a conversa.')}</Text>
        ) : (
          <ActivityIndicator color={brand.primary} />
        )}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      {header}
      <ScrollView ref={scroll} contentContainerStyle={styles.messages}>
        {thread.productTitle ? (
          <Text style={styles.about}>
            {t('Sobre:')} {thread.productTitle}
          </Text>
        ) : null}
        {thread.messages.some((m) => m.mine) ? (
          <NotifyAsk question={t('Avisamos quando lhe responderem?')} />
        ) : null}
        {thread.messages.map((m) => (
          <View key={m.id} style={[styles.bubble, m.mine ? styles.mine : styles.theirs]}>
            {m.removed ? (
              <Text style={[styles.text, styles.removed, m.mine && styles.textMine]}>
                {t('Mensagem removida pela equipa do Nhonga.')}
              </Text>
            ) : (
              <Text style={[styles.text, m.mine && styles.textMine]}>{m.body}</Text>
            )}
            {!m.mine && !m.removed && messageRisk(m.body) ? (
              // GROW-03: a warning beside messages that look like a scam.
              <Text style={styles.warn} accessibilityRole="alert">
                {t(MESSAGE_RISK_TEXT[messageRisk(m.body)!])}
              </Text>
            ) : null}
            {m.mine || m.removed ? null : reported.has(m.id) ? (
              <Text style={styles.reportDone}>
                {t('Denúncia enviada. A nossa equipa vai ver esta conversa.')}
              </Text>
            ) : reporting === m.id ? (
              <View style={styles.reportRow}>
                {REPORT_REASONS.map(([reason, label]) => (
                  <Pressable
                    key={reason}
                    onPress={() => void report(m.id, reason)}
                    hitSlop={8}
                    accessibilityRole="button"
                    style={styles.reportChip}
                  >
                    <Text style={styles.reportChipText}>{t(label)}</Text>
                  </Pressable>
                ))}
                <Pressable
                  onPress={() => setReporting(null)}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text style={styles.reportLink}>{t('Cancelar')}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                onPress={() => setReporting(m.id)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('Denunciar mensagem')}
              >
                <Text style={styles.reportLink}>{t('Denunciar mensagem')}</Text>
              </Pressable>
            )}
            <Text style={[styles.time, m.mine && styles.timeMine]}>{whenLabel(m.createdAt)}</Text>
          </View>
        ))}
        {waOffer === 'offer' ? (
          <View style={styles.waOffer}>
            <Text style={styles.waTitle}>{t('Saiba logo quando lhe responderem')}</Text>
            <Text style={styles.waText}>
              {t(
                'Avisamos no WhatsApp, no número com que entrou. No máximo um aviso por hora em cada conversa; o texto das mensagens fica no Nhonga.',
              )}
            </Text>
            <View style={styles.waActions}>
              <Pressable
                onPress={() => void acceptWa()}
                accessibilityRole="button"
                style={styles.waPrimary}
              >
                <Text style={styles.waPrimaryText}>{t('Avisar no WhatsApp')}</Text>
              </Pressable>
              <Pressable
                onPress={() => closeWaOffer('hidden')}
                accessibilityRole="button"
                hitSlop={8}
                style={styles.waSecondary}
              >
                <Text style={styles.waSecondaryText}>{t('Agora não')}</Text>
              </Pressable>
            </View>
          </View>
        ) : waOffer === 'done' ? (
          <Text style={styles.reportDone}>
            {t('Feito. Vai receber um aviso no WhatsApp quando lhe responderem.')}
          </Text>
        ) : null}
        <Text style={styles.safety}>
          {t(
            t(
              'Pague só depois de ver o produto, num lugar público. Nunca partilhe códigos, PIN ou senhas.',
            ),
          )}
        </Text>
      </ScrollView>
      {note ? (
        <Text style={styles.note} accessibilityRole="alert">
          {note}
        </Text>
      ) : null}
      <View style={[styles.composer, { paddingBottom: space.sm + insets.bottom }]}>
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder={t('Escreva uma mensagem')}
          multiline
          maxLength={2000}
          editable={!blocked}
          accessibilityLabel={t('Mensagem')}
        />
        <Pressable
          style={[styles.send, (!canSend(text) || sending || blocked) && styles.sendOff]}
          onPress={() => void send()}
          disabled={!canSend(text) || sending || blocked}
          accessibilityRole="button"
          accessibilityLabel={t('Enviar')}
        >
          {sending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Ionicons name="send" size={18} color="#fff" />
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: brand.page },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  muted: { color: brand.muted, fontSize: 15 },
  block: { color: brand.danger, fontSize: 15, fontWeight: '700' },
  messages: { padding: space.md, gap: space.sm },
  about: { textAlign: 'center', color: brand.muted, fontSize: 13, marginBottom: space.sm },
  bubble: {
    maxWidth: '82%',
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  mine: { alignSelf: 'flex-end', backgroundColor: brand.primary, borderBottomRightRadius: 4 },
  theirs: {
    alignSelf: 'flex-start',
    backgroundColor: brand.surface,
    borderWidth: 1,
    borderColor: brand.border,
    borderBottomLeftRadius: 4,
  },
  text: { fontSize: 15, color: brand.text, lineHeight: 20 },
  textMine: { color: '#fff' },
  time: { fontSize: 11, color: brand.muted, marginTop: 2, alignSelf: 'flex-end' },
  timeMine: { color: 'rgba(255,255,255,0.8)' },
  warn: {
    marginTop: 6,
    padding: 6,
    borderLeftWidth: 3,
    borderLeftColor: brand.danger,
    backgroundColor: '#fff2f1',
    color: '#921926',
    fontSize: 12,
    lineHeight: 16,
  },
  waOffer: {
    marginTop: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: brand.border,
    borderLeftWidth: 4,
    borderLeftColor: brand.primaryBright,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
  },
  waTitle: { fontSize: 15, fontWeight: '700', color: brand.text },
  waText: { marginTop: 4, fontSize: 13, lineHeight: 18, color: brand.muted },
  waActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
  },
  waPrimary: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: brand.primary,
  },
  waPrimaryText: { color: brand.white, fontWeight: '700' },
  waSecondary: { minHeight: 44, justifyContent: 'center' },
  waSecondaryText: { color: brand.muted, fontWeight: '600' },
  removed: { fontStyle: 'italic', opacity: 0.75 },
  reportLink: { marginTop: 6, fontSize: 12, color: brand.muted, textDecorationLine: 'underline' },
  reportDone: { marginTop: 6, fontSize: 12, color: brand.muted },
  reportRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 6 },
  reportChip: {
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.lg,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  reportChipText: { fontSize: 12, color: brand.text },
  safety: { textAlign: 'center', color: brand.muted, fontSize: 12, marginTop: space.md },
  note: { color: brand.danger, fontSize: 14, fontWeight: '600', paddingHorizontal: space.md },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    backgroundColor: brand.surface,
    borderTopWidth: 1,
    borderTopColor: brand.border,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: 15,
    color: brand.text,
    backgroundColor: brand.page,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendOff: { opacity: 0.45 },
});
