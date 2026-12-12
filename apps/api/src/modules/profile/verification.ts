// The "Vendedor verificado" selo (GROW-02).
//
// A seller asks for it from their shop page; someone on the team checks the
// person (BI) or the shop (registration) over WhatsApp or in person, and
// approves or declines with a reason. Nhonga stores no copy of the documents:
// only who decided, when, and the reason given.
//
// A shop is verified when its status is 'active' — the same rule every list,
// card and share picture already uses for the selo.

export type VerificationState = 'none' | 'requested' | 'verified' | 'declined';

export interface VerificationView {
  state: VerificationState;
  reason: string | null;
}

export function verificationOf(v: {
  status: string;
  verificationRequestedAt: Date | null;
  kycReason: string | null;
}): VerificationView {
  if (v.status === 'active') return { state: 'verified', reason: null };
  if (v.verificationRequestedAt) return { state: 'requested', reason: null };
  if (v.kycReason) return { state: 'declined', reason: v.kycReason };
  return { state: 'none', reason: null };
}

/** A shop the team has suspended, rejected or closed cannot ask again here. */
export function canRequest(status: string): boolean {
  return status === 'pending_kyc' || status === 'info_requested';
}
