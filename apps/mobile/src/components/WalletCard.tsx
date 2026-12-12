import { useCallback, useEffect, useState, useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {
  formatMZN,
  getWallet,
  getWalletPackages,
  checkoutMethods,
  getCheckout,
  purchasePackage,
  startTopup,
  type WalletPackage,
  type WalletView,
} from '@/lib/api';
import { ActionKeys } from '@/lib/action-key';
import {
  METHOD_LABEL,
  checkoutMessage,
  chooseMethod,
  knownMethods,
  parseTopup,
  waitForCheckout,
  type PayMethod,
} from '@/lib/checkout';
import { brand, radius, shadow, space } from '@/lib/theme';
import { locale, t } from '@/lib/i18n';

// Seller wallet: balance (MZN) + loyalty points, with top-ups paid by M-Pesa or
// e-Mola on the payment provider's page (R1), and prepaid packages. Mirrors the web "Saldo em conta / Comprar pacote" strip. Shown only
// for sellers (the account screen gates on that).
export function WalletCard({ reloadSignal = 0 }: { reloadSignal?: number }) {
  const payKeys = useRef(new ActionKeys());
  const [w, setW] = useState<WalletView | null>(null);
  const [panel, setPanel] = useState<'none' | 'topup' | 'packages'>('none');
  const [amount, setAmount] = useState('');
  const [pkgs, setPkgs] = useState<WalletPackage[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [methods, setMethods] = useState<PayMethod[]>([]);
  const [method, setMethod] = useState<PayMethod | null>(null);
  // A payment the seller started and nobody has confirmed yet.
  const [waiting, setWaiting] = useState<string | null>(null);

  const load = useCallback(() => {
    getWallet()
      .then(setW)
      .catch(() =>
        setW({
          hasShop: false,
          shopName: null,
          balanceCents: 0,
          points: 0,
          isPro: false,
          proUntil: null,
          transactions: [],
        }),
      );
  }, []);

  useEffect(() => {
    load();
  }, [load, reloadSignal]);

  function openTopup() {
    setMsg(null);
    setPanel((p) => (p === 'topup' ? 'none' : 'topup'));
    if (methods.length === 0) {
      checkoutMethods()
        .then((d) => {
          const offered = knownMethods(d.methods);
          setMethods(offered);
          setMethod((cur) => chooseMethod(offered, cur));
        })
        .catch(() => setMsg(t('Não foi possível carregar as formas de pagamento. Tente de novo.')));
    }
  }
  function openPackages() {
    setMsg(null);
    setPanel((p) => (p === 'packages' ? 'none' : 'packages'));
    if (pkgs.length === 0) {
      getWalletPackages()
        .then((d) => setPkgs(Array.isArray(d) ? d : []))
        .catch(() => setPkgs([]));
    }
  }

  // Ask the API how the payment ended and show it; reload the balance when paid.
  async function settle(id: string) {
    const c = await waitForCheckout(() => getCheckout(id));
    if (!c) {
      setWaiting(id);
      setMsg(t('Sem ligação para confirmar o pagamento. Toque em "Verificar pagamento".'));
      return;
    }
    setMsg(checkoutMessage(c));
    if (c.status === 'pending') {
      setWaiting(id);
      return;
    }
    setWaiting(null);
    payKeys.current.done();
    if (c.status === 'paid') {
      setAmount('');
      setPanel('none');
      load();
    }
  }

  async function submitTopup() {
    const mt = parseTopup(amount);
    if (!mt) {
      setMsg(t('Indique um montante entre 10 MT e 100 000 MT.'));
      return;
    }
    if (!method) {
      setMsg(t('Escolha como quer pagar.'));
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const c = await startTopup(mt * 100, method, payKeys.current.keyFor(`topup:${mt}:${method}`));
      if (c.checkoutUrl && c.status === 'pending') {
        // The provider's page, in a browser tab over the app. The seller
        // approves there (the app never sees a PIN); the provider then sends
        // them to a page with "Voltar à aplicação", which opens
        // nhonga://pagamento/<id> and closes the tab. Closing the tab by hand
        // works too: either way the app then asks how the payment ended.
        await WebBrowser.openAuthSessionAsync(c.checkoutUrl, 'nhonga://pagamento');
      }
      await settle(c.id);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t('Não foi possível iniciar o pagamento.'));
    } finally {
      setBusy(false);
    }
  }

  async function checkAgain() {
    if (!waiting) return;
    setBusy(true);
    try {
      await settle(waiting);
    } finally {
      setBusy(false);
    }
  }

  async function buy(id: string) {
    setBusy(true);
    setMsg(null);
    try {
      const d = await purchasePackage(id, payKeys.current.keyFor(`package:${id}`));
      payKeys.current.done();
      setW(d);
      setPanel('none');
      setMsg(t('Pacote adicionado à sua conta.'));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t('Não foi possível comprar.'));
    } finally {
      setBusy(false);
    }
  }

  const proUntilLabel = w?.proUntil
    ? new Date(w.proUntil).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })
    : null;

  if (!w) {
    return (
      <View style={[styles.card, styles.center]}>
        <ActivityIndicator color={brand.primary} />
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.figures}>
          <Text style={styles.label}>{t('Saldo em conta')}</Text>
          <Text style={styles.balance}>{formatMZN(w.balanceCents)}</Text>
          <Text style={styles.points}>{t('{n} pontos', { n: w.points })}</Text>
        </View>
        <Ionicons name="wallet-outline" size={26} color={brand.primary} />
      </View>

      <View style={styles.actions}>
        <Pressable
          style={({ pressed }) => [styles.btn, styles.btnGhost, pressed && styles.pressed]}
          onPress={openTopup}
        >
          <Text style={styles.btnGhostText}>{t('Carregar')}</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.btn, styles.btnCta, pressed && styles.pressed]}
          onPress={openPackages}
        >
          <Text style={styles.btnCtaText}>{t('Comprar pacote')}</Text>
        </Pressable>
      </View>

      <View style={styles.proRow}>
        <Text style={[styles.proLabel, w.isPro && styles.proLabelOn]}>
          {w.isPro
            ? t('★ Nhonga Pro activo até {date}', { date: proUntilLabel ?? '' })
            : t('Nhonga Pro: mais anúncios e fotos')}
        </Text>
        <Pressable
          style={({ pressed }) => [styles.proBtn, pressed && styles.pressed]}
          onPress={() => router.push('/planos')}
          accessibilityRole="button"
        >
          <Text style={styles.proBtnText}>{w.isPro ? t('Renovar') : t('Ver planos')}</Text>
        </Pressable>
      </View>

      {msg ? <Text style={styles.msg}>{msg}</Text> : null}

      {panel === 'topup' ? (
        <View style={styles.panel}>
          <Text style={styles.panelLabel}>{t('Montante a carregar (MT)')}</Text>
          <TextInput
            style={styles.input}
            value={amount}
            onChangeText={setAmount}
            keyboardType="number-pad"
            placeholder={t('Ex.: 500')}
            placeholderTextColor={brand.muted}
          />
          <View style={styles.quick}>
            {[100, 500, 1000].map((v) => (
              <Pressable
                key={v}
                style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                onPress={() => setAmount(String(v))}
              >
                <Text style={styles.chipText}>{v} MT</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.panelLabel}>{t('Pagar com')}</Text>
          <View style={styles.quick} accessibilityRole="radiogroup">
            {methods.map((m) => (
              <Pressable
                key={m}
                style={({ pressed }) => [
                  styles.chip,
                  method === m && styles.chipOn,
                  pressed && styles.pressed,
                ]}
                onPress={() => setMethod(m)}
                accessibilityRole="radio"
                accessibilityState={{ checked: method === m }}
              >
                <Text style={[styles.chipText, method === m && styles.chipTextOn]}>
                  {METHOD_LABEL[m]}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable
            style={({ pressed }) => [styles.btn, styles.btnCta, pressed && styles.pressed]}
            onPress={() => void submitTopup()}
            disabled={busy}
          >
            <Text style={styles.btnCtaText}>
              {busy ? t('A aguardar o pagamento…') : t('Continuar para pagamento')}
            </Text>
          </Pressable>
          {waiting && !busy ? (
            <Pressable
              style={({ pressed }) => [styles.btn, styles.btnGhost, pressed && styles.pressed]}
              onPress={() => void checkAgain()}
            >
              <Text style={styles.btnGhostText}>{t('Verificar pagamento')}</Text>
            </Pressable>
          ) : null}
          <Text style={styles.muted}>
            {t('Confirma no seu telemóvel; o Nhonga nunca vê o seu PIN.')}
          </Text>
        </View>
      ) : null}

      {panel === 'packages' ? (
        <View style={styles.panel}>
          {pkgs.length === 0 ? (
            <Text style={styles.muted}>{t('A carregar pacotes…')}</Text>
          ) : (
            pkgs.map((p) => (
              <View style={styles.pkg} key={p.id}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pkgName}>{p.name}</Text>
                  <Text style={styles.pkgMeta}>
                    {t('{balance} de saldo · {points} pts', {
                      balance: formatMZN(p.balanceCents),
                      points: p.points,
                    })}
                  </Text>
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.btn,
                    styles.btnCta,
                    styles.btnCompact,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => void buy(p.id)}
                  disabled={busy}
                >
                  <Text style={styles.btnCtaText}>{formatMZN(p.priceCents)}</Text>
                </Pressable>
              </View>
            ))
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: brand.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: brand.border,
    padding: space.md,
    gap: space.sm,
    ...shadow.sm,
  },
  center: { alignItems: 'center', justifyContent: 'center', minHeight: 90 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  figures: { gap: 2 },
  label: { fontSize: 12, color: brand.muted },
  balance: { fontSize: 24, fontWeight: '800', color: brand.text, letterSpacing: -0.4 },
  points: { fontSize: 13, color: brand.primary, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: space.sm },
  btn: {
    flex: 1,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnGhost: { borderWidth: 1, borderColor: brand.border, backgroundColor: brand.bg },
  btnGhostText: { color: brand.text, fontWeight: '700' },
  btnCta: { backgroundColor: brand.primary },
  btnCompact: { flex: 0, paddingHorizontal: space.lg, minWidth: 96 },
  btnCtaText: { color: '#fff', fontWeight: '700' },
  pressed: { opacity: 0.9, transform: [{ scale: 0.99 }] },
  msg: { fontSize: 13, color: brand.primary },
  proRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingTop: space.sm,
    borderTopWidth: 1,
    borderTopColor: brand.border,
  },
  proLabel: { flex: 1, fontSize: 12, color: brand.muted },
  proLabelOn: { color: brand.primary, fontWeight: '700' },
  proBtn: {
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.primary,
  },
  proBtnText: { color: brand.primary, fontWeight: '700', fontSize: 13 },
  panel: { gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: brand.border },
  panelLabel: { fontSize: 13, color: brand.muted },
  input: {
    height: 46,
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    color: brand.text,
    backgroundColor: brand.bg,
  },
  quick: { flexDirection: 'row', gap: space.sm },
  chip: {
    paddingHorizontal: space.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.bg,
  },
  chipOn: { borderColor: brand.primary, borderWidth: 2, backgroundColor: brand.surface },
  chipText: { color: brand.text, fontWeight: '600', fontSize: 13 },
  chipTextOn: { color: brand.primary },
  muted: { color: brand.muted },
  pkg: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pkgName: { fontSize: 14, fontWeight: '700', color: brand.text },
  pkgMeta: { fontSize: 12, color: brand.muted, marginTop: 2 },
});
