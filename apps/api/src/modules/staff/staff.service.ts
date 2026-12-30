import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, count, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { appUser } from '../../db/schema/identity.js';
import {
  staffAuditLog,
  staffMember,
  staffSecondFactor,
  staffSessionCheck,
} from '../../db/schema/staff.js';
import { matchStep, newSecret, otpauthUri } from './totp.js';

/** SEC-29. `off`: none set up. `pending`: started, not confirmed. `needed`:
 *  this session has not shown the code. `ok`: it has. */
export type SecondFactorState = 'off' | 'pending' | 'needed' | 'ok';
/** A session that showed the code is trusted this long. */
export const SECOND_FACTOR_HOURS = 12;
const WRONG_CODES = 5;
const LOCK_MINUTES = 15;

/** `STAFF_2FA=required`: staff without an authenticator app cannot use ops routes. */
export function secondFactorRequired(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env['STAFF_2FA'] === 'required';
}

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
  secondFactor?: boolean;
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

  // ── Second factor (SEC-29) ──────────────────────────────────────

  async secondFactor(userId: string, tokenHash: string | null): Promise<SecondFactorState> {
    const [f] = await this.db
      .select({ confirmedAt: staffSecondFactor.confirmedAt })
      .from(staffSecondFactor)
      .where(eq(staffSecondFactor.userId, userId))
      .limit(1);
    if (!f) return 'off';
    if (f.confirmedAt === null) return 'pending';
    if (!tokenHash) return 'needed';
    const [ok] = await this.db
      .select({ h: staffSessionCheck.tokenHash })
      .from(staffSessionCheck)
      .where(
        and(
          eq(staffSessionCheck.tokenHash, tokenHash),
          eq(staffSessionCheck.userId, userId),
          gt(staffSessionCheck.verifiedUntil, new Date()),
        ),
      )
      .limit(1);
    return ok ? 'ok' : 'needed';
  }

  /** Whether this session may use ops routes, and if not, why. */
  async secondFactorGate(
    userId: string,
    tokenHash: string | null,
  ): Promise<'pass' | 'second_factor_required' | 'second_factor_setup'> {
    const state = await this.secondFactor(userId, tokenHash);
    if (state === 'ok') return 'pass';
    if (state === 'needed') return 'second_factor_required';
    return secondFactorRequired() ? 'second_factor_setup' : 'pass';
  }

  /**
   * Starts (or restarts) the set-up: a new secret, shown once. Nothing is
   * enforced until a code from the app confirms it.
   */
  async startSecondFactor(
    userId: string,
    account: string,
  ): Promise<{ secret: string; uri: string }> {
    const secret = newSecret();
    const [row] = await this.db
      .insert(staffSecondFactor)
      .values({ userId, secret })
      .onConflictDoUpdate({
        target: staffSecondFactor.userId,
        set: { secret, createdAt: new Date(), failed: 0, lockedUntil: null, lastStep: 0 },
        setWhere: isNull(staffSecondFactor.confirmedAt),
      })
      .returning({ userId: staffSecondFactor.userId });
    if (!row)
      throw new ConflictException({ message: 'A verificação em dois passos já está ligada.' });
    return { secret, uri: otpauthUri(secret, account) };
  }

  /**
   * A code from the app: confirms the set-up the first time, and from then on
   * opens this session for the ops routes. Five wrong codes lock it for 15 minutes.
   */
  async checkSecondFactor(
    userId: string,
    tokenHash: string,
    code: string,
    now = new Date(),
  ): Promise<SecondFactorState> {
    const [f] = await this.db
      .select()
      .from(staffSecondFactor)
      .where(eq(staffSecondFactor.userId, userId))
      .limit(1);
    if (!f)
      throw new ConflictException({ message: 'Ligue primeiro a verificação em dois passos.' });
    if (f.lockedUntil && f.lockedUntil > now) {
      throw new HttpException(
        {
          code: 'second_factor_locked',
          message: 'Demasiados códigos errados. Tente daqui a 15 minutos.',
        },
        429,
      );
    }
    const step = matchStep(f.secret, code, now.getTime());
    // A code is good once: the step must be newer than the last one accepted.
    const [used] =
      step === null
        ? []
        : await this.db
            .update(staffSecondFactor)
            .set({
              lastStep: step,
              failed: 0,
              lockedUntil: null,
              confirmedAt: f.confirmedAt ?? now,
            })
            .where(and(eq(staffSecondFactor.userId, userId), lt(staffSecondFactor.lastStep, step)))
            .returning({ userId: staffSecondFactor.userId });
    if (used && f.confirmedAt === null) this.log.warn(`second_factor_enabled user=${userId}`);
    if (!used) {
      const failed = f.failed + 1;
      await this.db
        .update(staffSecondFactor)
        .set(
          failed >= WRONG_CODES
            ? { failed: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) }
            : { failed },
        )
        .where(eq(staffSecondFactor.userId, userId));
      if (failed >= WRONG_CODES) this.log.warn(`second_factor_locked user=${userId}`);
      throw new ForbiddenException({ code: 'second_factor_wrong', message: 'Código errado.' });
    }
    const verifiedUntil = new Date(now.getTime() + SECOND_FACTOR_HOURS * 3_600_000);
    await this.db
      .insert(staffSessionCheck)
      .values({ tokenHash, userId, verifiedUntil })
      .onConflictDoUpdate({ target: staffSessionCheck.tokenHash, set: { userId, verifiedUntil } });
    // Old rows go as new ones come.
    await this.db.delete(staffSessionCheck).where(lt(staffSessionCheck.verifiedUntil, now));
    return 'ok';
  }

  /**
   * An admin takes someone's authenticator off (lost phone). Not one's own:
   * that would let a stolen session remove the very check that stops it.
   */
  async resetSecondFactor(actor: StaffActor, userId: string): Promise<void> {
    if (actor.kind === 'staff' && actor.userId === userId) {
      throw new UnprocessableEntityException({
        message: 'Não pode repor a sua própria verificação. Peça a outro administrador.',
      });
    }
    const gone = await this.db
      .delete(staffSecondFactor)
      .where(eq(staffSecondFactor.userId, userId))
      .returning({ userId: staffSecondFactor.userId });
    if (gone.length === 0) throw new NotFoundException({ message: 'Não encontrado.' });
    await this.db.delete(staffSessionCheck).where(eq(staffSessionCheck.userId, userId));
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
        secondFactorAt: staffSecondFactor.confirmedAt,
      })
      .from(staffMember)
      .innerJoin(appUser, eq(appUser.id, staffMember.userId))
      .leftJoin(staffSecondFactor, eq(staffSecondFactor.userId, staffMember.userId))
      .orderBy(staffMember.createdAt);
    return rows.map((r) => ({
      userId: r.userId,
      name: r.name,
      phone: r.phone,
      role: r.role as StaffRole,
      createdAt: r.createdAt.toISOString(),
      disabledAt: r.disabledAt?.toISOString() ?? null,
      secondFactor: r.secondFactorAt !== null,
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
