import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { staffAuditLog, staffMember } from '../../db/schema/staff.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { freshPhone, signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import {
  type StaffActor,
  StaffService,
  auditDetail,
  secondFactorRequired,
} from './staff.service.js';
import { codeFor, stepAt } from './totp.js';

describe('auditDetail', () => {
  it('keeps what was asked and drops anything that looks like a secret', () => {
    expect(
      auditDetail({
        params: { id: '7' },
        body: { reason: 'duplicado', token: 'abc', code: '123' },
      }),
    ).toEqual({
      params: { id: '7' },
      body: { reason: 'duplicado', token: '[redacted]', code: '[redacted]' },
    });
  });

  it('is bounded', () => {
    const out = auditDetail({
      body: { resolution: 'x'.repeat(400), list: Array(50).fill('y'.repeat(400)) },
    });
    expect(JSON.stringify(out).length).toBeLessThan(2200);
  });
});

describe.skipIf(!hasTestDb)('StaffService (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let staff: StaffService;
  const token: StaffActor = { kind: 'token' };

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    staff = new StaffService(db);
    // Other suites may have left staff behind; this one reasons about "the
    // only admin", so it starts from none.
    await db.delete(staffMember);
  });
  afterAll(async () => {
    await db.delete(staffMember);
    await close();
  });

  async function person() {
    const phone = freshPhone();
    const s = await signIn(auth, phone);
    return { phone, userId: await auth.requireUserId(s.sessionToken) };
  }

  it('the first admin is made with the bootstrap token, and that retires it', async () => {
    expect(await staff.hasActiveAdmin()).toBe(false);
    const ana = await person();
    const view = await staff.grant(token, ana.phone, 'admin');
    expect(view).toMatchObject({ userId: ana.userId, role: 'admin', disabledAt: null });
    expect(view.phone).toBe(`+258${ana.phone}`);
    expect(await staff.hasActiveAdmin()).toBe(true);
    expect(await staff.roleOf(ana.userId)).toBe('admin');
  });

  it('staff access is added to an account that exists, never to a bare number', async () => {
    await expect(staff.grant(token, freshPhone(), 'support')).rejects.toMatchObject({
      status: 404,
    });
    await expect(staff.grant(token, '12345', 'support')).rejects.toMatchObject({ status: 422 });
  });

  it('roles change, access is taken away, and the row stays for the record', async () => {
    const admin = (await staff.list()).find((s) => s.role === 'admin' && !s.disabledAt)!;
    const actor: StaffActor = { kind: 'staff', userId: admin.userId, role: 'admin' };
    const rui = await person();
    await staff.grant(actor, rui.phone, 'support');
    expect(await staff.roleOf(rui.userId)).toBe('support');
    await staff.grant(actor, rui.phone, 'finance');
    expect(await staff.roleOf(rui.userId)).toBe('finance');

    await staff.revoke(rui.userId);
    expect(await staff.roleOf(rui.userId)).toBeNull();
    const row = (await staff.list()).find((s) => s.userId === rui.userId);
    expect(row?.disabledAt).not.toBeNull();
    await expect(staff.revoke(rui.userId)).rejects.toMatchObject({ status: 404 });

    // Granting again brings the same row back.
    await staff.grant(actor, rui.phone, 'support');
    expect(await staff.roleOf(rui.userId)).toBe('support');
  });

  it('the only admin cannot leave or demote themself', async () => {
    const admin = (await staff.list()).find((s) => s.role === 'admin' && !s.disabledAt)!;
    const actor: StaffActor = { kind: 'staff', userId: admin.userId, role: 'admin' };
    await expect(staff.revoke(admin.userId)).rejects.toMatchObject({ status: 409 });
    await expect(staff.grant(actor, admin.phone!, 'support')).rejects.toMatchObject({
      status: 409,
    });

    const second = await person();
    await staff.grant(actor, second.phone, 'admin');
    await staff.revoke(admin.userId);
    expect(await staff.roleOf(admin.userId)).toBeNull();
    expect(await staff.hasActiveAdmin()).toBe(true);
  });

  it('keeps the audit trail, newest first, without secrets', async () => {
    const who = await person();
    const actor: StaffActor = { kind: 'staff', userId: who.userId, role: 'finance' };
    const mark = `req-${Date.now()}`;
    await staff.audit({
      actor,
      action: 'Checkout.refund',
      method: 'POST',
      path: '/v1/checkout/admin/abc/refund',
      status: 200,
      ip: '203.0.113.9',
      requestId: mark,
      detail: { params: { id: 'abc' }, body: { reason: 'duplicado', token: 'segredo' } },
    });
    await staff.audit({
      actor: token,
      action: 'Staff.grant',
      method: 'POST',
      path: '/v1/staff',
      status: 200,
      requestId: mark,
    });
    const rows = (await staff.listAudit(200)).filter((r) => r.requestId === mark);
    expect(rows.map((r) => r.action)).toEqual(['Staff.grant', 'Checkout.refund']);
    expect(rows[1]).toMatchObject({
      actorKind: 'staff',
      actorUserId: who.userId,
      actorRole: 'finance',
      status: 200,
      detail: { params: { id: 'abc' }, body: { reason: 'duplicado', token: '[redacted]' } },
    });
    expect(rows[0]).toMatchObject({ actorKind: 'token', actorUserId: null });

    // Paging: nothing is older than the oldest row of this page.
    const older = await staff.listAudit(200, rows[1]!.at);
    expect(older.some((r) => r.requestId === mark)).toBe(false);
    await db.delete(staffAuditLog).where(eq(staffAuditLog.requestId, mark));
  });

  // SEC-29
  it('second factor: nothing is asked until it is confirmed, then every new session shows the code', async () => {
    const rui = await person();
    await staff.grant(token, rui.phone, 'support');
    const session = 'hash-of-session-1';
    expect(await staff.secondFactor(rui.userId, session)).toBe('off');
    expect(await staff.secondFactorGate(rui.userId, session)).toBe('pass');
    expect(await staff.secondFactorGate(rui.userId, session)).toBe('pass');

    const { secret, uri } = await staff.startSecondFactor(rui.userId, '+258840000001');
    expect(uri).toContain(`secret=${secret}`);
    expect(await staff.secondFactor(rui.userId, session)).toBe('pending');
    expect(await staff.secondFactorGate(rui.userId, session)).toBe('pass');
    // Starting again before confirming gives a new secret.
    const again = await staff.startSecondFactor(rui.userId, '+258840000001');
    expect(again.secret).not.toBe(secret);

    const t0 = new Date('2027-01-10T10:00:00Z');
    const code = (at: Date): string => codeFor(again.secret, stepAt(at.getTime()));
    await expect(staff.checkSecondFactor(rui.userId, session, '000000', t0)).rejects.toMatchObject({
      status: 403,
      response: { code: 'second_factor_wrong' },
    });
    expect(await staff.checkSecondFactor(rui.userId, session, code(t0), t0)).toBe('ok');
    expect(await staff.secondFactor(rui.userId, session)).toBe('ok');
    expect((await staff.list()).find((m) => m.userId === rui.userId)?.secondFactor).toBe(true);
    // Confirmed: it cannot be started over, and another session is not trusted.
    await expect(staff.startSecondFactor(rui.userId, 'x')).rejects.toMatchObject({ status: 409 });
    expect(await staff.secondFactorGate(rui.userId, 'hash-of-session-2')).toBe(
      'second_factor_required',
    );
    expect(await staff.secondFactorGate(rui.userId, null)).toBe('second_factor_required');
    // The same code does not work twice.
    await expect(
      staff.checkSecondFactor(rui.userId, 'hash-of-session-2', code(t0), t0),
    ).rejects.toMatchObject({ status: 403 });
    const t1 = new Date(t0.getTime() + 60_000);
    expect(await staff.checkSecondFactor(rui.userId, 'hash-of-session-2', code(t1), t1)).toBe('ok');
  });

  it('second factor: five wrong codes lock it; an admin can take it off, but not their own', async () => {
    const eva = await person();
    await staff.grant(token, eva.phone, 'finance');
    const { secret } = await staff.startSecondFactor(eva.userId, 'eva');
    const t0 = new Date('2027-01-11T10:00:00Z');
    await staff.checkSecondFactor(eva.userId, 's', codeFor(secret, stepAt(t0.getTime())), t0);
    const later = new Date(t0.getTime() + 120_000);
    for (let i = 0; i < 5; i++) {
      await expect(
        staff.checkSecondFactor(eva.userId, 's2', '000000', later),
      ).rejects.toMatchObject({ status: 403 });
    }
    // Locked: even the right code waits.
    await expect(
      staff.checkSecondFactor(eva.userId, 's2', codeFor(secret, stepAt(later.getTime())), later),
    ).rejects.toMatchObject({ status: 429, response: { code: 'second_factor_locked' } });
    const after = new Date(later.getTime() + 16 * 60_000);
    expect(
      await staff.checkSecondFactor(
        eva.userId,
        's2',
        codeFor(secret, stepAt(after.getTime())),
        after,
      ),
    ).toBe('ok');

    await expect(
      staff.resetSecondFactor({ kind: 'staff', userId: eva.userId, role: 'admin' }, eva.userId),
    ).rejects.toMatchObject({ status: 422 });
    await staff.resetSecondFactor(token, eva.userId);
    expect(await staff.secondFactor(eva.userId, 's2')).toBe('off');
    expect(secondFactorRequired({ STAFF_2FA: 'required' })).toBe(true);
    expect(secondFactorRequired({})).toBe(false);
  });
});
