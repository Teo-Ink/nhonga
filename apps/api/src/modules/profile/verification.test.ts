import { describe, expect, it } from 'vitest';
import { canRequest, verificationOf } from './verification.js';

describe('vendor verification (GROW-02)', () => {
  const base = { status: 'pending_kyc', verificationRequestedAt: null, kycReason: null };

  it('reads the state from the shop', () => {
    expect(verificationOf(base).state).toBe('none');
    expect(verificationOf({ ...base, verificationRequestedAt: new Date() }).state).toBe(
      'requested',
    );
    expect(verificationOf({ ...base, kycReason: 'O nome do BI não confere.' })).toEqual({
      state: 'declined',
      reason: 'O nome do BI não confere.',
    });
    expect(verificationOf({ ...base, status: 'active', kycReason: 'antigo' }).state).toBe(
      'verified',
    );
  });

  it('lets only shops waiting for review ask', () => {
    expect(canRequest('pending_kyc')).toBe(true);
    expect(canRequest('info_requested')).toBe(true);
    expect(canRequest('active')).toBe(false);
    expect(canRequest('suspended')).toBe(false);
  });
});
