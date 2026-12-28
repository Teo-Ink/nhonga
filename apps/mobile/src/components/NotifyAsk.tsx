import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { canAskForPush, registerForPush } from '@/lib/push';
import { t } from '@/lib/i18n';
import { brand, radius, space } from '@/lib/theme';
import { mayAskAgain } from '@/lib/welcome';

// Asks about notices when their use is plain: after a listing or a message
// (UX-32). The phone's own question only appears after "Sim", and "Agora não"
// is respected for a week.
const KEY = 'nhonga.push-no';

export function NotifyAsk({ question }: { question: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([canAskForPush(), SecureStore.getItemAsync(KEY)])
      .then(([can, no]) => live && setShow(can && mayAskAgain(no, Date.now())))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!show) return null;
  function later() {
    setShow(false);
    void SecureStore.setItemAsync(KEY, String(Date.now())).catch(() => {});
  }
  return (
    <View style={styles.card}>
      <Text style={styles.text}>{question}</Text>
      <View style={styles.row}>
        <Pressable
          style={styles.yes}
          accessibilityRole="button"
          onPress={() => {
            setShow(false);
            void registerForPush().catch(() => {});
          }}
        >
          <Text style={styles.yesText}>{t('Sim, avisem-me')}</Text>
        </Pressable>
        <Pressable style={styles.no} accessibilityRole="button" onPress={later}>
          <Text style={styles.noText}>{t('Agora não')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    marginVertical: space.md,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: brand.soft,
  },
  text: { color: brand.text, fontSize: 16, lineHeight: 22 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  yes: {
    minHeight: 46,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: brand.primary,
  },
  yesText: { color: brand.white, fontSize: 15, fontWeight: '700' },
  no: { minHeight: 46, justifyContent: 'center', paddingHorizontal: space.md },
  noText: { color: brand.primary, fontSize: 15, fontWeight: '700' },
});
