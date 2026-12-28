import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { brand, radius, space } from '@/lib/theme';
import { protectionOn } from '@/lib/api';
import { t } from '@/lib/i18n';

// Home sections below the listings feed (UX-13/UX-15, same layout as the
// site): centred headings with one line of context, a buyers/sellers block and
// the frequent questions. The feed itself comes first, on the home screen.

export function SectionHead({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={styles.head}>
      <Text style={styles.headTitle} accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? <Text style={styles.headSub}>{subtitle}</Text> : null}
    </View>
  );
}

// `paid`: paying through Nhonga (Compra Protegida) is on, so it may be promised.
const FAQ = (paid: boolean): [string, string][] => [
  [
    t('Como começo a vender?'),
    t('Entre com o seu número de telemóvel, confirme o código e publique o seu anúncio com fotos.'),
  ],
  [
    t('Como comprar em segurança?'),
    paid
      ? t(
          'Tem duas formas. Combine um local público, verifique o produto e pague só depois de confirmar. Ou, nos anúncios com «Comprar com proteção», pague pelo Nhonga: o dinheiro fica guardado até receber o produto. Nunca envie dinheiro adiantado directamente ao vendedor.',
        )
      : t(
          'O Nhonga liga compradores e vendedores, mas não processa pagamentos nem retém valores. Combine um local público, verifique o produto e pague só depois de confirmar. Nunca envie dinheiro adiantado.',
        ),
  ],
  [
    t('Como é feita a entrega?'),
    t(
      'A entrega é combinada com o vendedor. Indique sempre um ponto de referência para facilitar.',
    ),
  ],
  [
    t('E se tiver um problema com um anúncio ou vendedor?'),
    paid
      ? t(
          'Se pagou com a Compra Protegida, abra uma disputa na compra antes de o prazo acabar: a nossa equipa vê as provas e, se o problema se confirmar, devolvemos-lhe o dinheiro. Se pagou directamente ao vendedor, o Nhonga não pode devolver o dinheiro.',
        )
      : t(
          'Combine bem as condições antes de pagar. Pode denunciar um anúncio suspeito na página do anúncio.',
        ),
  ],
];

export function HomeOutro({ onBrowse, onSell }: { onBrowse: () => void; onSell: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [paid, setPaid] = useState(false);
  useEffect(() => {
    protectionOn()
      .then(setPaid)
      .catch(() => undefined); // no answer: no promise
  }, []);
  const cols = [
    {
      tag: t('Para comprar'),
      title: t('Encontre perto de si'),
      items: [
        t('Pesquise por categoria e por preço.'),
        t('Fale com o vendedor por WhatsApp, telefone ou mensagem.'),
        t('Guarde favoritos para voltar mais tarde.'),
      ],
      cta: t('Ver anúncios'),
      onPress: onBrowse,
      sell: false,
    },
    {
      tag: t('Para vender'),
      title: t('Venda o que já não usa'),
      items: [
        t('Publique um anúncio com fotos em poucos minutos.'),
        t('Tenha a sua página de loja com todos os seus anúncios.'),
        t('Dê mais visibilidade a um anúncio quando quiser.'),
      ],
      cta: t('Começar a vender'),
      onPress: onSell,
      sell: true,
    },
  ];
  return (
    <View style={styles.block}>
      <View style={styles.rule} />
      <SectionHead
        title={t('O que o Nhonga faz por si')}
        subtitle={t('Para quem compra e para quem vende.')}
      />
      {cols.map((c) => (
        <View key={c.tag} style={[styles.col, c.sell && styles.colSell]}>
          <Text style={styles.colTag}>{c.tag}</Text>
          <Text style={styles.colTitle}>{c.title}</Text>
          {c.items.map((it) => (
            <View key={it} style={styles.colItem}>
              <Ionicons name="checkmark" size={18} color={brand.primary} />
              <Text style={styles.colText}>{it}</Text>
            </View>
          ))}
          <Pressable
            style={[styles.colBtn, c.sell && styles.colBtnSell]}
            onPress={c.onPress}
            accessibilityRole="button"
          >
            <Text style={[styles.colBtnText, c.sell && styles.colBtnTextSell]}>{c.cta}</Text>
          </Pressable>
        </View>
      ))}

      <View style={styles.rule} />
      <SectionHead title={t('Perguntas frequentes')} />
      {FAQ(paid).map(([q, a], i) => {
        const on = open === i;
        return (
          <View key={q} style={styles.faq}>
            <Pressable
              style={styles.faqQ}
              onPress={() => setOpen(on ? null : i)}
              accessibilityRole="button"
              accessibilityState={{ expanded: on }}
            >
              <Text style={[styles.faqQText, on && { color: brand.primary }]}>{q}</Text>
              <Ionicons name={on ? 'chevron-up' : 'chevron-down'} size={20} color={brand.muted} />
            </Pressable>
            {on ? <Text style={styles.faqA}>{a}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.md, paddingBottom: space.md },
  head: { alignItems: 'center', gap: 6, paddingTop: space.lg, paddingHorizontal: space.md },
  headTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: brand.text,
    textAlign: 'center',
  },
  headSub: { fontSize: 15, color: brand.muted, textAlign: 'center' },
  rule: { height: 1, backgroundColor: brand.border, marginTop: space.lg },
  cats: { gap: space.md, paddingVertical: space.xs },
  cat: {
    width: 150,
    height: 184,
    borderRadius: radius.md,
    backgroundColor: brand.primaryTintStrong,
    overflow: 'hidden',
  },
  catArt: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 44 },
  catPanel: {
    position: 'absolute',
    left: space.sm,
    right: space.sm,
    bottom: space.sm,
    paddingVertical: 10,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: brand.primary,
  },
  catLabel: { color: '#fff', fontSize: 16, fontWeight: '800' },
  col: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: brand.border,
    backgroundColor: brand.surface,
  },
  colSell: { backgroundColor: brand.primaryTint, borderColor: brand.primaryTintStrong },
  colTag: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: brand.primary,
  },
  colTitle: { fontSize: 19, fontWeight: '800', color: brand.text },
  colItem: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  colText: { flex: 1, fontSize: 15, color: brand.text, lineHeight: 21 },
  colBtn: {
    marginTop: space.sm,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colBtnSell: { backgroundColor: brand.primary, borderColor: brand.primary },
  colBtnText: { color: brand.primary, fontWeight: '800', fontSize: 15 },
  colBtnTextSell: { color: brand.white },
  faq: {
    borderWidth: 1,
    borderColor: brand.border,
    borderRadius: radius.md,
    backgroundColor: brand.surface,
  },
  faqQ: {
    minHeight: 52,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  faqQText: { flex: 1, fontSize: 15, fontWeight: '700', color: brand.text },
  faqA: {
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    fontSize: 15,
    lineHeight: 21,
    color: brand.muted,
  },
});
