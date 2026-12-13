// "Loja fundadora" (GROW-09): the launch offer that brings the first shops.
//
// The first FOUNDER_SLOTS shops (100) that claim it, before FOUNDER_OFFER_ENDS
// (31 March 2027), get FOUNDER_DAYS (180, six months; AUD-07) of Pro Loja for free and a numbered
// selo on their shop page that stays for good. A shop must have at least one
// active listing to claim, so a number is not spent on an empty account.

export interface FounderOffer {
  slots: number;
  days: number;
  endsAt: Date;
}

export function founderOffer(env: NodeJS.ProcessEnv = process.env): FounderOffer {
  const slots = Number(env['FOUNDER_SLOTS']);
  const days = Number(env['FOUNDER_DAYS']);
  const ends = new Date(env['FOUNDER_OFFER_ENDS'] ?? '2027-03-31T23:59:59+02:00');
  return {
    slots: Number.isInteger(slots) && slots >= 0 ? slots : 100,
    days: Number.isInteger(days) && days > 0 ? days : 180,
    endsAt: Number.isNaN(ends.getTime()) ? new Date('2027-03-31T23:59:59+02:00') : ends,
  };
}

export type ClaimRefusal = 'closed' | 'full' | 'already' | 'no_listing';

/** Why a shop cannot claim now, or null when it can. */
export function claimRefusal(input: {
  offer: FounderOffer;
  taken: number;
  now: Date;
  founderNumber: number | null;
  activeListings: number;
}): ClaimRefusal | null {
  if (input.founderNumber !== null) return 'already';
  if (input.now.getTime() > input.offer.endsAt.getTime()) return 'closed';
  if (input.taken >= input.offer.slots) return 'full';
  if (input.activeListings < 1) return 'no_listing';
  return null;
}

/** The founder's Pro ends `days` after today, or after the plan they already
 *  paid for, whichever is later: the offer adds time, it never takes it away. */
export function founderProUntil(current: Date | null, now: Date, days: number): Date {
  const from = current && current.getTime() > now.getTime() ? current : now;
  return new Date(from.getTime() + days * 86_400_000);
}

export const REFUSAL_MESSAGE: Record<ClaimRefusal, string> = {
  closed: 'A oferta de Loja fundadora já terminou.',
  full: 'Os lugares de Loja fundadora já foram todos ocupados.',
  already: 'A sua loja já é Loja fundadora.',
  no_listing: 'Publique pelo menos um anúncio antes de pedir o lugar de Loja fundadora.',
};
