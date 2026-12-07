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
} from '@nhonga/shared';
import { AdminOnly, RequireSession, staffActor } from '../../common/access.guard.js';
import { Returns } from '../../common/returns.js';
import { ZodBody } from '../../common/zod-body.js';
import { AuthService } from '../auth/auth.service.js';
import { type AuditView, type StaffRole, StaffService, type StaffView } from './staff.service.js';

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
  async me(@Headers('authorization') authz?: string): Promise<{ role: StaffRole }> {
    const token = authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
    const role = await this.staff.roleOf(await this.auth.requireUserId(token));
    if (!role) throw new NotFoundException({ message: 'Não encontrado.' });
    return { role };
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
