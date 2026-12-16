import { Redirect } from 'expo-router';
import { sellsDigitalServices } from '@/lib/store-rules';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  formatMZN,
  getProPlans,
  getWallet,
  subscribePro,
  type ProMonths,
  type ProPlan,
  type WalletView,
} from '@/lib/api';
import { ConsentCheck, START_NOW, START_NOW_REQUIRED } from '@/components/ConsentCheck';
import { ActionKeys } from '@/lib/action-key';
import { brand, radius, space } from '@/lib/theme';
import { locale, t } from '@/lib/i18n';

const PERIODS = (): { months: ProMonths; label: string }[] => [
  { months: 1, label: t('1 mês') },
  { months: 3, label: t('3 meses') },
  { months: 12, label: t('12 meses') },
];

function priceFor(p: ProPlan, months: ProMonths): number {
  return months === 12 ? p.price12Cents : months === 3 ? p.price3Cents : p.priceCents;
}

function benefits(p: ProPlan): string[] {
  return [
    p.listingLimit === null
      ? t('Anúncios sem limite')
      : t('Até {n} anúncios activos', { n: p.listingLimit }),
    p.restrictedLimit === null
      ? t('Viaturas e imóveis sem limite')
      : t('Até {n} em viaturas e imóveis', { n: p.restrictedLimit }),
    t('{n} fotos por anúncio', { n: p.photoLimit }),
    p.monthlyBoosts > 0
      ? t('{n} destaques de 7 dias por mês', { n: p.monthlyBoosts })
      : t('Sem destaques incluídos'),
  ];
}

// Nhonga Pro plans (PRO-05). Paid from the wallet balance, like on the website:
// the app never takes a card or a mobile-money PIN here.
export default function PlansScreen() {
  // The iPhone app sells no digital services (lib/store-rules): a link here
  // from elsewhere goes back to the start.
  if (!sellsDigitalServices(Platform.OS)) return <Redirect href="/" />;
  return <Plans />;
}

function Plans() {
  // Room for Android's navigation bar at the end of the page.
  const insets = useSafeAreaInsets();
  const keys = useRef(new ActionKeys());
  const [plans, setPlans] = useState<ProPlan[] | null>(null);
  const [wallet, setWallet] = useState<WalletView | null>(null);
  const [months, setMonths] = useState<ProMonths>(1);
  // LEGAL-01: a plan starts at once, so the buyer asks for that by ticking a box.
  const [startNow, setStartNow] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    getProPlans()
      .then((d) => setPlans(Array.isArray(d) ? d : []))
      .catch(() => setFailed(true));
    getWallet()
      .then(setWallet)
      .catch(() => setWallet(null));
  }, []);
  useEffect(load, [load]);

  async function buy(p: ProPlan) {
    if (!startNow) {
      setMsg({ ok: false, text: t(START_NOW_REQUIRED) });
      return;
    }
    setBusy(p.code);
    setMsg(null);
    try {
      const w = await subscribePro(
        keys.current.keyFor(`pro:${p.code}:${months}`),
        p.code,
        months,
        true,
      );
      keys.current.done();
      setWallet(w);
      setMsg({ ok: true, text: t('{name} activo.', { name: p.name }) });
    } catch (e) {
      setMsg({
        ok: false,
        text: e instanceof Error ? e.message : t('Não foi possível activar o plano.'),
      });
    } finally {
      setBusy(null);
    }
  }

  if (failed) {
    return (
      <View style={styles.center}>
        <Text style={styles.lead}>{t('Não foi possível carregar os planos.')}</Text>
        <Pressable style={styles.buy} onPress={load} accessibilityRole="button">
          <Text style={styles.buyText}>{t('Tentar outra vez')}</Text>
        </Pressable>
      </View>
    );
  }
  if (!plans) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={brand.primary} />
      </View>
    );
  }

  const balance = wallet?.balanceCents ?? 0;
  const until = wallet?.proUntil
    ? new Date(wallet.proUntil).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })
    : null;

  return (
    <ScrollView contentContainerStyle={[styles.page, { paddingBottom: space.xl + insets.bottom }]}>
      <Text style={styles.lead}>
        {t('Mais anúncios, mais fotos e destaques incluídos. Paga com o saldo da carteira.')}
      </Text>

      <View style={styles.status}>
        <Text style={styles.statusLine}>
          {t('Saldo:')} {formatMZN(balance)}
        </Text>
        {wallet?.isPro && until ? (
          <Text style={styles.statusPro}>
            {t('Plano activo até')} {until}
          </Text>
        ) : (
          <Text style={styles.statusMuted}>
            {t('Conta gratuita: 10 anúncios, 8 fotos por anúncio')}
          </Text>
        )}
      </View>

      <View style={styles.periods} accessibilityRole="radiogroup">
        {PERIODS().map((p) => (
          <Pressable
            key={p.months}
            onPress={() => setMonths(p.months)}
            style={[styles.period, months === p.months && styles.periodOn]}
            accessibilityRole="radio"
            accessibilityState={{ selected: months === p.months }}
          >
            <Text style={[styles.periodText, months === p.months && styles.periodTextOn]}>
              {p.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {msg ? (
        <Text style={[styles.msg, msg.ok ? styles.msgOk : styles.msgBad]} accessibilityRole="alert">
          {msg.text}
        </Text>
      ) : null}

      <ConsentCheck checked={startNow} onChange={setStartNow} label={t(START_NOW)} />
      {plans.map((p) => {
        const price = priceFor(p, months);
        const current = wallet?.isPro === true && wallet.proPlan === p.code;
        const short = !wallet?.hasShop || balance < price;
        return (
          <View key={p.code} style={[styles.card, current && styles.cardOn]}>
            <View style={styles.cardHead}>
              <Text style={styles.name}>{p.name}</Text>
              {current ? <Text style={styles.tag}>{t('O seu plano')}</Text> : null}
            </View>
            <Text style={styles.price}>{formatMZN(price)}</Text>
            <Text style={styles.per}>
              {months === 1 ? t('por 30 dias') : t('por {n} meses', { n: months })}
            </Text>
            {benefits(p).map((b) => (
              <Text key={b} style={styles.benefit}>
                {b}
              </Text>
            ))}
            <Pressable
              style={({ pressed }) => [
                styles.buy,
                (short || busy !== null) && styles.buyOff,
                pressed && styles.pressed,
              ]}
              onPress={() => void buy(p)}
              disabled={short || busy !== null}
              accessibilityRole="button"
              accessibilityState={{ disabled: short || busy !== null }}
            >
              {busy === p.code ? (
                <ActivityIndicator color={brand.white} />
              ) : (
                <Text style={styles.buyText}>
                  {current ? t('Renovar') : t('Activar {name}', { name: p.name })}
                </Text>
              )}
            </Pressable>
            {short ? (
              <Text style={styles.hint}>
                {wallet?.hasShop
                  ? t('Faltam {amount} na carteira. Carregue em Conta.', {
                      amount: formatMZN(price - balance),
                    })
                  : t('Entre na conta e publique um anúncio para ter carteira.')}
              </Text>
            ) : null}
          </View>
        );
      })}

      <Text style={styles.foot}>
        {t('O plano não renova sozinho. Avisamos três dias antes de terminar.')}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.md, backgroundColor: brand.bg },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    padding: space.xl,
  },
  lead: { fontSize: 15, lineHeight: 22, color: brand.text },
  status: {
    backgroundColor: brand.surface,
    borderRadius: radius.md,
    padding: space.md,
    gap: 2,
  },
  statusLine: { fontSize: 15, fontWeight: '700', color: brand.text },
  statusPro: { fontSize: 13, fontWeight: '600', color: brand.primaryDeep },
  statusMuted: { fontSize: 13, color: brand.muted },
  periods: {
    flexDirection: 'row',
    backgroundColor: brand.surfaceSunken,
    borderRadius: radius.pill,
    padding: 4,
  },
  period: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
  },
  periodOn: { backgroundColor: brand.surface },
  periodText: { fontSize: 14, fontWeight: '600', color: brand.muted },
  periodTextOn: { color: brand.text },
  msg: { fontSize: 14, fontWeight: '600', padding: space.md, borderRadius: radius.sm },
  msgOk: { backgroundColor: '#e6f4ea', color: '#17602c' },
  msgBad: { backgroundColor: '#fdecea', color: brand.danger },
  card: {
    backgroundColor: brand.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    borderWidth: 1,
    borderColor: brand.border,
    gap: 4,
  },
  cardOn: { borderColor: brand.primary, borderWidth: 2 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { fontSize: 18, fontWeight: '800', color: brand.text },
  tag: {
    fontSize: 12,
    fontWeight: '700',
    color: brand.primaryDeep,
    backgroundColor: brand.primaryTint,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  price: { fontSize: 26, fontWeight: '800', color: brand.text, letterSpacing: -0.5, marginTop: 4 },
  per: { fontSize: 13, color: brand.muted, marginBottom: space.sm },
  benefit: { fontSize: 14, lineHeight: 22, color: brand.text },
  buy: {
    marginTop: space.md,
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  buyOff: { backgroundColor: '#b9b9b9' },
  buyText: { color: brand.white, fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.85 },
  hint: { fontSize: 13, color: brand.muted, marginTop: 6 },
  foot: { fontSize: 13, color: brand.muted, textAlign: 'center', marginVertical: space.md },
});
