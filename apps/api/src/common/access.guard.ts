import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { hashSessionToken } from '../modules/auth/auth-crypto.js';
import { AuthService } from '../modules/auth/auth.service.js';
import { type StaffActor, type StaffRole, StaffService } from '../modules/staff/staff.service.js';
import { ADMIN_HEADER, isAdminToken } from './admin.js';
import { currentRequestId } from './request-context.js';

const REQUIRE_SESSION = 'access:require-session';
/** Metadata keys, exported for the OpenAPI builder. */
export const STAFF_ONLY = 'access:staff-only';
export const STAFF_OR_SESSION = 'access:staff-or-session';

/** The route needs a signed-in person. Without a valid session the answer is 401. */
export const RequireSession = (): MethodDecorator => SetMetadata(REQUIRE_SESSION, true);

/**
 * Ops route (SEC-02): a signed-in staff member with one of these roles, or an
 * admin, who may do everything. With no roles named, admins only. Anyone else
 * gets 404, as if the route did not exist.
 */
export const AdminOnly = (...roles: StaffRole[]): MethodDecorator => SetMetadata(STAFF_ONLY, roles);

/**
 * Staff with one of these roles (or an admin) may use the route on anyone's
 * behalf; any other signed-in person may use it for their own things, which
 * the handler checks. No session: 401.
 */
export const StaffOrSession = (...roles: StaffRole[]): MethodDecorator =>
  SetMetadata(STAFF_OR_SESSION, roles);

/** The staff member (or bootstrap token) behind this request, if any. */
export function staffActor(req: Request): StaffActor | undefined {
  return (req as Request & { staffActor?: StaffActor }).staffActor;
}

function bearer(authz: string | undefined): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(authz ?? '');
  return m ? m[1]!.trim() : null;
}

/**
 * Who may call a route is decided here, before the body is validated
 * (API-01, API-02). Guards run ahead of pipes, so someone without access never
 * sees a validation message naming the fields a route expects.
 *
 * One answer for "not signed in": 401, whether no token was sent or the token
 * is expired, revoked or made up.
 *
 * Ops routes belong to people (SEC-02). A staff member signs in like anyone
 * else and is recognised by their account; every ops call that is let in is
 * written to the staff audit log with who made it and how it ended. The shared
 * `x-admin-token` is only a way in while no admin exists yet: creating the
 * first admin retires it, with no deploy and no secret to rotate.
 *
 * Handlers keep their own checks (ownership); this guard settles that a
 * session, a staff role or the bootstrap token is there at all.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  private readonly log = new Logger('Access');

  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly staff: StaffService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();

    const staffOnly = this.reflector.get<StaffRole[] | undefined>(STAFF_ONLY, handler);
    if (staffOnly) {
      const actor = await this.actor(req, staffOnly, true);
      if (!actor) throw new NotFoundException({ message: 'Não encontrado.' });
      this.record(context, actor);
      return true;
    }

    const staffOrSession = this.reflector.get<StaffRole[] | undefined>(STAFF_OR_SESSION, handler);
    if (staffOrSession) {
      const actor = await this.actor(req, staffOrSession);
      if (actor) {
        this.record(context, actor);
        return true;
      }
      await this.session(req);
      return true;
    }

    if (this.reflector.get<boolean>(REQUIRE_SESSION, handler)) await this.session(req);
    return true;
  }

  private async session(req: Request): Promise<string> {
    try {
      return await this.auth.requireUserId(bearer(req.headers.authorization));
    } catch {
      throw new UnauthorizedException({ message: 'Inicie sessão para continuar.' });
    }
  }

  /** The staff member or bootstrap token allowed on a route with these roles. */
  private async actor(
    req: Request,
    roles: readonly StaffRole[],
    /** On a staff-only route a missing second factor is said out loud (403), so
     *  the console can ask for the code; elsewhere the caller is just a person. */
    strict = false,
  ): Promise<StaffActor | null> {
    const token = bearer(req.headers.authorization);
    if (token) {
      let userId: string | null = null;
      try {
        userId = await this.auth.requireUserId(token);
      } catch {
        userId = null;
      }
      const role = userId ? await this.staff.roleOf(userId) : null;
      if (userId && role && (role === 'admin' || roles.includes(role))) {
        // SEC-29: with an authenticator app set up, the session must have shown its code.
        const gate = await this.staff.secondFactorGate(userId, hashSessionToken(token));
        if (gate === 'pass') return { kind: 'staff', userId, role };
        if (strict) {
          throw new ForbiddenException({
            code: gate,
            message:
              gate === 'second_factor_required'
                ? 'Escreva o código da sua aplicação de autenticação.'
                : 'Ligue a verificação em dois passos para usar o painel.',
          });
        }
        return null;
      }
    }
    const shared = req.headers[ADMIN_HEADER];
    if (isAdminToken(typeof shared === 'string' ? shared : undefined)) {
      if (!(await this.staff.hasActiveAdmin())) return { kind: 'token' };
      this.log.warn(
        `The shared admin token was presented on ${req.method} ${req.path} and refused: an admin account exists.`,
      );
    }
    return null;
  }

  /** Remembers the actor for the handler and writes the audit row once the
   *  answer has gone out, so the row carries how the call ended. */
  private record(context: ExecutionContext, actor: StaffActor): void {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    (req as Request & { staffActor?: StaffActor }).staffActor = actor;
    const action = `${context.getClass().name.replace(/Controller$/, '')}.${context.getHandler().name}`;
    const requestId = currentRequestId();
    res.once('finish', () => {
      void this.staff.audit({
        actor,
        action,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        ip: req.ip,
        requestId,
        detail: { params: req.params, query: req.query, body: req.body as unknown },
      });
    });
  }
}
