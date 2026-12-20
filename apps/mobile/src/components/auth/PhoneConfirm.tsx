import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CodeField } from '@/components/auth/CodeField';
import { PhoneField } from '@/components/auth/PhoneField';
import { requestPhoneLink, verifyPhoneLink, type AuthUser } from '@/lib/api';
import { phoneDigits, phoneOperator } from '@/lib/phone-input';
import { brand, radius, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

// Every Nhonga account has a number confirmed by SMS (sign-in standard of
// 20 Dec 2026). An account opened with Google, Facebook or Apple, or an older
// one never confirmed, comes here right after signing in: number, then the
// SMS code. Nothing else in the account works until then (the server answers
// "phone_required"). Signing out stays possible.
export function PhoneConfirm({
  onDone,
  onSignOut,
}: {
  onDone: (user: AuthUser) => void;
  onSignOut: () => void;
}) {
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [codeLength, setCodeLength] = useState(8);
  const [devCode, setDevCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function sendCode() {
    setError('');
    setBusy(true);
    try {
      const r = await requestPhoneLink(phoneDigits(phone));
      setChallengeId(r.challengeId);
      setCodeLength(r.codeLength === 6 ? 6 : 8);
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
      onDone(await verifyPhoneLink(challengeId, (typed ?? code).trim()));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('O código não está certo.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title} accessibilityRole="header">
        {t('Confirme o seu número para continuar')}
      </Text>
      {step === 'phone' ? (
        <>
          <Text style={styles.lead}>
            {t(
              'Todas as contas Nhonga têm um número de telemóvel confirmado. Enviamos um código por SMS.',
            )}
          </Text>
          <PhoneField
            value={phone}
            onChange={setPhone}
            onSubmit={() => phoneOperator(phone) !== null && void sendCode()}
          />
          <Pressable
            style={[styles.cta, (busy || phoneOperator(phone) === null) && styles.ctaBusy]}
            onPress={() => void sendCode()}
            disabled={busy || phoneOperator(phone) === null}
            accessibilityRole="button"
          >
            <Text style={styles.ctaText}>{busy ? t('A enviar…') : t('Enviar código')}</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text style={styles.lead}>
            {t('Enviámos um código por SMS para +258')} {phone}.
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
            length={codeLength}
          />
          <Pressable
            style={[styles.cta, (busy || code.length !== codeLength) && styles.ctaBusy]}
            onPress={() => void confirm()}
            disabled={busy || code.length !== codeLength}
            accessibilityRole="button"
          >
            <Text style={styles.ctaText}>{busy ? t('A confirmar…') : t('Confirmar número')}</Text>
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
      <Pressable onPress={onSignOut} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.link}>{t('Terminar sessão')}</Text>
      </Pressable>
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
