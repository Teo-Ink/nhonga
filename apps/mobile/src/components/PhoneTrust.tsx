import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatMZN, priceCheck, type PriceCheck, type ProductDetail } from '@/lib/api';
import { t } from '@/lib/i18n';
import { brand, radius, space } from '@/lib/theme';

// What helps a buyer trust a phone's listing: its price beside the same phone
// elsewhere (TRUST-02), and that Nhonga has its IMEI (TRUST-01).
export function PhoneTrust({ product }: { product: ProductDetail }) {
  const [check, setCheck] = useState<PriceCheck | null>(null);
  const isPhone = product.category.slug === 'telemoveis';
  useEffect(() => {
    if (!isPhone) return;
    let live = true;
    priceCheck(product.slug)
      .then((c) => live && setCheck(c))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [isPhone, product.slug]);

  if (!isPhone || (!check && !product.imeiOnFile)) return null;
  const words = {
    very_low: t('Muito abaixo do normal'),
    good: t('Bom preço'),
    normal: t('Preço normal'),
    high: t('Acima do normal'),
  };
  return (
    <View style={styles.wrap}>
      {check ? (
        <View style={[styles.box, check.verdict === 'very_low' && styles.warn]}>
          <Text style={styles.head}>{words[check.verdict]}</Text>
          {check.verdict === 'very_low' ? (
            <Text style={styles.text}>{t('Desconfie e confirme o telemóvel antes de pagar.')}</Text>
          ) : null}
          <Text style={styles.text}>
            {t('Telemóveis iguais pedem entre {low} e {high}.', {
              low: formatMZN(check.lowCents),
              high: formatMZN(check.highCents),
            })}
          </Text>
        </View>
      ) : null}
      {product.imeiOnFile ? (
        <View style={styles.box}>
          <Text style={styles.head}>{t('IMEI guardado pelo Nhonga')}</Text>
          <Text style={styles.text}>
            {t('Ao receber, marque *#06# no telemóvel. Se algo não bater certo, fale connosco.')}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm, marginTop: space.sm },
  box: {
    padding: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: brand.border,
  },
  warn: { borderColor: brand.danger },
  head: { color: brand.text, fontSize: 14, fontWeight: '800' },
  text: { marginTop: 2, color: brand.text, fontSize: 13, lineHeight: 18 },
});
