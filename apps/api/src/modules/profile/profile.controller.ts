import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AuthUserOut,
  ProfileOut,
  ProfileUpdate,
  ShopProfileOut,
  ShopProfileUpdate,
  ShopStatusOut,
  ShopSuspend,
  VerificationDecision,
  VerificationListOut,
} from '@nhonga/shared';
import { Returns } from '../../common/returns.js';
import { ZodBody } from '../../common/zod-body.js';
import type { AuthUser } from '../auth/auth.service.js';
import {
  ProfileService,
  type ShopPatch,
  type ShopProfile,
  type UserPatch,
  type VerificationRequest,
} from './profile.service.js';
import type { VerificationView } from './verification.js';
import { AdminOnly, RequireSession, staffActor } from '../../common/access.guard.js';

function bearer(authz?: string): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(authz ?? '');
  return m ? m[1]!.trim() : null;
}

/** The signed-in person's own details, and their shop's when they sell. */
@Controller('profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Returns(ProfileOut)
  @RequireSession()
  @Get()
  get(
    @Headers('authorization') authz?: string,
  ): Promise<{ user: AuthUser; shop: ShopProfile | null }> {
    return this.profile.get(bearer(authz));
  }

  @Returns(AuthUserOut)
  @RequireSession()
  @Patch('me')
  updateMe(
    @Body(new ZodBody(ProfileUpdate)) body: UserPatch,
    @Headers('authorization') authz?: string,
  ): Promise<AuthUser> {
    return this.profile.updateUser(bearer(authz), body);
  }

  @Returns(ShopProfileOut)
  @RequireSession()
  @Patch('shop')
  updateShop(
    @Body(new ZodBody(ShopProfileUpdate)) body: ShopPatch,
    @Headers('authorization') authz?: string,
  ): Promise<ShopProfile> {
    return this.profile.updateShop(bearer(authz), body);
  }

  /** The seller asks for the "Vendedor verificado" selo (GROW-02). */
  @Returns(ShopProfileOut)
  @RequireSession()
  @Post('shop/verification')
  @HttpCode(200)
  requestVerification(@Headers('authorization') authz?: string): Promise<ShopProfile> {
    return this.profile.requestVerification(bearer(authz));
  }

  /** Team: shops waiting for the verified selo, oldest request first. */
  @Returns(VerificationListOut)
  @AdminOnly('support')
  @Get('admin/verification')
  async verificationRequests(): Promise<{ items: VerificationRequest[] }> {
    return { items: await this.profile.verificationRequests() };
  }

  /** Team: approve a shop, or decline it with the reason the seller will read. */
  @AdminOnly('support')
  @Post('admin/verification/:slug')
  @HttpCode(200)
  decideVerification(
    @Param('slug') slug: string,
    @Body(new ZodBody(VerificationDecision)) body: { approve: boolean; reason?: string },
    @Req() req: Request,
  ): Promise<{ slug: string; verification: VerificationView }> {
    if (!/^[a-z0-9-]{1,80}$/.test(slug))
      throw new NotFoundException({ message: 'Não encontrado.' });
    const actor = staffActor(req);
    return this.profile.decideVerification(
      actor?.kind === 'staff' ? actor.userId : null,
      slug,
      body.approve,
      body.reason,
    );
  }

  /** Team: takes a seller off Nhonga: shop, listings and account (AUD-62). */
  @Returns(ShopStatusOut)
  @AdminOnly('support')
  @Post('admin/shops/:slug/suspend')
  @HttpCode(200)
  suspendShop(
    @Param('slug') slug: string,
    @Body(new ZodBody(ShopSuspend)) body: { reason: string },
  ): Promise<{ slug: string; status: string }> {
    return this.profile.suspendShop(slug, body.reason);
  }

  /** Team: undoes a suspension. */
  @Returns(ShopStatusOut)
  @AdminOnly('support')
  @Post('admin/shops/:slug/restore')
  @HttpCode(200)
  restoreShop(@Param('slug') slug: string): Promise<{ slug: string; status: string }> {
    return this.profile.restoreShop(slug);
  }
}
