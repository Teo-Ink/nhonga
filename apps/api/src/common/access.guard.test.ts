import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { AuthService } from '../modules/auth/auth.service.js';
import { AccessGuard, AdminOnly, RequireSession } from './access.guard.js';

const ADMIN = 'a'.repeat(40);

class Routes {
  @RequireSession()
  mine(): void {}
  @AdminOnly()
  ops(): void {}
  open(): void {}
}

function ctx(handler: () => void, headers: Record<string, string>): ExecutionContext {
  return {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
}

const auth = {
  requireUserId: async (token: string | null) => {
    if (token !== 'good') throw new Error('unauthenticated');
    return 'user-1';
  },
} as unknown as AuthService;

describe('AccessGuard (API-01, API-02)', () => {
  const guard = new AccessGuard(new Reflector(), auth);
  const r = new Routes();

  it('a session route answers 401 with no token and with an invalid one', async () => {
    await expect(guard.canActivate(ctx(r.mine, {}))).rejects.toMatchObject({ status: 401 });
    await expect(
      guard.canActivate(ctx(r.mine, { authorization: 'Bearer not-a-real-token' })),
    ).rejects.toMatchObject({ status: 401 });
    await expect(guard.canActivate(ctx(r.mine, { authorization: 'Bearer good' }))).resolves.toBe(
      true,
    );
  });

  it('an ops route looks absent (404) without the admin token', async () => {
    process.env['ADMIN_API_TOKEN'] = ADMIN;
    await expect(guard.canActivate(ctx(r.ops, {}))).rejects.toMatchObject({ status: 404 });
    await expect(
      guard.canActivate(ctx(r.ops, { 'x-admin-token': 'wrong', authorization: 'Bearer good' })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(guard.canActivate(ctx(r.ops, { 'x-admin-token': ADMIN }))).resolves.toBe(true);
  });

  it('a public route is left alone, whatever token is sent', async () => {
    await expect(guard.canActivate(ctx(r.open, {}))).resolves.toBe(true);
    await expect(guard.canActivate(ctx(r.open, { authorization: 'Bearer junk' }))).resolves.toBe(
      true,
    );
  });
});

// A new route that reads the session or the admin token must say which rule
// applies, or it would be reachable before the guard has an opinion.
describe('every controller route declares its access rule', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.controller.ts')) files.push(p);
    }
  };
  walk(root);

  // Routes where a session is welcome but not required.
  const OPTIONAL = new Set(['complaints:create', 'auth:logout', 'alerts:run']);

  it('finds the controllers', () => expect(files.length).toBeGreaterThan(15));

  it('session and admin routes carry the decorator', () => {
    const missing: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      const name = f.split('/').pop()!.replace('.controller.ts', '');
      const re = /^ {2}@(Get|Post|Put|Patch|Delete)\(([^)]*)\)([\s\S]*?)\n {2}\}/gm;
      for (const m of src.matchAll(re)) {
        const body = m[3] ?? '';
        // Decorators stacked directly above the verb decorator.
        const above = src.slice(0, m.index).split('\n').slice(-4).join('\n');
        const method = /(?:async )?([A-Za-z0-9_]+)\(/.exec(
          body.replace(/^\s*@[^\n]*\n/gm, ''),
        )?.[1];
        const key = `${name}:${method ?? '?'}`;
        if (OPTIONAL.has(key)) continue;
        const marked = (d: string): boolean => above.includes(d) || body.includes(d);
        if (body.includes('ADMIN_HEADER')) {
          if (!marked('@AdminOnly()')) missing.push(key);
        } else if (body.includes("'authorization'")) {
          if (!marked('@RequireSession()')) missing.push(key);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
