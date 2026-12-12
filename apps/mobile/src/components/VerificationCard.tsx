import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { requestVerification, type Verification } from '@/lib/api';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

// The seller's side of the "Vendedor verificado" selo (GROW-02), as on the
// website's profile page: what it means, how the team checks, and the button.
export function VerificationCard({ initial }: { initial: Verification }) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function ask() {
    setBusy(true);
    setFailed(false);
    try {
      setV(await requestVerification());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons
          name={v.state === 'verified' ? 'shield-checkmark' : 'shield-checkmark-outline'}
          size={22}
          color={brand.primary}
        />
        <Text style={styles.title}>{t('Vendedor verificado')}</Text>
      </View>
      {v.state === 'verified' ? (
        <Text style={styles.ok}>{t('A sua loja tem o selo de vendedor verificado.')}</Text>
      ) : (
        <>
          <Text style={styles.body}>
            {t(
              t(
                'O selo mostra aos compradores que a equipa do Nhonga confirmou quem é. Depois de pedir, contactamo-lo por WhatsApp para ver o seu BI ou o registo da loja. Não guardamos cópia dos documentos.',
              ),
            )}
          </Text>
          {v.state === 'requested' ? (
            <Text style={styles.ok}>{t('Pedido recebido. Vamos contactá-lo por WhatsApp.')}</Text>
          ) : null}
          {v.state === 'declined' ? (
            <Text style={styles.bad}>
              {t('Não foi aprovada:')} {v.reason}
            </Text>
          ) : null}
          {v.state === 'none' || v.state === 'declined' ? (
            <Pressable
              style={[styles.btn, busy && { opacity: 0.6 }]}
              onPress={() => void ask()}
              disabled={busy}
              accessibilityRole="button"
            >
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.btnText}>
                  {v.state === 'declined' ? t('Pedir de novo') : t('Pedir verificação')}
                </Text>
              )}
            </Pressable>
          ) : null}
          {failed ? (
            <Text style={styles.bad}>{t('Não foi possível enviar. Tente de novo.')}</Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: brand.surface,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.sm,
    borderWidth: 1,
    borderColor: brand.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { fontSize: 16, fontWeight: '700', color: brand.text },
  body: { fontSize: 14, lineHeight: 20, color: brand.muted },
  ok: { fontSize: 14, fontWeight: '600', color: brand.primary },
  bad: { fontSize: 14, color: brand.danger },
  btn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: brand.primary,
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
