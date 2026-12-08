import { describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ headers: async () => new Map(), cookies: async () => new Map() }));

import { rememberFor } from './api';

describe('rememberFor', () => {
  it('asks once while the answer is fresh, and again after it is not', async () => {
    vi.useFakeTimers();
    let n = 0;
    const load = async (): Promise<number> => ++n;
    expect(await rememberFor('t:fresh', 1000, load)).toBe(1);
    expect(await rememberFor('t:fresh', 1000, load)).toBe(1);
    vi.advanceTimersByTime(1001);
    expect(await rememberFor('t:fresh', 1000, load)).toBe(2);
    vi.useRealTimers();
  });

  it('shares one request between visitors who arrive together', async () => {
    let n = 0;
    const load = (): Promise<number> => new Promise((r) => setTimeout(() => r(++n), 5));
    const [a, b] = await Promise.all([
      rememberFor('t:together', 1000, load),
      rememberFor('t:together', 1000, load),
    ]);
    expect([a, b]).toEqual([1, 1]);
  });

  it('does not remember a failure', async () => {
    let n = 0;
    const load = async (): Promise<number> => {
      if (++n === 1) throw new Error('down');
      return n;
    };
    await expect(rememberFor('t:fail', 1000, load)).rejects.toThrow('down');
    expect(await rememberFor('t:fail', 1000, load)).toBe(2);
  });

  it('keeps answers apart by key', async () => {
    expect(await rememberFor('t:a', 1000, async () => 'a')).toBe('a');
    expect(await rememberFor('t:b', 1000, async () => 'b')).toBe('b');
  });
});
