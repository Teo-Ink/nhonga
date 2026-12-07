import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, count, desc, eq, isNull, lt } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { appUser } from '../../db/schema/identity.js';
import { staffAuditLog, staffMember } from '../../db/schema/staff.js';

export const STAFF_ROLES = ['admin', 'support', 'finance'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Who is behind a call to an ops route. */
export type StaffActor =
  | { readonly kind: 'staff'; readonly userId: string; readonly role: StaffRole }
  /** The bootstrap token: only while nobody is an admin yet. */
  | { readonly kind: 'token' };

export interface StaffView {
  userId: string;
  name: string | null;
  phone: string | null;
  role: StaffRole;
  createdAt: string;
  disabledAt: string | null;
}

export interface AuditEntry {
  actor: StaffActor;
  action: string;
  method: string;
  path: string;
  status: number;
  ip?: string | undefined;
  requestId?: string | undefined;
  detail?: unknown;
}

export interface AuditView {
  id: string;
  at: string;
  actorKind: string;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  method: string;
  path: string;
  status: number;
  ip: string | null;
  requestId: string | null;
  detail: unknown;
}

const DETAIL_LIMIT = 2000;
/** Keys whose values never belong in a log, whatever route they came from. */
const SECRET_KEY = /pass|token|secret|otp|authorization|^code$|^pin$/i;

/** Bounded, secret-free copy of a call's parameters for the audit log. */
export function auditDetail(input: unknown): unknown {
  const scrub = (v: unknown, depth: number): unknown => {
    if (v === null || typeof v !== 'object') return typeof v === 'string' ? v.slice(0, 500) : v;
    if (depth > 3) return '[…]';
    if (Array.isArray(v)) return v.slice(0, 20).map((x) => scrub(x, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      out[k] = SECRET_KEY.test(k) ? '[redacted]' : scrub(x, depth + 1);
    }
    return out;
  };
  const clean = scrub(input, 0);
  const text = JSON.stringify(clean) ?? 'null';
  return text.length <= DETAIL_LIMIT ? clean : { truncated: text.slice(0, DETAIL_LIMIT) };
}

function e164(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 9) d = `258${d}`;
  return /^2588[2-7]\d{7}$/.test(d) ? `+${d}` : null;
}

/**
 * Staff accounts and their audit log (SEC-02).
 *
 * Access to the ops routes belongs to a person: an ordinary account, signed in
 * with the code sent to its phone, that an admin has made staff. What each
 * staff member does on those routes is written down, and taking access away
 * from one person does not touch anyone else.
 */
@Injectable()
export class StaffService {
  private readonly log = new Logger('Staff');

  constructor(@Inject(DB) private readonly db: Db) {}

  /** The active staff role of an account, or null. */
  async roleOf(userId: string): Promise<StaffRole | null> {
    const [row] = await this.db
      .select({ role: staffMember.role })
      .from(staffMember)
      .where(and(eq(staffMember.userId, userId), isNull(staffMember.disabledAt)))
      .limit(1);
    return (row?.role as StaffRole | undefined) ?? null;
  }

  /**
   * Whether at least one admin exists. The shared token is only a way in
   * while this is false: creating the first admin retires it.
   */
  async hasActiveAdmin(): Promise<boolean> {
    const [row] = await this.db
      .select({ n: count() })
      .from(staffMember)
      .where(and(eq(staffMember.role, 'admin'), isNull(staffMember.disabledAt)));
    return (row?.n ?? 0) > 0;
  }

  async list(): Promise<StaffView[]> {
    const rows = await this.db
      .select({
        userId: staffMember.userId,
        name: appUser.displayName,
        phone: appUser.phoneE164,
        role: staffMember.role,
        createdAt: staffMember.createdAt,
        disabledAt: staffMember.disabledAt,
      })
      .from(staffMember)
      .innerJoin(appUser, eq(appUser.id, staffMember.userId))
      .orderBy(staffMember.createdAt);
    return rows.map((r) => ({
      userId: r.userId,
      name: r.name,
      phone: r.phone,
      role: r.role as StaffRole,
      createdAt: r.createdAt.toISOString(),
      disabledAt: r.disabledAt?.toISOString() ?? null,
    }));
  }

  /**
   * Makes the account with this number staff, or changes its role. The person
   * must already have signed in once: staff access is added to an account, it
   * does not create one.
   */
  async grant(actor: StaffActor, phone: string, role: StaffRole): Promise<StaffView> {
    const number = e164(phone);
    if (!number) {
      throw new UnprocessableEntityException({
        message: 'Indique um número de telemóvel moçambicano válido.',
      });
    }
    const [user] = await this.db
      .select({ id: appUser.id })
      .from(appUser)
      .where(and(eq(appUser.phoneE164, number), isNull(appUser.deletedAt)))
      .limit(1);
    if (!user) {
      throw new NotFoundException({
        message: 'Não há conta com esse número. A pessoa tem de iniciar sessão uma vez primeiro.',
      });
    }
    if (actor.kind === 'staff' && actor.userId === user.id && role !== 'admin') {
      await this.assertNotLastAdmin(user.id);
    }
    await this.db
      .insert(staffMember)
      .values({
        userId: user.id,
        role,
        createdBy: actor.kind === 'staff' ? actor.userId : null,
      })
      .onConflictDoUpdate({
        target: staffMember.userId,
        set: { role, disabledAt: null },
      });
    const view = (await this.list()).find((s) => s.userId === user.id);
    if (!view) throw new NotFoundException({ message: 'Não encontrado.' });
    return view;
  }

  /** Takes staff access away. The row stays so the audit log keeps its names. */
  async revoke(userId: string): Promise<void> {
    const role = await this.roleOf(userId);
    if (!role) throw new NotFoundException({ message: 'Essa pessoa não faz parte da equipa.' });
    if (role === 'admin') await this.assertNotLastAdmin(userId);
    await this.db
      .update(staffMember)
      .set({ disabledAt: new Date() })
      .where(eq(staffMember.userId, userId));
  }

  /** Without an admin the only way back in would be the shared token. */
  private async assertNotLastAdmin(userId: string): Promise<void> {
    const admins = await this.db
      .select({ userId: staffMember.userId })
      .from(staffMember)
      .where(and(eq(staffMember.role, 'admin'), isNull(staffMember.disabledAt)));
    if (admins.length === 1 && admins[0]!.userId === userId) {
      throw new ConflictException({
        message: 'É o único administrador. Dê o papel de administrador a outra pessoa primeiro.',
      });
    }
  }

  /** Writes one audit row. A failure here is logged loudly, never thrown: the
   *  call it describes has already been answered. */
  async audit(entry: AuditEntry): Promise<void> {
    try {
      await this.db.insert(staffAuditLog).values({
        id: randomUUID(),
        actorKind: entry.actor.kind,
        actorUserId: entry.actor.kind === 'staff' ? entry.actor.userId : null,
        actorRole: entry.actor.kind === 'staff' ? entry.actor.role : null,
        action: entry.action,
        method: entry.method,
        path: entry.path.slice(0, 500),
        status: entry.status,
        ip: entry.ip ?? null,
        requestId: entry.requestId ?? null,
        detail: auditDetail(entry.detail),
      });
    } catch (e) {
      this.log.error(
        `Audit row not written for ${entry.action} (${entry.method} ${entry.path}): ${(e as Error).message}`,
      );
    }
  }

  /** Newest first; `before` is the `at` of the last row of the previous page. */
  async listAudit(limit = 50, before?: string): Promise<AuditView[]> {
    const size = Math.min(Math.max(Math.trunc(limit) || 50, 1), 200);
    const cursor = before ? new Date(before) : null;
    const rows = await this.db
      .select()
      .from(staffAuditLog)
      .where(cursor && !Number.isNaN(cursor.getTime()) ? lt(staffAuditLog.at, cursor) : undefined)
      .orderBy(desc(staffAuditLog.at))
      .limit(size);
    return rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      actorKind: r.actorKind,
      actorUserId: r.actorUserId,
      actorRole: r.actorRole,
      action: r.action,
      method: r.method,
      path: r.path,
      status: r.status,
      ip: r.ip,
      requestId: r.requestId,
      detail: r.detail,
    }));
  }
}
