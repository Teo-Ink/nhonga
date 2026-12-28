import { useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SignInInline } from '@/components/SignInInline';
import {
  createPurchase,
  getPurchaseOffer,
  getToken,
  listProvinces,
  switchPurchase,
  type Province,
} from '@/lib/api';
import { feeCents, shippingTo, type ListingOffer } from '@/lib/purchases';
import { phoneDigits } from '@/lib/phone-input';
import { brand } from '@/lib/theme';
import { t } from '@/lib/i18n';
import { Button, Choices, Field, Problem, styles, Sum, TestNote } from './parts';

/**
 * "Comprar com proteção" on a listing (BUY-01). A choice: the contact buttons
 * stay. Shows nothing while it is off or the seller does not use it; the owner
 * of the listing sees the switch instead.
 */
export function ProtectedBuy({ slug }: { slug: string }) {
  const [offer, setOffer] = useState<ListingOffer | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    getPurchaseOffer(slug)
      .then((o) => live && setOffer(o))
      .catch(() => live && setOffer(null));
    return () => {
      live = false;
    };
  }, [slug, round]);

  if (!offer || (!offer.available && !offer.owner)) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">
        {t('Compra Protegida')}
      </Text>
      {offer.simulated ? <TestNote /> : null}
      {offer.owner ? (
        <Owner slug={slug} offer={offer} owner={offer.owner} />
      ) : (
        <Buy slug={slug} offer={offer} reload={() => setRound((n) => n + 1)} />
      )}
    </View>
  );
}

function Buy({ slug, offer, reload }: { slug: string; offer: ListingOffer; reload: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState<'closed' | 'signin' | 'form'>('closed');
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [province, setProvince] = useState('');
  const [place, setPlace] = useState('');
  const [other, setOther] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shipping = province ? shippingTo(offer, province) : null;

  async function open() {
    setError('');
    if (!(await getToken())) return setStep('signin');
    setStep('form');
    try {
      setProvinces(await listProvinces());
    } catch {
      setError(t('Não foi possível concluir. Tente de novo.'));
    }
  }

  async function buy() {
    if (shipping === null) return;
    if (place.trim().length < 5) return setError(t('Diga onde quer receber.'));
    if (other && (name.trim().length < 2 || phoneDigits(phone).length < 9)) {
      return setError(t('Indique o nome e o número de quem vai receber.'));
    }
    setBusy(true);
    setError('');
    try {
      const p = await createPurchase({
        product: slug,
        province,
        deliverTo: place.trim(),
        totalCents: offer.priceCents + shipping,
        ...(other ? { receiver: { name: name.trim(), phone: phoneDigits(phone) } } : {}),
      });
      setStep('closed');
      router.push({ pathname: '/compras/[id]', params: { id: p.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Não foi possível concluir. Tente de novo.'));
      // The price may have changed: show the one the server has now.
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Text style={styles.text}>
        {t(
          'Pode sempre combinar directamente com o vendedor. Pagar pelo Nhonga não é obrigatório, mas é mais seguro.',
        )}
      </Text>
      <Text style={styles.muted}>
        {'• '}
        {t('O dinheiro fica guardado até receber o produto.')}
        {'\n• '}
        {t(
          'Tem {days} dias para verificar antes de o vendedor receber, ou {far} dias se vier de outra província. Se confirmar antes que está tudo bem, ele recebe logo.',
          {
            days: offer.checkDays,
            far: offer.checkDaysOther,
          },
        )}
        {'\n• '}
        {t('Se houver problema, a nossa equipa vê as provas e decide.')}
      </Text>
      {step === 'closed' ? (
        <Button label={t('Comprar com proteção')} onPress={() => void open()} />
      ) : null}
      {step === 'signin' ? (
        <SignInInline
          onSignedIn={() => {
            reload(); // a price agreed with this buyer may apply now
            void open();
          }}
        />
      ) : null}
      {step === 'form' ? (
        <>
          <Choices
            label={t('Província onde recebe')}
            options={provinces.map((p) => ({ value: p.code, label: p.name }))}
            value={province}
            onChange={setProvince}
          />
          <Field
            label={t('Bairro, rua ou ponto de recolha')}
            value={place}
            onChangeText={setPlace}
            maxLength={300}
          />
          <View style={[styles.row, { alignItems: 'center' }]}>
            <Switch
              value={other}
              onValueChange={setOther}
              trackColor={{ true: brand.primary, false: brand.border }}
              accessibilityLabel={t('Outra pessoa vai receber por mim')}
            />
            <Text style={[styles.text, { flex: 1 }]}>{t('Outra pessoa vai receber por mim')}</Text>
          </View>
          {other ? (
            <>
              <Field
                label={t('Nome de quem recebe')}
                value={name}
                onChangeText={setName}
                maxLength={80}
              />
              <Field
                label={t('Telemóvel de quem recebe')}
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                maxLength={20}
              />
              <Text style={styles.muted}>
                {t('Avise essa pessoa de que o vendedor vai ter o nome e o número dela.')}
              </Text>
            </>
          ) : null}
          {province && shipping === null ? (
            <Problem text={t('Este vendedor não envia para essa província.')} />
          ) : null}
          {shipping !== null ? <Sum price={offer.priceCents} shipping={shipping} /> : null}
          <Text style={styles.muted}>
            {t('O vendedor vê o local de entrega e o número de quem recebe.')}
          </Text>
          <Problem text={error} />
          <Button
            label={busy ? t('A enviar…') : t('Continuar')}
            disabled={busy || shipping === null}
            onPress={() => void buy()}
          />
          <Button quiet label={t('Voltar')} onPress={() => setStep('closed')} />
        </>
      ) : null}
    </>
  );
}

const shown = (cents: number | null): string => (cents === null ? '' : String(cents / 100));

function Owner({
  slug,
  offer,
  owner,
}: {
  slug: string;
  offer: ListingOffer;
  owner: { enabled: boolean; blocked: string | null };
}) {
  const [on, setOn] = useState(owner.enabled);
  const [same, setSame] = useState(shown(offer.shipSameCents));
  const [other, setOther] = useState(shown(offer.shipOtherCents));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  async function save(enabled: boolean) {
    setError('');
    setDone('');
    const shipSameCents = feeCents(same);
    const shipOtherCents = feeCents(other);
    if (enabled && (shipSameCents === undefined || shipOtherCents === undefined)) {
      return setError(t('Escreva o envio em meticais, por exemplo 300.'));
    }
    setBusy(true);
    try {
      const r = await switchPurchase(
        enabled
          ? { product: slug, enabled, shipSameCents, shipOtherCents }
          : { product: slug, enabled },
      );
      setOn(r.enabled);
      setDone(
        r.enabled
          ? t('Guardado. Quem vê o anúncio já pode comprar com proteção.')
          : t('Desactivado neste anúncio.'),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Não foi possível concluir. Tente de novo.'));
    } finally {
      setBusy(false);
    }
  }

  if (owner.blocked && !on) return <Text style={styles.text}>{owner.blocked}</Text>;
  return (
    <>
      <Text style={styles.text}>
        {t(
          'Dê mais confiança a quem compra. Paga {percent}% só quando vende, só sobre o produto. Tem {days} dias para enviar, e recebe quando o comprador confirmar ou {check} dias depois da entrega ({far} entre províncias).',
          {
            percent: offer.commissionPercent,
            days: offer.shipDays,
            check: offer.checkDays,
            far: offer.checkDaysOther,
          },
        )}
      </Text>
      <Field
        label={t('Envio na sua província (MT)')}
        value={same}
        onChangeText={setSame}
        keyboardType="number-pad"
        maxLength={6}
      />
      <Field
        label={t('Envio para outra província (MT)')}
        value={other}
        onChangeText={setOther}
        keyboardType="number-pad"
        maxLength={6}
      />
      <Text style={styles.muted}>
        {t('Escreva 0 se estiver incluído no preço. Deixe vazio se não envia para lá.')}
      </Text>
      <Problem text={error} />
      {done ? (
        <Text style={styles.text} accessibilityLiveRegion="polite">
          {done}
        </Text>
      ) : null}
      <Button
        label={on ? t('Guardar') : t('Activar neste anúncio')}
        disabled={busy}
        onPress={() => void save(true)}
      />
      {on ? (
        <Button quiet label={t('Desactivar')} disabled={busy} onPress={() => void save(false)} />
      ) : null}
    </>
  );
}
