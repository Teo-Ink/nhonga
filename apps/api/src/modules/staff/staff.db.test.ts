import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { staffAuditLog, staffMember } from '../../db/schema/staff.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { freshPhone, signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import { type StaffActor, StaffService, auditDetail } from './staff.service.js';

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
});
