// Compra Protegida in the app (BUY-01): the same steps as the website. This
// file has no React or Expo in it, so plain Node tests can use it.
import { locale, t } from './i18n';

export type PurchaseStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'shipped'
  | 'delivered'
  | 'disputed'
  | 'completed'
  | 'refunded'
  | 'cancelled';
export type PhotoStep = 'sent' | 'received' | 'dispute' | 'answer' | 'return';

export interface ListingOffer {
  available: boolean;
  owner: { enabled: boolean; blocked: string | null } | null;
  priceCents: number;
  province: string | null;
  shipSameCents: number | null;
  shipOtherCents: number | null;
  commissionPercent: number;
  checkDays: number;
  checkDaysOther: number;
  shipDays: number;
  simulated: boolean;
}

export interface Purchase {
  id: string;
  reference: string;
  side: 'buyer' | 'seller';
  status: PurchaseStatus;
  product: { title: string; slug: string };
  otherName: string;
  receiverName: string | null;
  receiverPhone: string | null;
  receivedBy: string | null;
  photos: { id: string; step: PhotoStep; at: string }[];
  deliverTo: string;
  otherProvince: boolean;
  sizeReturn?: boolean;
  disputeReason?: string | null;
  priceCents: number;
  shippingCents: number;
  totalCents: number;
  commissionCents: number | null;
  refundCents: number | null;
  payoutCents: number | null;
  deliveryCode: string | null;
  receiveToken: string | null;
  shipNote: string | null;
  shipBy: string | null;
  releaseAt: string | null;
  disputeText: string | null;
  sellerAnswer: string | null;
  returnRequestedAt: string | null;
  returnedAt: string | null;
  returnDueAt?: string | null;
  returnSentAt?: string | null;
  returnNote?: string | null;
  decisionNote: string | null;
}

/** The carrier's fee to this province, or null when the seller does not send there. */
export function shippingTo(o: ListingOffer, province: string): number | null {
  return province === o.province ? o.shipSameCents : o.shipOtherCents;
}

/** A fee as typed: '' = does not send there (null); undefined = not a number. */
export function feeCents(typed: string): number | null | undefined {
  const s = typed.replace(/mt/i, '').replace(/[\s.]/g, '');
  if (s === '') return null;
  return /^\d{1,4}$/.test(s) ? Number(s) * 100 : undefined;
}

export function statusText(s: PurchaseStatus): string {
  switch (s) {
    case 'awaiting_payment':
      return t('Por pagar');
    case 'paid':
      return t('Pago');
    case 'shipped':
      return t('Enviado');
    case 'delivered':
      return t('Entregue');
    case 'disputed':
      return t('Em disputa');
    case 'completed':
      return t('Concluída');
    case 'refunded':
      return t('Devolvida');
    case 'cancelled':
      return t('Cancelada');
  }
}

const when = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) : '';

/** What happens next, for the side that is looking. */
export function nextText(p: Purchase): string {
  const buyer = p.side === 'buyer';
  switch (p.status) {
    case 'awaiting_payment':
      return t('Falta pagar. O dinheiro fica guardado até receber o produto.');
    case 'paid':
      return buyer
        ? t('O vendedor tem até {date} para enviar. Se não enviar, recebe tudo de volta.', {
            date: when(p.shipBy),
          })
        : t('Envie até {date}, ou o dinheiro volta para o comprador.', { date: when(p.shipBy) });
    case 'shipped':
      return buyer ? t('O produto vai a caminho.') : t('Recebe depois de o comprador confirmar.');
    case 'delivered':
      return buyer
        ? t('Verifique o produto até {date}. Depois disso, o vendedor recebe.', {
            date: when(p.releaseAt),
          })
        : t('O comprador está a verificar. Recebe até {date}, se não houver problema.', {
            date: when(p.releaseAt),
          });
    case 'disputed':
      if (p.returnRequestedAt) {
        if (p.returnedAt)
          return t('O vendedor já tem o produto de volta. A nossa equipa vai fechar a disputa.');
        if (p.returnSentAt && !buyer)
          return t(
            'O comprador registou que entregou o produto ao portador. Confirme quando o tiver de volta.',
          );
        // Nobody is at fault when a size does not fit: the buyer sends it (BUY-04).
        if (p.disputeReason === 'size') {
          return buyer
            ? t(
                'O tamanho não serviu. Envie o produto ao vendedor, sem uso e com as etiquetas. O portador é por sua conta. Guarde o contacto do portador e uma fotografia do envio. O dinheiro continua guardado até a equipa fechar a disputa.',
              )
            : t(
                'O tamanho não serviu ao comprador, que envia o produto de volta e paga o portador. Confirme quando o tiver. Se não o fizer, a equipa pode devolver o dinheiro na mesma.',
              );
        }
        return buyer
          ? t(
              'Entregue o produto ao portador que o vendedor enviar. O vendedor paga esse envio. O dinheiro continua guardado até a equipa fechar a disputa.',
            )
          : t(
              'A equipa pediu a devolução. Combine e pague o portador para ir buscar o produto, e confirme quando o tiver. Se não o fizer, a equipa pode devolver o dinheiro na mesma.',
            );
      }
      return buyer
        ? t('O dinheiro está parado até a nossa equipa decidir.')
        : t('Conte a sua versão em 48 horas. O dinheiro está parado até a equipa decidir.');
    case 'completed':
      return buyer ? t('O vendedor recebeu o dinheiro.') : t('O dinheiro foi libertado.');
    case 'refunded':
      return buyer ? t('O dinheiro foi-lhe devolvido.') : t('O dinheiro voltou para o comprador.');
    case 'cancelled':
      return t('Não foi cobrado nada.');
  }
}

export function photoLabel(step: PhotoStep): string {
  switch (step) {
    case 'sent':
      return t('No envio');
    case 'received':
      return t('Na entrega');
    case 'dispute':
      return t('Do comprador');
    case 'answer':
      return t('Do vendedor');
    case 'return':
      return t('Envio da devolução');
  }
}

/** The page for whoever receives it: it opens in any browser, with no account. */
export function receiveLink(webUrl: string, token: string): string {
  return `${webUrl.replace(/\/+$/, '')}/receber/${token}`;
}
