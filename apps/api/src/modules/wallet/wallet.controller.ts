import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
} from '@nestjs/common';
import {
  WalletService,
  type BoostPlanDto,
  type BoostResult,
  type WalletPackage,
  type WalletView,
} from './wallet.service.js';
import {
  WalletBoost,
  WalletPro,
  WalletAiVisibility,
  WalletPurchase,
  WalletTopup,
} from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { WalletOut } from '@nhonga/shared';
import { Returns } from '../../common/returns.js';
import { RequireSession } from '../../common/access.guard.js';

function bearer(authz: string | undefined): string | null {
  return authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
}

// Seller wallet: balance (MZN) + loyalty points, with demo top-ups and prepaid
// packages. All reads/writes are scoped to the caller's own shop.
@Controller('wallet')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  /** Promotion plans a seller can buy (Destaque/Turbo with balance, Subir with points). */
  @Get('plans')
  plans(@Headers('accept-language') lang?: string): Promise<BoostPlanDto[]> {
    return this.wallet.boostPlans(lang?.toLowerCase().startsWith('en') ? 'en' : 'pt');
  }

  @Returns(WalletOut)
  @RequireSession()
  @Post('pro')
  @HttpCode(200)
  subscribePro(
    @Body(new ZodBody(WalletPro))
    body: { planCode?: unknown; months?: unknown; immediateStart?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<WalletView> {
    const planCode = typeof body?.planCode === 'string' ? body.planCode : 'pro_loja';
    const months = typeof body?.months === 'number' ? body.months : 1;
    requireImmediateStart(body?.immediateStart);
    return this.wallet.subscribePro(bearer(authz), planCode, months, true);
  }

  /** Visibilidade IA (AI-08): unlimited appearances in the Modo IA top 5. */
  @Returns(WalletOut)
  @RequireSession()
  @Post('ai-visibility')
  @HttpCode(200)
  buyAiVisibility(
    @Body(new ZodBody(WalletAiVisibility)) body: { months?: unknown; immediateStart?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<WalletView> {
    const months = typeof body?.months === 'number' ? body.months : 1;
    requireImmediateStart(body?.immediateStart);
    return this.wallet.buyAiVisibility(bearer(authz), months, true);
  }

  @RequireSession()
  @Post('boost')
  @HttpCode(200)
  boost(
    @Body(new ZodBody(WalletBoost))
    body: { productId?: unknown; planCode?: unknown; immediateStart?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<BoostResult> {
    const productId = typeof body.productId === 'string' ? body.productId : '';
    const planCode = typeof body.planCode === 'string' ? body.planCode : '';
    requireImmediateStart(body.immediateStart);
    return this.wallet.boost(bearer(authz), productId, planCode, true);
  }

  @Returns(WalletOut)
  @RequireSession()
  @Get()
  get(@Headers('authorization') authz?: string): Promise<WalletView> {
    return this.wallet.get(bearer(authz));
  }

  @Get('packages')
  packages(): readonly WalletPackage[] {
    return this.wallet.packages();
  }

  @Returns(WalletOut)
  @RequireSession()
  @Post('topup')
  @HttpCode(200)
  topup(
    @Body(new ZodBody(WalletTopup)) body: { amountCents?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<WalletView> {
    const amount =
      typeof body.amountCents === 'number' ? body.amountCents : Number(body.amountCents);
    return this.wallet.topup(bearer(authz), amount);
  }

  @Returns(WalletOut)
  @RequireSession()
  @Post('purchase')
  @HttpCode(200)
  purchase(
    @Body(new ZodBody(WalletPurchase)) body: { packageId?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<WalletView> {
    const id = typeof body.packageId === 'string' ? body.packageId : '';
    return this.wallet.purchase(bearer(authz), id);
  }
}

/**
 * A paid service starts the moment it is bought, which ends the 7-day
 * cooling-off period (Lei 3/2017, artigo 46). The buyer has to ask for that in
 * so many words, so the screens send `immediateStart: true` from a ticked box.
 */
function requireImmediateStart(value: unknown): void {
  if (value !== true) {
    throw new BadRequestException(
      'Confirme que quer que o serviço comece de imediato. Depois de ativado deixa de poder cancelar.',
    );
  }
}
