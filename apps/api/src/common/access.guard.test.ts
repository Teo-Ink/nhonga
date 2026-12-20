import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { AuthService } from '../modules/auth/auth.service.js';
import type { AuditEntry, StaffRole, StaffService } from '../modules/staff/staff.service.js';
import {
  AccessGuard,
  AdminOnly,
  RequireSession,
  StaffOrSession,
  staffActor,
} from './access.guard.js';

const ADMIN = 'a'.repeat(40);

class Routes {
  @RequireSession()
  mine(): void {}
  @RequireSession({ withoutPhone: true })
  addPhone(): void {}
  @AdminOnly()
  ops(): void {}
  @AdminOnly('finance')
  refunds(): void {}
  @StaffOrSession('support')
  either(): void {}
  open(): void {}
}

interface FakeRes {
  statusCode: number;
  once: (event: string, fn: () => void) => void;
  finish: () => void;
}

function ctx(
  handler: () => void,
  headers: Record<string, string>,
): ExecutionContext & { req: Record<string, unknown>; res: FakeRes } {
  const req: Record<string, unknown> = {
    headers,
    method: 'POST',
    path: '/v1/x/admin',
    params: { id: '42' },
    query: {},
    body: { reason: 'pedido do cliente', token: 'never-logged' },
    ip: '203.0.113.9',
  };
  let done: (() => void) | undefined;
  const res: FakeRes = {
    statusCode: 200,
    once: (_e, fn) => (done = fn),
    finish: () => done?.(),
  };
  return {
    req,
    res,
    getHandler: () => handler,
    getClass: () => class CheckoutController {},
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ExecutionContext & { req: Record<string, unknown>; res: FakeRes };
}

// Sessions: "good" is an ordinary person; "nophone" opened the account with
// Google and has not confirmed a number; the others are staff.
const SESSIONS: Record<string, string> = {
  good: 'user-1',
  nophone: 'user-no-phone',
  boss: 'user-admin',
  helper: 'user-support',
  money: 'user-finance',
};
const ROLES: Record<string, StaffRole> = {
  'user-admin': 'admin',
  'user-support': 'support',
  'user-finance': 'finance',
};

const lookup = (token: string | null): string => {
  const id = token ? SESSIONS[token] : undefined;
  if (!id) throw new Error('unauthenticated');
  return id;
};
const auth = {
  session: async (token: string | null) => {
    const id = lookup(token);
    return { id, phoneVerified: id !== 'user-no-phone' };
  },
  requireUserId: async (token: string | null) => {
    const id = lookup(token);
    if (id === 'user-no-phone') throw new Error('phone_required');
    return id;
  },
} as unknown as AuthService;

function makeGuard(hasAdmin = true): { guard: AccessGuard; audited: AuditEntry[] } {
  const audited: AuditEntry[] = [];
  const staff = {
    roleOf: async (userId: string) => ROLES[userId] ?? null,
    hasActiveAdmin: async () => hasAdmin,
    audit: async (e: AuditEntry) => void audited.push(e),
  } as unknown as StaffService;
  return { guard: new AccessGuard(new Reflector(), auth, staff), audited };
}

describe('AccessGuard (API-01, API-02)', () => {
  const { guard } = makeGuard();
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

  // Sign-in standard (20 Dec 2026): an account without a confirmed number can
  // only reach the routes that let it confirm one.
  it('an account without a confirmed number gets 403 phone_required', async () => {
    await expect(
      guard.canActivate(ctx(r.mine, { authorization: 'Bearer nophone' })),
    ).rejects.toMatchObject({ status: 403, response: { code: 'phone_required' } });
    await expect(
      guard.canActivate(ctx(r.addPhone, { authorization: 'Bearer nophone' })),
    ).resolves.toBe(true);
    await expect(guard.canActivate(ctx(r.addPhone, {}))).rejects.toMatchObject({ status: 401 });
  });

  it('a public route is left alone, whatever token is sent', async () => {
    await expect(guard.canActivate(ctx(r.open, {}))).resolves.toBe(true);
    await expect(guard.canActivate(ctx(r.open, { authorization: 'Bearer junk' }))).resolves.toBe(
      true,
    );
  });
});

describe('AccessGuard: ops routes belong to staff (SEC-02)', () => {
  const r = new Routes();
  const as = (session: string): Record<string, string> => ({ authorization: `Bearer ${session}` });

  it('an ops route looks absent (404) to anyone who is not staff', async () => {
    const { guard, audited } = makeGuard();
    await expect(guard.canActivate(ctx(r.ops, {}))).rejects.toMatchObject({ status: 404 });
    await expect(guard.canActivate(ctx(r.ops, as('good')))).rejects.toMatchObject({ status: 404 });
    await expect(guard.canActivate(ctx(r.ops, as('made-up')))).rejects.toMatchObject({
      status: 404,
    });
    expect(audited).toEqual([]);
  });

  it('an admin may use every ops route; other roles only the ones that name them', async () => {
    const { guard } = makeGuard();
    await expect(guard.canActivate(ctx(r.ops, as('boss')))).resolves.toBe(true);
    await expect(guard.canActivate(ctx(r.refunds, as('boss')))).resolves.toBe(true);
    await expect(guard.canActivate(ctx(r.refunds, as('money')))).resolves.toBe(true);
    await expect(guard.canActivate(ctx(r.refunds, as('helper')))).rejects.toMatchObject({
      status: 404,
    });
    await expect(guard.canActivate(ctx(r.ops, as('money')))).rejects.toMatchObject({ status: 404 });
  });

  it('the shared token is a way in only while no admin exists', async () => {
    process.env['ADMIN_API_TOKEN'] = ADMIN;
    const before = makeGuard(false);
    await expect(before.guard.canActivate(ctx(r.ops, { 'x-admin-token': ADMIN }))).resolves.toBe(
      true,
    );
    await expect(
      before.guard.canActivate(ctx(r.ops, { 'x-admin-token': 'wrong' })),
    ).rejects.toMatchObject({ status: 404 });

    const after = makeGuard(true);
    await expect(
      after.guard.canActivate(ctx(r.ops, { 'x-admin-token': ADMIN })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('writes who did what, and how it ended, once the answer is out', async () => {
    const { guard, audited } = makeGuard();
    const c = ctx(r.refunds, as('money'));
    await guard.canActivate(c);
    expect(staffActor(c.req as never)).toEqual({
      kind: 'staff',
      userId: 'user-finance',
      role: 'finance',
    });
    expect(audited).toEqual([]);
    c.res.statusCode = 409;
    c.res.finish();
    expect(audited).toHaveLength(1);
    expect(audited[0]).toMatchObject({
      actor: { kind: 'staff', userId: 'user-finance', role: 'finance' },
      action: 'Checkout.refunds',
      method: 'POST',
      path: '/v1/x/admin',
      status: 409,
      ip: '203.0.113.9',
    });
  });

  it('a route for staff or the owner: staff are recorded, an owner just needs a session', async () => {
    const { guard, audited } = makeGuard();
    const staffCall = ctx(r.either, as('helper'));
    await expect(guard.canActivate(staffCall)).resolves.toBe(true);
    expect(staffActor(staffCall.req as never)).toMatchObject({ role: 'support' });
    staffCall.res.finish();
    expect(audited).toHaveLength(1);

    const owner = ctx(r.either, as('good'));
    await expect(guard.canActivate(owner)).resolves.toBe(true);
    expect(staffActor(owner.req as never)).toBeUndefined();
    await expect(guard.canActivate(ctx(r.either, {}))).rejects.toMatchObject({ status: 401 });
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
  // subscriptions:foundersStatus shows places left to anyone, and the shop's
  // own state to a signed-in seller (GROW-09).
  // deals:aiTop counts a signed-in viewer once per seller (AI-08); deals:mine
  // answers "no offer" to anyone signed out.
  const OPTIONAL = new Set([
    'complaints:create',
    'auth:logout',
    'subscriptions:foundersStatus',
    'deals:aiTop',
    'deals:mine',
  ]);

  it('finds the controllers', () => expect(files.length).toBeGreaterThan(15));

  it('session and ops routes carry the decorator', () => {
    const missing: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      const name = f.split('/').pop()!.replace('.controller.ts', '');
      const re = /^ {2}@(Get|Post|Put|Patch|Delete)\(([^)]*)\)([\s\S]*?)\n {2}\}/gm;
      for (const m of src.matchAll(re)) {
        const route = m[2] ?? '';
        const body = m[3] ?? '';
        // Decorators stacked directly above the verb decorator.
        const above = src.slice(0, m.index).split('\n').slice(-4).join('\n');
        const method = /(?:async )?([A-Za-z0-9_]+)\(/.exec(
          body.replace(/^\s*@[^\n]*\n/gm, ''),
        )?.[1];
        const key = `${name}:${method ?? '?'}`;
        if (OPTIONAL.has(key)) continue;
        const marked = (d: string): boolean => above.includes(d) || body.includes(d);
        const ops = route.includes('admin') || (name === 'staff' && method !== 'me');
        if (ops) {
          if (!marked('@AdminOnly(')) missing.push(key);
        } else if (body.includes("'authorization'") || body.includes('staffActor(')) {
          if (!marked('@RequireSession(') && !marked('@StaffOrSession(')) missing.push(key);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  // The guard is the only gate for ops routes: a handler that checked the
  // shared token itself would keep it alive after the first admin exists.
  it('no controller checks the shared token itself', () => {
    const offenders = files.filter((f) => /assertAdmin|isAdminToken/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
