import { describe, expect, it } from 'vitest';
import { isUploadRoute } from './body-limits.js';

describe('isUploadRoute', () => {
  it('allows large bodies only on the photo routes', () => {
    expect(isUploadRoute('POST', '/catalog/products')).toBe(true);
    expect(isUploadRoute('PATCH', '/catalog/products/abc-123')).toBe(true);
    expect(isUploadRoute('POST', '/assistant/listing-photo')).toBe(true);
    expect(isUploadRoute('POST', '/ads/admin')).toBe(true);
    // The canonical /v1 address the website and the app call.
    expect(isUploadRoute('POST', '/v1/catalog/products')).toBe(true);
    expect(isUploadRoute('PATCH', '/v1/catalog/products/abc-123')).toBe(true);
    expect(isUploadRoute('POST', '/v1/auth/otp/request')).toBe(false);
    expect(isUploadRoute('POST', '/v1catalog/products')).toBe(false);
  });

  it('keeps every other route small', () => {
    expect(isUploadRoute('POST', '/auth/otp/request')).toBe(false);
    expect(isUploadRoute('POST', '/conversations')).toBe(false);
    expect(isUploadRoute('PATCH', '/catalog/products/abc/status')).toBe(false);
    expect(isUploadRoute('GET', '/catalog/products')).toBe(false);
    expect(isUploadRoute('POST', '/checkout/webhooks/pawapay')).toBe(false);
    expect(isUploadRoute('POST', '/ads')).toBe(false);
  });
});
