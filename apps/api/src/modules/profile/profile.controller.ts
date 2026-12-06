import { Body, Controller, Get, Headers, Patch } from '@nestjs/common';
import {
  AuthUserOut,
  ProfileOut,
  ProfileUpdate,
  ShopProfileOut,
  ShopProfileUpdate,
} from '@nhonga/shared';
import { Returns } from '../../common/returns.js';
import { ZodBody } from '../../common/zod-body.js';
import type { AuthUser } from '../auth/auth.service.js';
import {
  ProfileService,
  type ShopPatch,
  type ShopProfile,
  type UserPatch,
} from './profile.service.js';
import { RequireSession } from '../../common/access.guard.js';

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
}
