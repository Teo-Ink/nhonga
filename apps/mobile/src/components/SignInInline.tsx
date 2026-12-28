import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CodeField } from '@/components/auth/CodeField';
import { ConsentCheck, TRANSFER_CONSENT, TRANSFER_REQUIRED } from '@/components/ConsentCheck';
import { PhoneField } from '@/components/auth/PhoneField';
import { requestOtp, setToken, verifyOtp, type AuthUser } from '@/lib/api';
import { phoneDigits, phoneOperator } from '@/lib/phone-input';
import { useSmsCode } from '@/lib/sms-code';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

// Sign-in in two short steps (number, then the code), small enough to sit
// inside another screen. The listing form shows it at the last step, so a
// seller who is not signed in never leaves a filled-in form (same idea as the
// website, AUTH-10). The account tab keeps its own full-page version.
export function SignInInline({ onSignedIn }: { onSignedIn: (user: AuthUser) => void }) {
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [sentBy, setSentBy] = useState('sms');
  const sms = useSmsCode();
  const [devCode, setDevCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [transferOk, setTransferOk] = useState(false);

  async function sendCode() {
    setError('');
    setBusy(true);
    try {
      const r = await requestOtp(phoneDigits(phone), sms.start());
      sms.sent(r);
      setSentBy(r.channel ?? 'sms');
      setChallengeId(r.challengeId);
      setDevCode(r.devCode ?? '');
      setCode('');
      setStep('code');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Não foi possível enviar o código.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(typed?: string) {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const r = await verifyOtp(challengeId, (typed ?? code).trim(), transferOk);
      await setToken(r.sessionToken);
      onSignedIn(r.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('O código não está certo.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title}>{t('Entre para publicar')}</Text>
      {step === 'phone' ? (
        <>
          <Text style={styles.lead}>
            {t('Os compradores contactam-no por este número. Enviamos um código.')}
          </Text>
          <PhoneField
            value={phone}
            onChange={setPhone}
            onSubmit={() => phoneOperator(phone) !== null && void sendCode()}
          />
          <ConsentCheck checked={transferOk} onChange={setTransferOk} label={t(TRANSFER_CONSENT)} />
          <Pressable
            style={[styles.cta, (busy || phoneOperator(phone) === null) && styles.ctaBusy]}
            onPress={() => (transferOk ? void sendCode() : setError(t(TRANSFER_REQUIRED)))}
            disabled={busy || phoneOperator(phone) === null}
            accessibilityRole="button"
          >
            <Text style={styles.ctaText}>{busy ? 'A enviar…' : t('Enviar código')}</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.lead}>
            {sentBy === 'whatsapp'
              ? t('Enviámos um código pelo WhatsApp para +258')
              : t('Enviámos um código por SMS para +258')}{' '}
            {phone}.
          </Text>
          {devCode ? (
            <Text style={styles.dev}>
              {t('Código de teste:')} {devCode}
            </Text>
          ) : null}
          <CodeField
            value={code}
            onChange={setCode}
            onComplete={(c) => void confirm(c)}
            invalid={error !== ''}
            incoming={sms.code}
            waiting={sms.waiting}
          />
          <Pressable
            style={[styles.cta, (busy || code.length !== 6) && styles.ctaBusy]}
            onPress={() => void confirm()}
            disabled={busy || code.length !== 6}
            accessibilityRole="button"
          >
            <Text style={styles.ctaText}>{busy ? 'A verificar…' : t('Entrar')}</Text>
          </Pressable>
          <Pressable onPress={() => setStep('phone')} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.link}>{t('Usar outro número')}</Text>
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
