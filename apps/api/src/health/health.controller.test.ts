import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Sql } from '../db/database.module';
import { HealthController } from './health.controller';

const controller = () => new HealthController((async () => []) as unknown as Sql);

afterEach(() => {
  vi.restoreAllMocks();
});

// Who may call it is settled by the access guard (admins only; see
// access.guard.test.ts). This covers what the route does.
describe('POST /health/admin/error-test', () => {
  it('writes one error line carrying the reference it returns', () => {
    const lines: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((l) => (lines.push(String(l)), true));
    vi.spyOn(process.stdout, 'write').mockImplementation((l) => (lines.push(String(l)), true));
    const { reference } = controller().errorTest();
    expect(reference).toMatch(/^diag-[0-9a-f]{8}$/);
    expect(lines.join('')).toContain(reference);
  });
});
