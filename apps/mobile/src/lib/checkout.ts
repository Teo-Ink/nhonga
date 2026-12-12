import { t } from './i18n';
// Paying from the app (R1): the rules, kept apart from the screen so they can
// be tested without a phone.
//
// The app never takes a PIN. It asks the API to start a payment, opens the
// payment provider's page in a browser tab, and when the seller comes back it
// asks the API how the payment ended. The wallet is credited by the API when
// the provider confirms, whether or not the app is still open.

export type PayMethod = 'mpesa' | 'emola';

export const METHOD_LABEL: Record<PayMethod, string> = {
  mpesa: 'M-Pesa',
  emola: 'e-Mola',
};

export type CheckoutStatus = 'pending' | 'paid' | 'failed' | 'expired' | 'review';

export interface CheckoutState {
  id: string;
  status: CheckoutStatus;
  amountCents: number;
  checkoutUrl: string | null;
  failureReason: string | null;
}

/** The wallets the API offers that this version of the app knows how to show. */
export function knownMethods(raw: unknown): PayMethod[] {
  if (!Array.isArray(raw)) return [];
  const out: PayMethod[] = [];
  for (const m of raw) {
    if ((m === 'mpesa' || m === 'emola') && !out.includes(m)) out.push(m);
  }
  return out;
}

/** Keep the seller's choice while it is still on offer; otherwise the first one. */
export function chooseMethod(offered: PayMethod[], current: PayMethod | null): PayMethod | null {
  if (current && offered.includes(current)) return current;
  return offered[0] ?? null;
}

/** Whole meticais from what was typed; null when it is not an amount we take. */
export function parseTopup(typed: string): number | null {
  const mt = Number(typed.replace(/[^\d]/g, ''));
  if (!Number.isFinite(mt) || mt < 10 || mt > 100_000) return null;
  return mt;
}

export function isSettled(status: CheckoutStatus): boolean {
  return status !== 'pending';
}

function mzn(cents: number): string {
  const whole = Math.round(cents / 100);
  return `${String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} MT`;
}

/** What to tell the seller about a payment, in plain words. */
export function checkoutMessage(c: Pick<CheckoutState, 'status' | 'amountCents'>): string {
  switch (c.status) {
    case 'paid':
      return `Saldo carregado: +${mzn(c.amountCents)}.`;
    case 'failed':
      return t('O pagamento não foi concluído. Não foi cobrado nada; pode tentar de novo.');
    case 'expired':
      return t('O pagamento expirou antes de ser confirmado. Não foi cobrado nada.');
    case 'review':
      return t(
        'Recebemos o pagamento e estamos a confirmá-lo. O saldo aparece assim que estiver confirmado.',
      );
    case 'pending':
      return t(
        'Ainda à espera da confirmação. Se já aprovou no telemóvel, toque em "Verificar pagamento".',
      );
  }
}

/**
 * Ask how a payment ended, a few times, until it is no longer pending.
 * Returns the last answer; a pending one means "not known yet", never "failed".
 * A read that fails (no network for a moment) counts as a try and is retried.
 */
export async function waitForCheckout(
  read: () => Promise<CheckoutState>,
  opts: { tries?: number; wait?: (ms: number) => Promise<void>; everyMs?: number } = {},
): Promise<CheckoutState | null> {
  const tries = opts.tries ?? 10;
  const everyMs = opts.everyMs ?? 3000;
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let last: CheckoutState | null = null;
  for (let i = 0; i < tries; i++) {
    try {
      last = await read();
      if (isSettled(last.status)) return last;
    } catch {
      /* try again */
    }
    if (i < tries - 1) await wait(everyMs);
  }
  return last;
}
