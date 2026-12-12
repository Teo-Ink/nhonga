import { Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { FounderStatusOut } from '@nhonga/shared';
import { RequireSession } from '../../common/access.guard.js';
import { Returns } from '../../common/returns.js';
import { FoundersService, type FounderStatus } from './founders.service.js';
import { SubscriptionsService, type SubPlanDto } from './subscriptions.service.js';

/**
 * Nhonga Pro plans (read only). A plan is bought from the wallet
 * (POST /wallet/pro, which needs a session). The old direct "subscribe"
 * endpoint took no session and settled without a payment in mock mode, so it
 * was removed before production (PRE-06).
 */
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(
    private readonly subscriptions: SubscriptionsService,
    private readonly founders: FoundersService,
  ) {}

  @Get('plans')
  plans(@Headers('accept-language') lang?: string): SubPlanDto[] {
    return this.subscriptions.listPlans(lang?.toLowerCase().startsWith('en') ? 'en' : 'pt');
  }

  /** "Loja fundadora" (GROW-09): places left, and the caller's own state. */
  @Returns(FounderStatusOut)
  @Get('founders')
  foundersStatus(@Headers('authorization') authz?: string): Promise<FounderStatus> {
    return this.founders.status(bearer(authz));
  }

  /** Take a "Loja fundadora" place: three months of Pro Loja, free. */
  @Returns(FounderStatusOut)
  @RequireSession()
  @Post('founders/claim')
  @HttpCode(200)
  claimFounder(@Headers('authorization') authz?: string): Promise<FounderStatus> {
    return this.founders.claim(bearer(authz));
  }
}

function bearer(authz?: string): string | null {
  return authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
}
