import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from '../modules/auth/auth.service.js';
import { ADMIN_HEADER, assertAdmin } from './admin.js';

const REQUIRE_SESSION = 'access:require-session';
const ADMIN_ONLY = 'access:admin-only';

/** The route needs a signed-in person. Without a valid session the answer is 401. */
export const RequireSession = (): MethodDecorator => SetMetadata(REQUIRE_SESSION, true);
/** Ops route. Without the admin token the answer is 404, as if it did not exist. */
export const AdminOnly = (): MethodDecorator => SetMetadata(ADMIN_ONLY, true);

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
 * is expired, revoked or made up. Before this, some routes answered an
 * anonymous or invalid request with an empty 200, which made an expired
 * session look like an empty account.
 *
 * Handlers keep their own checks (ownership, roles); this guard only settles
 * that a session or the admin token is there at all.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const req = context.switchToHttp().getRequest<Request>();

    if (this.reflector.get<boolean>(ADMIN_ONLY, handler)) {
      const token = req.headers[ADMIN_HEADER];
      assertAdmin(typeof token === 'string' ? token : undefined);
      return true;
    }

    if (this.reflector.get<boolean>(REQUIRE_SESSION, handler)) {
      try {
        await this.auth.requireUserId(bearer(req.headers.authorization));
      } catch {
        throw new UnauthorizedException({ message: 'Inicie sessão para continuar.' });
      }
    }
    return true;
  }
}
