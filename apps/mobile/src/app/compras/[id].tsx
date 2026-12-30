import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Button,
  Choices,
  Field,
  PhotoStrip,
  Problem,
  ProofPhotos,
  styles,
  Sum,
  TestNote,
} from '@/components/purchases/parts';
import { SignInInline } from '@/components/SignInInline';
import { API_URL, formatMZN, getPurchase, getToken, purchaseStep } from '@/lib/api';
import { nextText, receiveLink, statusText, type Purchase } from '@/lib/purchases';
import { webUrlFor } from '@/lib/share';
import { brand, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

const WEB_URL = webUrlFor(API_URL, process.env.EXPO_PUBLIC_WEB_URL);
type Act = (step: string, body?: object) => Promise<void>;

/** One purchase: where it stands, and what this side does next (BUY-01). */
export default function PurchaseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [p, setP] = useState<Purchase | null>(null);
  const [state, setState] = useState<'loading' | 'signin' | 'failed' | 'done'>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!(await getToken())) return setState('signin');
    try {
      setP(await getPurchase(String(id)));
      setState('done');
    } catch {
      setState('failed');
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const act: Act = async (step, body = {}) => {
    setBusy(true);
    setError('');
    try {
      setP(await purchaseStep(String(id), step, body));
    } catch (e) {
      const why = e instanceof Error ? e.message : t('Não foi possível concluir. Tente de novo.');
      await load(); // the other side may have moved it meanwhile
      setError(why);
    } finally {
      setBusy(false);
    }
  };

  if (state === 'signin') {
    return (
      <View style={{ padding: space.lg }}>
        <SignInInline onSignedIn={() => void load()} />
      </View>
    );
  }
  if (state === 'loading') {
    return <ActivityIndicator style={{ marginTop: space.xl }} color={brand.primary} />;
  }
  if (!p) {
    return (
      <View style={{ padding: space.lg, gap: space.md }}>
        <Text style={styles.text}>{t('Não encontrámos esta compra na sua conta.')}</Text>
        <Button quiet label={t('Tentar de novo')} onPress={() => void load()} />
      </View>
    );
  }

  const buyer = p.side === 'buyer';
  const line = (label: string, value: string | null) =>
    value ? (
      <Text style={styles.text}>
        <Text style={styles.strong}>{label}</Text> {value}
      </Text>
    ) : null;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={insets.top + 44}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: space.md,
          gap: space.md,
          paddingBottom: space.xl + insets.bottom,
        }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void load()} />}
      >
        <TestNote />
        <View style={styles.card} accessibilityLiveRegion="polite">
          <Text style={styles.title} accessibilityRole="header">
            {p.product.title}
          </Text>
          <Text style={styles.muted}>
            {p.reference}
            {', '}
            {buyer
              ? t('Comprado a {name}', { name: p.otherName })
              : t('Vendido a {name}', { name: p.otherName })}
          </Text>
          <Text style={styles.text}>
            <Text style={styles.strong}>{statusText(p.status)}.</Text> {nextText(p)}
          </Text>
          <Problem text={error} />
        </View>

        {/* The status is the key, so each step starts with an empty form. */}
        {buyer ? (
          <BuyerSteps key={p.status} p={p} busy={busy} act={act} />
        ) : (
          <SellerSteps key={p.status} p={p} busy={busy} act={act} />
        )}

        <View style={styles.card}>
          <Text style={styles.title}>{t('Detalhes')}</Text>
          <Sum price={p.priceCents} shipping={p.shippingCents} />
          {!buyer && p.commissionCents !== null ? (
            <Text style={styles.text}>
              {t('Comissão do Nhonga: {commission}, só sobre o produto. Recebe {net}.', {
                commission: formatMZN(
                  p.payoutCents === null
                    ? p.commissionCents
                    : p.totalCents - p.payoutCents - (p.refundCents ?? 0),
                ),
                net: formatMZN(p.payoutCents ?? p.totalCents - p.commissionCents),
              })}
            </Text>
          ) : null}
          {p.refundCents ? (
            <Text style={styles.text}>
              {t('Devolvido ao comprador: {amount}.', { amount: formatMZN(p.refundCents) })}
            </Text>
          ) : null}
          {line(t('Entregar em:'), p.deliverTo)}
          {line(t('Quem recebe:'), [p.receiverName, p.receiverPhone].filter(Boolean).join(', '))}
          {line(t('Portador:'), p.shipNote)}
          {p.receivedBy ? (
            <Text style={styles.text}>{t('Recebido por {name}.', { name: p.receivedBy })}</Text>
          ) : null}
          <PhotoStrip purchase={p} />
          {line(t('O comprador disse:'), p.disputeText)}
          {line(t('O vendedor respondeu:'), p.sellerAnswer)}
          {line(t('Motivo:'), p.decisionNote)}
          <Button
            quiet
            label={t('Ver o anúncio')}
            onPress={() =>
              router.push({ pathname: '/produto/[slug]', params: { slug: p.product.slug } })
            }
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type Steps = { p: Purchase; busy: boolean; act: Act };
type Reason = 'not_received' | 'different' | 'broken' | 'fake' | 'missing' | 'size';

function BuyerSteps({ p, busy, act }: Steps) {
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState<Reason>('different');
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [backNote, setBackNote] = useState('');
  const [backPhotos, setBackPhotos] = useState<string[]>([]);
  const checking = p.status === 'shipped' || p.status === 'delivered';

  function confirm() {
    Alert.alert(
      t('Está tudo bem'),
      t('Já tem o produto e está igual ao anúncio? O vendedor recebe já e não pode voltar atrás.'),
      [
        { text: t('Voltar'), style: 'cancel' },
        { text: t('Sim, libertar o dinheiro'), onPress: () => void act('confirm') },
      ],
    );
  }

  if (p.status === 'awaiting_payment') {
    return (
      <View style={styles.card}>
        <Button
          label={t('Pagar {total} (a fingir)', { total: formatMZN(p.totalCents) })}
          disabled={busy}
          onPress={() => void act('pay-simulated')}
        />
        <Button quiet label={t('Cancelar')} disabled={busy} onPress={() => void act('cancel')} />
      </View>
    );
  }
  // AUD-78: the buyer shows the product was handed to the carrier.
  if (p.status === 'disputed' && p.returnRequestedAt && !p.returnedAt) {
    if (p.returnSentAt) {
      return (
        <View style={styles.card}>
          <Text style={styles.text}>
            {t(
              'Registou o envio. O vendedor confirma quando tiver o produto e a equipa fecha a disputa.',
            )}
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.card}>
        <Text style={styles.text}>
          {t(
            'Enviou o produto de volta? Junte uma fotografia da entrega ao portador. É a sua prova de que o enviou.',
          )}
        </Text>
        <Field
          label={t('Portador e contacto (opcional)')}
          value={backNote}
          onChangeText={setBackNote}
          maxLength={300}
        />
        <ProofPhotos
          label={t('Fotografia do envio')}
          photos={backPhotos}
          onChange={setBackPhotos}
        />
        <Button
          label={busy ? t('A enviar…') : t('Registar o envio')}
          disabled={busy || backPhotos.length === 0}
          onPress={() => void act('return-sent', { note: backNote, photos: backPhotos })}
        />
      </View>
    );
  }
  if (p.status !== 'paid' && !checking) return null;
  return (
    <View style={styles.card}>
      {p.deliveryCode && p.receiveToken ? (
        <>
          <Text style={styles.title}>{t('Quando o produto chegar')}</Text>
          <Text style={styles.text}>
            {t('Dê este código a quem entrega, só com o produto na mão:')}
          </Text>
          <Text style={styles.code} selectable>
            {p.deliveryCode}
          </Text>
          <Text style={styles.text}>
            {t(
              'Se outra pessoa vai receber, envie-lhe este link. Ela tira uma fotografia e confirma, sem precisar de conta.',
            )}
          </Text>
          <Button
            quiet
            label={t('Enviar o link a quem recebe')}
            onPress={() =>
              void Share.share({
                message: t(
                  'Vai receber uma encomenda minha: {title}. Quando a tiver na mão, abra este link, tire uma fotografia e confirme: {link}',
                  { title: p.product.title, link: receiveLink(WEB_URL, p.receiveToken!) },
                ),
              }).catch(() => {})
            }
          />
        </>
      ) : null}
      {p.status === 'paid' ? (
        <Button
          quiet
          label={t('Cancelar e receber o dinheiro de volta')}
          disabled={busy}
          onPress={() => void act('cancel')}
        />
      ) : null}
      {checking ? (
        <>
          <Button label={t('Está tudo bem')} disabled={busy} onPress={confirm} />
          <Button quiet label={t('Há um problema')} onPress={() => setDisputing(!disputing)} />
        </>
      ) : null}
      {checking && disputing ? (
        <>
          <Choices<Reason>
            label={t('O que aconteceu?')}
            options={[
              { value: 'not_received', label: t('Não recebi') },
              { value: 'different', label: t('É diferente do anúncio') },
              { value: 'broken', label: t('Está avariado ou partido') },
              { value: 'fake', label: t('É falso') },
              { value: 'missing', label: t('Falta alguma coisa') },
              ...(p.sizeReturn
                ? [{ value: 'size' as const, label: t('O tamanho não serve') }]
                : []),
            ]}
            value={reason}
            onChange={setReason}
          />
          {reason === 'size' ? (
            <Text style={styles.text}>
              {t(
                'Pode devolver sem uso e com as etiquetas. Paga o portador da devolução e recebe de volta o preço do produto.',
              )}
            </Text>
          ) : null}
          <Field
            label={t('Conte o que aconteceu')}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={2000}
          />
          <ProofPhotos
            label={
              reason === 'not_received'
                ? t('Fotografias (opcional)')
                : t('Fotografias do problema (pelo menos 1)')
            }
            photos={photos}
            onChange={setPhotos}
          />
          <Button
            label={busy ? t('A enviar…') : t('Abrir disputa')}
            disabled={
              busy || text.trim().length < 10 || (reason !== 'not_received' && photos.length === 0)
            }
            onPress={() => void act('dispute', { reason, text, photos })}
          />
        </>
      ) : null}
    </View>
  );
}

function SellerSteps({ p, busy, act }: Steps) {
  const [note, setNote] = useState('');
  const [code, setCode] = useState('');
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);

  function refuse() {
    Alert.alert(t('Não posso vender'), t('O dinheiro volta todo para o comprador.'), [
      { text: t('Voltar'), style: 'cancel' },
      { text: t('Anular a venda'), style: 'destructive', onPress: () => void act('cancel') },
    ]);
  }

  if (p.status === 'paid') {
    return (
      <View style={styles.card}>
        <Field
          label={
            p.otherProvince ? t('Nome e contacto do portador') : t('Como vai entregar (opcional)')
          }
          value={note}
          onChangeText={setNote}
          maxLength={300}
        />
        <ProofPhotos
          label={t('Fotografias do produto e da embalagem ou guia (pelo menos 1)')}
          photos={photos}
          onChange={setPhotos}
        />
        <Button
          label={busy ? t('A enviar…') : t('Já enviei')}
          disabled={busy || photos.length === 0 || (p.otherProvince && note.trim().length < 5)}
          onPress={() => void act('ship', { note, photos })}
        />
        <Button quiet label={t('Não posso vender')} disabled={busy} onPress={refuse} />
      </View>
    );
  }
  if (p.status === 'shipped') {
    return (
      <View style={styles.card}>
        <Text style={styles.text}>
          {t('Peça o código de 6 dígitos a quem recebe. É a prova de que entregou.')}
        </Text>
        <Field
          label={t('Código de entrega')}
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          autoComplete="off"
          maxLength={6}
        />
        <ProofPhotos
          label={t('Fotografia da entrega (opcional)')}
          photos={photos}
          onChange={setPhotos}
        />
        <Button
          label={busy ? t('A enviar…') : t('Confirmar entrega')}
          disabled={busy || code.length !== 6}
          onPress={() => void act('deliver', { code, photos })}
        />
      </View>
    );
  }
  if (p.status === 'disputed' && p.returnRequestedAt && !p.returnedAt) {
    return (
      <View style={styles.card}>
        <Button
          label={t('Já tenho o produto de volta')}
          disabled={busy}
          onPress={() => void act('returned')}
        />
      </View>
    );
  }
  if (p.status === 'disputed' && !p.sellerAnswer) {
    return (
      <View style={styles.card}>
        <Field
          label={t('A sua versão')}
          value={text}
          onChangeText={setText}
          multiline
          maxLength={2000}
        />
        <ProofPhotos label={t('Fotografias (opcional)')} photos={photos} onChange={setPhotos} />
        <Button
          label={busy ? t('A enviar…') : t('Enviar resposta')}
          disabled={busy || text.trim().length < 10}
          onPress={() => void act('answer', { text, photos })}
        />
      </View>
    );
  }
  return null;
}
