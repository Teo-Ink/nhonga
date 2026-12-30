import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  StaffAuditOut,
  StaffGrant,
  StaffListOut,
  StaffMeOut,
  StaffMemberOut,
  StaffSecondFactorCode,
  StaffSecondFactorOut,
  StaffSecondFactorStartOut,
} from '@nhonga/shared';
import { AdminOnly, RequireSession, staffActor } from '../../common/access.guard.js';
import { Returns } from '../../common/returns.js';
import { ZodBody } from '../../common/zod-body.js';
import { hashSessionToken } from '../auth/auth-crypto.js';
import { AuthService } from '../auth/auth.service.js';
import {
  type AuditView,
  type SecondFactorState,
  secondFactorRequired,
  type StaffRole,
  StaffService,
  type StaffView,
} from './staff.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Who is staff, and what staff have done (SEC-02). Admins only, except
 * `GET /staff/me`, which tells a signed-in staff member their own role so the
 * console knows what to show.
 */
@Controller('staff')
export class StaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly auth: AuthService,
  ) {}

  /** The caller's own staff role; 404 for everyone who is not staff. */
  @Returns(StaffMeOut)
  @RequireSession()
  @Get('me')
  async me(@Headers('authorization') authz?: string): Promise<{
    role: StaffRole;
    secondFactor: SecondFactorState;
    secondFactorRequired: boolean;
  }> {
    const { userId, role, tokenHash } = await this.member(authz);
    return {
      role,
      secondFactor: await this.staff.secondFactor(userId, tokenHash),
      secondFactorRequired: secondFactorRequired(),
    };
  }

  /** The signed-in staff member; 404 for everyone else. */
  private async member(
    authz: string | undefined,
  ): Promise<{ userId: string; role: StaffRole; tokenHash: string; token: string }> {
    const token = authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
    const userId = await this.auth.requireUserId(token);
    const role = await this.staff.roleOf(userId);
    if (!role || !token) throw new NotFoundException({ message: 'Não encontrado.' });
    return { userId, role, token, tokenHash: hashSessionToken(token) };
  }

  /**
   * SEC-29: start setting up the authenticator app. The secret is shown this
   * once; nothing is asked of the session until a code confirms it.
   */
  @Returns(StaffSecondFactorStartOut)
  @RequireSession()
  @Post('second-factor/start')
  @HttpCode(200)
  async startSecondFactor(
    @Headers('authorization') authz?: string,
  ): Promise<{ secret: string; uri: string }> {
    const { userId, token } = await this.member(authz);
    const me = await this.auth.me(token);
    return this.staff.startSecondFactor(userId, me.phoneE164 ?? me.displayName ?? 'equipa');
  }

  /** A code from the app: confirms the set-up, or opens this session. */
  @Returns(StaffSecondFactorOut)
  @RequireSession()
  @Post('second-factor/check')
  @HttpCode(200)
  async checkSecondFactor(
    @Body(new ZodBody(StaffSecondFactorCode)) body: { code: string },
    @Headers('authorization') authz?: string,
  ): Promise<{ secondFactor: SecondFactorState }> {
    const { userId, tokenHash } = await this.member(authz);
    return { secondFactor: await this.staff.checkSecondFactor(userId, tokenHash, body.code) };
  }

  /** An admin takes a colleague's authenticator off, after a lost phone. */
  @AdminOnly()
  @Delete(':userId/second-factor')
  @HttpCode(204)
  async resetSecondFactor(@Param('userId') userId: string, @Req() req: Request): Promise<void> {
    if (!UUID.test(userId)) throw new NotFoundException({ message: 'Não encontrado.' });
    await this.staff.resetSecondFactor(staffActor(req)!, userId);
  }

  @Returns(StaffListOut)
  @AdminOnly()
  @Get()
  async list(): Promise<{ items: StaffView[] }> {
    return { items: await this.staff.list() };
  }

  /** What staff did on the ops routes, newest first. */
  @Returns(StaffAuditOut)
  @AdminOnly()
  @Get('audit')
  async audit(
    @Query('limit') limit?: string,
    @Query('before') before?: string,
  ): Promise<{ items: AuditView[] }> {
    return { items: await this.staff.listAudit(Number(limit) || 50, before) };
  }

  /** Make the account with this number staff, or change its role. */
  @Returns(StaffMemberOut)
  @AdminOnly()
  @Post()
  @HttpCode(200)
  grant(
    @Body(new ZodBody(StaffGrant)) body: { phone: string; role: StaffRole },
    @Req() req: Request,
  ): Promise<StaffView> {
    return this.staff.grant(staffActor(req)!, body.phone, body.role);
  }

  /** Take staff access away from an account. */
  @AdminOnly()
  @Delete(':userId')
  @HttpCode(204)
  async revoke(@Param('userId') userId: string): Promise<void> {
    if (!UUID.test(userId)) throw new NotFoundException({ message: 'Não encontrado.' });
    await this.staff.revoke(userId);
  }
}
