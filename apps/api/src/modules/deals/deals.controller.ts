import { Body, Controller, Get, Headers, HttpCode, Ip, Param, Post, Query } from '@nestjs/common';
import { AiTopIn, OfferRespond, OffersCreate } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { RequireSession } from '../../common/access.guard.js';
import type { Lang } from '../catalog/catalog.types.js';
import {
  DealsService,
  type AiStatus,
  type AiTopResult,
  type IncomingOffer,
  type OfferView,
} from './deals.service.js';

function bearer(authz: string | undefined): string | null {
  return authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
}

const langOf = (h: string | undefined): Lang => (h?.toLowerCase().startsWith('en') ? 'en' : 'pt');

/** AI-08: the Modo IA top 5, its appearance limit and price offers. */
@Controller('deals')
export class DealsController {
  constructor(private readonly deals: DealsService) {}

  /** The best five listings for a sentence such as "casa em Bilene até 3000". */
  @Post('ai-top')
  @HttpCode(200)
  aiTop(
    @Body(new ZodBody(AiTopIn)) body: { text: string },
    @Ip() ip: string,
    @Headers('authorization') authz?: string,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<AiTopResult> {
    return this.deals.aiTop(body.text, { token: bearer(authz), ip }, langOf(acceptLanguage));
  }

  @RequireSession()
  @Get('ai-status')
  aiStatus(@Headers('authorization') authz?: string): Promise<AiStatus> {
    return this.deals.aiStatus(bearer(authz));
  }

  /** One offer per listing; several when sent from the Modo IA top. */
  @RequireSession()
  @Post('offers')
  @HttpCode(200)
  async create(
    @Body(new ZodBody(OffersCreate))
    body: { items: Array<{ productId: string; offerCents: number; note?: string }> },
    @Headers('authorization') authz?: string,
  ): Promise<{ results: Awaited<ReturnType<DealsService['createOffers']>> }> {
    return { results: await this.deals.createOffers(bearer(authz), body.items) };
  }

  /** The caller's latest offer on one listing (null when none or signed out). */
  @Get('offers/mine')
  async mine(
    @Query('product') productRef: string | undefined,
    @Headers('authorization') authz?: string,
  ): Promise<{ offer: OfferView | null }> {
    if (!productRef) return { offer: null };
    return { offer: await this.deals.myOffer(bearer(authz), productRef.slice(0, 160)) };
  }

  /** Offers on the caller's shop. */
  @RequireSession()
  @Get('offers/incoming')
  async incoming(@Headers('authorization') authz?: string): Promise<{ items: IncomingOffer[] }> {
    return { items: await this.deals.incoming(bearer(authz)) };
  }

  @RequireSession()
  @Post('offers/:id/respond')
  @HttpCode(200)
  respond(
    @Param('id') id: string,
    @Body(new ZodBody(OfferRespond))
    body: { action: 'accept' | 'decline' | 'counter'; counterCents?: number },
    @Headers('authorization') authz?: string,
  ): Promise<OfferView> {
    return this.deals.respond(bearer(authz), id, body.action, body.counterCents);
  }
}
