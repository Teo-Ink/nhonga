import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { requestOtp, setToken, verifyOtp, type AuthUser } from '@/lib/api';
import { brand, radius, space } from '@/lib/theme';

// Sign-in in two short steps (number, then the code), small enough to sit
// inside another screen. The listing form shows it at the last step, so a
// seller who is not signed in never leaves a filled-in form (same idea as the
// website, AUTH-10). The account tab keeps its own full-page version.
export function SignInInline({ onSignedIn }: { onSignedIn: (user: AuthUser) => void }) {
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [devCode, setDevCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function sendCode() {
    setError('');
    setBusy(true);
    try {
      const r = await requestOtp(phone.trim());
      setChallengeId(r.challengeId);
      setDevCode(r.devCode ?? '');
      setStep('code');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível enviar o código.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setError('');
    setBusy(true);
    try {
      const r = await verifyOtp(challengeId, code.trim());
      await setToken(r.sessionToken);
      onSignedIn(r.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'O código não está certo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Entre para publicar</Text>
      {step === 'phone' ? (
        <>
          <Text style={styles.lead}>
            Os compradores contactam-no por este número. Enviamos um código por SMS.
          </Text>
          <Text style={styles.label}>Telemóvel</Text>
          <TextInput
            style={styles.input}
            value={phone}
            onChangeText={setPhone}
            placeholder="84 123 4567"
            placeholderTextColor={brand.muted}
            keyboardType="phone-pad"
            accessibilityLabel="Telemóvel"
          />
          <Pressable
            style={[styles.cta, busy && styles.ctaBusy]}
            onPress={sendCode}
            disabled={busy}
            accessibilityRole="button"
          >
            <Text style={styles.ctaText}>{busy ? 'A enviar…' : 'Enviar código'}</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.lead}>Enviámos um código para {phone}.</Text>
          {devCode ? <Text style={styles.dev}>Código de teste: {devCode}</Text> : null}
          <Text style={styles.label}>Código</Text>
          <TextInput
            style={[styles.input, styles.code]}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            placeholderTextColor={brand.muted}
            keyboardType="number-pad"
            accessibilityLabel="Código"
          />
          <Pressable
            style={[styles.cta, busy && styles.ctaBusy]}
            onPress={confirm}
            disabled={busy}
            accessibilityRole="button"
          >
            <Text style={styles.ctaText}>{busy ? 'A verificar…' : 'Confirmar'}</Text>
          </Pressable>
          <Pressable onPress={() => setStep('phone')} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.link}>Usar outro número</Text>
          </Pressable>
        </>
      )}
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.surface,
  },
  title: { color: brand.text, fontSize: 18, fontWeight: '800' },
  lead: { color: brand.muted, fontSize: 15, lineHeight: 21 },
  label: { color: brand.text, fontSize: 15, fontWeight: '600', marginTop: space.xs },
  input: {
    height: 48,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
    color: brand.text,
    fontSize: 16,
  },
  code: { fontSize: 22, letterSpacing: 6, textAlign: 'center' },
  cta: {
    marginTop: space.sm,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaBusy: { opacity: 0.6 },
  ctaText: { color: brand.white, fontWeight: '800', fontSize: 16 },
  link: { color: brand.primary, fontWeight: '600', textAlign: 'center', paddingVertical: space.sm },
  dev: {
    color: brand.primary,
    backgroundColor: brand.surfaceSunken,
    padding: space.sm,
    borderRadius: radius.sm,
  },
  error: { color: brand.danger },
});
