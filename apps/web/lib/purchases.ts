// Compra Protegida (BUY-01), shared by the BFF and the pages.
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
export interface PhotoRef {
  id: string;
  step: PhotoStep;
  at: string;
}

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
  photos: PhotoRef[];
  deliverTo: string;
  deliverProvince: string;
  otherProvince: boolean;
  sizeReturn?: boolean;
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
  disputeReason: string | null;
  disputeText: string | null;
  sellerAnswer: string | null;
  returnRequestedAt: string | null;
  returnedAt: string | null;
  returnDueAt: string | null;
  returnSentAt: string | null;
  returnNote: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export interface Receiving {
  status: 'waiting' | 'ready' | 'received';
  title: string;
  shopName: string;
  receiverName: string | null;
  shipNote: string | null;
  photos: PhotoRef[];
}

/** The carrier's fee to this province, or null when the seller does not send there. */
export function shippingTo(o: ListingOffer, province: string): number | null {
  return province === o.province ? o.shipSameCents : o.shipOtherCents;
}

const SEG = /^[A-Za-z0-9_-]{1,64}$/;
const STEPS = [
  'pay-simulated',
  'ship',
  'deliver',
  'confirm',
  'cancel',
  'dispute',
  'answer',
  'return-sent',
  'returned',
];

/**
 * The API path for a page's call and whether it needs a session, or null when
 * there is no such call.
 */
export function purchaseRoute(
  method: 'GET' | 'POST',
  path: string[],
  search: URLSearchParams,
): { path: string; open: boolean } | null {
  if (!path.every((p) => SEG.test(p))) return null;
  const [a, b, c, d] = path;
  const n = path.length;
  const to = (p: string, open = false) => ({ path: `/purchases${p}`, open });
  if (a === 'receive' && b) {
    if (n === 2) return to(`/receive/${b}`, true);
    if (n === 4 && c === 'photos' && method === 'GET') return to(`/receive/${b}/photos/${d}`, true);
    return null;
  }
  if (method === 'GET') {
    if (n === 0) return to('');
    if (n === 1 && a === 'offer') {
      return to(`/offer?product=${encodeURIComponent(search.get('product') ?? '')}`, true);
    }
    if (n === 3 && a === 'admin' && b === 'photos') return to(`/admin/photos/${c}`);
    if (n === 1 && a !== 'admin') return to(`/${a}`);
    if (n === 3 && b === 'photos') return to(`/${a}/photos/${c}`);
    return null;
  }
  if (n === 0) return to('');
  if (n === 1 && (a === 'switch' || a === 'switch-all')) return to(`/${a}`);
  if (n === 2 && a !== 'admin' && STEPS.includes(b!)) return to(`/${a}/${b}`);
  return null;
}
