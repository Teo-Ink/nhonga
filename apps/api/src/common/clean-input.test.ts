import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { hasNul, rejectNul, urlHasNul } from './clean-input.js';

describe('NUL never reaches a handler (SEC-21)', () => {
  it('finds it in strings, keys and nested values', () => {
    expect(hasNul('ab\u0000cd')).toBe(true);
    expect(hasNul({ a: [{ b: 'x\u0000' }] })).toBe(true);
    expect(hasNul({ 'k\u0000': 1 })).toBe(true);
    expect(hasNul({ a: 'Olá', n: 1, t: true, z: null, l: ['x'] })).toBe(false);
    expect(hasNul(undefined)).toBe(false);
  });

  it('finds it in the address, but not a percent sign that only looks like it', () => {
    expect(urlHasNul('/catalog/products/ab%00cd')).toBe(true);
    expect(urlHasNul('/catalog/products?q=a%00')).toBe(true);
    expect(urlHasNul('/catalog/products?q=100%2500')).toBe(false);
    expect(urlHasNul('/catalog/products?q=telemovel')).toBe(false);
  });

  function run(url: string, body?: unknown) {
    const res = { status: vi.fn(), type: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    res.type.mockReturnValue(res);
    const next = vi.fn();
    rejectNul()({ originalUrl: url, body } as Request, res as unknown as Response, next);
    return { res, next };
  }

  it('answers 400 and stops', () => {
    for (const [url, body] of [
      ['/v1/vendors/ab%00cd/reviews', undefined],
      ['/v1/favorites', { productId: 'ab\u0000cd' }],
    ] as const) {
      const { res, next } = run(url, body);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(next).not.toHaveBeenCalled();
      expect(JSON.stringify(res.json.mock.calls[0])).not.toContain('%00');
    }
  });

  it('lets ordinary requests through untouched', () => {
    const { res, next } = run('/v1/catalog/products?q=vestido', { title: 'Vestido azul' });
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });
});
