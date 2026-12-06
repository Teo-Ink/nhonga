import { Controller, Get, Headers } from '@nestjs/common';
import { SubscriptionsService, type SubPlanDto } from './subscriptions.service.js';

/**
 * Nhonga Pro plans (read only). A plan is bought from the wallet
 * (POST /wallet/pro, which needs a session). The old direct "subscribe"
 * endpoint took no session and settled without a payment in mock mode, so it
 * was removed before production (PRE-06).
 */
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Get('plans')
  plans(@Headers('accept-language') lang?: string): SubPlanDto[] {
    return this.subscriptions.listPlans(lang?.toLowerCase().startsWith('en') ? 'en' : 'pt');
  }
}
