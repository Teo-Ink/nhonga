import { describe, expect, it } from 'vitest';
import { staffRoute } from './staff-routes';

const none = new URLSearchParams();

describe('staffRoute (SEC-02)', () => {
  it('maps each console action to one ops route', () => {
    expect(staffRoute('GET', ['me'], none)).toBe('/staff/me');
    expect(staffRoute('GET', ['members'], none)).toBe('/staff');
    expect(staffRoute('POST', ['members'], none)).toBe('/staff');
    expect(staffRoute('DELETE', ['members', 'abc-123'], none)).toBe('/staff/abc-123');
    // SEC-29: one's own authenticator app, and an admin taking a colleague's off.
    expect(staffRoute('POST', ['second-factor', 'start'], none)).toBe('/staff/second-factor/start');
    expect(staffRoute('POST', ['second-factor', 'check'], none)).toBe('/staff/second-factor/check');
    expect(staffRoute('POST', ['second-factor', 'reset'], none)).toBeNull();
    expect(staffRoute('GET', ['second-factor', 'start'], none)).toBeNull();
    expect(staffRoute('DELETE', ['members', 'abc-123', 'second-factor'], none)).toBe(
      '/staff/abc-123/second-factor',
    );
    expect(staffRoute('GET', ['complaints'], new URLSearchParams('status=open&x=1'))).toBe(
      '/complaints/admin?status=open',
    );
    expect(staffRoute('POST', ['complaints', 'R-2026-ABCDEF', 'resolve'], none)).toBe(
      '/complaints/admin/R-2026-ABCDEF/resolve',
    );
    expect(staffRoute('GET', ['payments', 'abc'], none)).toBe('/checkout/admin/abc');
    expect(staffRoute('POST', ['payments', 'abc', 'refund', 'confirm'], none)).toBe(
      '/checkout/admin/abc/refund/confirm',
    );
    expect(staffRoute('POST', ['payments', 'abc', 'refund'], none)).toBe(
      '/checkout/admin/abc/refund',
    );
    expect(staffRoute('GET', ['campaigns'], none)).toBe('/ads/admin');
    expect(
      staffRoute('POST', ['campaigns', '3f0c9a54-6d1e-4f2b-9a77-0f6f3a1c2b11', 'end'], none),
    ).toBe('/ads/admin/3f0c9a54-6d1e-4f2b-9a77-0f6f3a1c2b11/end');
    expect(staffRoute('GET', ['promotions'], none)).toBe('/promotions/admin/active');
    expect(staffRoute('GET', ['reviews'], none)).toBe('/vendors/admin/reviews');
    expect(staffRoute('POST', ['reviews', 'abc-1', 'remove'], none)).toBe(
      '/vendors/admin/reviews/abc-1/remove',
    );
    expect(staffRoute('GET', ['verification'], none)).toBe('/profile/admin/verification');
    expect(staffRoute('GET', ['alerts'], none)).toBe('/catalog/admin/alerts');
    expect(staffRoute('POST', ['alerts', 'iphone-15', 'suspend'], none)).toBe(
      '/catalog/admin/products/iphone-15/suspend',
    );
    expect(staffRoute('POST', ['alerts', 'iphone-15', 'delete'], none)).toBeNull();
    // AI-09: the moderation queue.
    expect(staffRoute('GET', ['moderation'], new URLSearchParams('status=removed&x=1'))).toBe(
      '/moderation/admin/cases?status=removed',
    );
    expect(
      staffRoute('POST', ['moderation', 'c0ffee00-0000-4000-8000-000000000001', 'approve'], none),
    ).toBe('/moderation/admin/cases/c0ffee00-0000-4000-8000-000000000001/approve');
    expect(staffRoute('POST', ['moderation', 'abc', 'publish'], none)).toBeNull();
    expect(staffRoute('GET', ['messages'], none)).toBe('/conversations/admin/reports');
    expect(staffRoute('POST', ['messages', 'm-1', 'remove'], none)).toBe(
      '/conversations/admin/messages/m-1/remove',
    );
    expect(staffRoute('POST', ['messages', 'm-1', 'read'], none)).toBeNull();
    expect(staffRoute('POST', ['verification', 'loja-da-ana'], none)).toBe(
      '/profile/admin/verification/loja-da-ana',
    );
    expect(staffRoute('POST', ['shops', 'loja-x', 'suspend'], none)).toBe(
      '/profile/admin/shops/loja-x/suspend',
    );
    expect(staffRoute('POST', ['shops', 'loja-x', 'restore'], none)).toBe(
      '/profile/admin/shops/loja-x/restore',
    );
    expect(staffRoute('POST', ['shops', 'loja-x', 'delete'], none)).toBeNull();
    expect(staffRoute('POST', ['diagnostics', 'error-test'], none)).toBe(
      '/health/admin/error-test',
    );
    expect(staffRoute('GET', ['audit'], new URLSearchParams('limit=20&before=2026-12-01'))).toBe(
      '/staff/audit?limit=20&before=2026-12-01',
    );
  });

  it('knows nothing else, and never lets a segment reshape the path', () => {
    expect(staffRoute('GET', ['wallet'], none)).toBeNull();
    expect(staffRoute('POST', ['campaigns'], none)).toBe('/ads/admin');
    expect(staffRoute('POST', ['campaigns', 'abc'], none)).toBeNull();
    expect(staffRoute('GET', ['campaigns', 'abc', 'end'], none)).toBeNull();
    expect(staffRoute('DELETE', ['campaigns', 'abc'], none)).toBeNull();
    expect(staffRoute('GET', ['promotions', 'active'], none)).toBeNull();
    expect(staffRoute('GET', ['verification', 'x'], none)).toBeNull();
    expect(staffRoute('DELETE', ['complaints', 'x'], none)).toBeNull();
    expect(staffRoute('POST', ['payments', 'abc'], none)).toBeNull();
    expect(staffRoute('GET', ['payments', '..'], none)).toBeNull();
    expect(staffRoute('GET', ['payments', 'a/b'], none)).toBeNull();
    expect(staffRoute('GET', ['payments', 'a?x=1'], none)).toBeNull();
  });
});
