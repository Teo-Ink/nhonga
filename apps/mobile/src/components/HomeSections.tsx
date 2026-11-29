import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { brand, radius, space } from '@/lib/theme';

type IconName = keyof typeof Ionicons.glyphMap;

// Home sections around the listings grid (UX-13, same layout as the site):
// centred headings with one line of context, tall category cards with the name
// on a panel, a buyers/sellers block and the frequent questions.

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

const POPULAR: { slug: string; label: string; icon: IconName }[] = [
  { slug: 'viaturas', label: 'Viaturas', icon: 'car-sport-outline' },
  { slug: 'imoveis', label: 'Imóveis', icon: 'home-outline' },
  { slug: 'empregos', label: 'Empregos', icon: 'briefcase-outline' },
  { slug: 'servicos', label: 'Serviços', icon: 'construct-outline' },
  { slug: 'eventos', label: 'Eventos', icon: 'ticket-outline' },
  { slug: 'telemoveis', label: 'Telemóveis', icon: 'phone-portrait-outline' },
  { slug: 'moda', label: 'Moda', icon: 'shirt-outline' },
];

export function HomeIntro({ onCategory }: { onCategory: (slug: string) => void }) {
  return (
    <View style={styles.block}>
      <SectionHead title="Categorias populares" subtitle="Veja onde há mais procura no Nhonga." />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.cats}
      >
        {POPULAR.map((c) => (
          <Pressable
            key={c.slug}
            style={({ pressed }) => [styles.cat, pressed && { opacity: 0.85 }]}
            onPress={() => onCategory(c.slug)}
            accessibilityRole="button"
            accessibilityLabel={c.label}
          >
            <View style={styles.catArt}>
              <Ionicons name={c.icon} size={52} color={brand.green} />
            </View>
            <View style={styles.catPanel}>
              <Text style={styles.catLabel} numberOfLines={1}>
                {c.label}
              </Text>
            </View>
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.rule} />
      <SectionHead
        title="Anúncios recentes"
        subtitle="Os anúncios mais novos, de vendedores de todo o país."
      />
    </View>
  );
}

const FAQ: [string, string][] = [
  [
    'Como começo a vender?',
    'Entre com o seu número de telemóvel, confirme o código e publique o seu anúncio com fotos.',
  ],
  [
    'Como comprar em segurança?',
    'O Nhonga liga compradores e vendedores, mas não processa pagamentos nem retém valores. Combine um local público, verifique o produto e pague só depois de confirmar. Nunca envie dinheiro adiantado.',
  ],
  [
    'Como é feita a entrega?',
    'A entrega é combinada com o vendedor. Indique sempre um ponto de referência para facilitar.',
  ],
  [
    'E se tiver um problema com um anúncio ou vendedor?',
    'Combine bem as condições antes de pagar. Pode denunciar um anúncio suspeito na página do anúncio.',
  ],
];

export function HomeOutro({ onBrowse, onSell }: { onBrowse: () => void; onSell: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const cols = [
    {
      tag: 'Para comprar',
      title: 'Encontre perto de si',
      items: [
        'Pesquise por categoria e por preço.',
        'Fale com o vendedor por WhatsApp, telefone ou mensagem.',
        'Guarde favoritos para voltar mais tarde.',
      ],
      cta: 'Ver anúncios',
      onPress: onBrowse,
      sell: false,
    },
    {
      tag: 'Para vender',
      title: 'Venda o que já não usa',
      items: [
        'Publique um anúncio com fotos em poucos minutos.',
        'Tenha a sua página de loja com todos os seus anúncios.',
        'Dê mais visibilidade a um anúncio quando quiser.',
      ],
      cta: 'Começar a vender',
      onPress: onSell,
      sell: true,
    },
  ];
  return (
    <View style={styles.block}>
      <View style={styles.rule} />
      <SectionHead
        title="O que o Nhonga faz por si"
        subtitle="Para quem compra e para quem vende."
      />
      {cols.map((c) => (
        <View key={c.tag} style={[styles.col, c.sell && styles.colSell]}>
          <Text style={styles.colTag}>{c.tag}</Text>
          <Text style={styles.colTitle}>{c.title}</Text>
          {c.items.map((it) => (
            <View key={it} style={styles.colItem}>
              <Ionicons name="checkmark" size={18} color={brand.green} />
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
      <SectionHead title="Perguntas frequentes" />
      {FAQ.map(([q, a], i) => {
        const on = open === i;
        return (
          <View key={q} style={styles.faq}>
            <Pressable
              style={styles.faqQ}
              onPress={() => setOpen(on ? null : i)}
              accessibilityRole="button"
              accessibilityState={{ expanded: on }}
            >
              <Text style={[styles.faqQText, on && { color: brand.green }]}>{q}</Text>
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
    backgroundColor: '#d2f4e7',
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
    backgroundColor: brand.green,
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
  colSell: { backgroundColor: '#e8fbf3', borderColor: '#d2f4e7' },
  colTag: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: brand.green,
  },
  colTitle: { fontSize: 19, fontWeight: '800', color: brand.text },
  colItem: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  colText: { flex: 1, fontSize: 15, color: brand.text, lineHeight: 21 },
  colBtn: {
    marginTop: space.sm,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colBtnSell: { backgroundColor: brand.yellow, borderColor: brand.yellow },
  colBtnText: { color: brand.green, fontWeight: '800', fontSize: 15 },
  colBtnTextSell: { color: brand.ink },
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
