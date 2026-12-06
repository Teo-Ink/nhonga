import { Controller, Get, Headers } from '@nestjs/common';
import { PromotionsService, type PlanDto, type ReceiptDto } from './promotions.service.js';
import { ADMIN_HEADER, assertAdmin } from '../../common/admin.js';
import { AdminOnly } from '../../common/access.guard.js';

/**
 * Paid visibility (E). A promotion is bought from the wallet
 * (`POST /wallet/boost`), which needs a session and a balance; there is no
 * purchase route here.
 */
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get('plans')
  plans(@Headers('accept-language') lang?: string): Promise<PlanDto[]> {
    return this.promotions.listPlans(lang?.toLowerCase().startsWith('en') ? 'en' : 'pt');
  }

  /** Ops/admin-lite: active promotions (E4). */
  @AdminOnly()
  @Get('admin/active')
  active(@Headers(ADMIN_HEADER) adminToken?: string): Promise<ReceiptDto[]> {
    assertAdmin(adminToken);
    return this.promotions.listActive();
  }
}
