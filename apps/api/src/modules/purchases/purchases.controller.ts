import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  PurchaseAnswer,
  PurchaseReturnSent,
  PurchaseCode,
  PurchaseCreate,
  PurchaseDecision,
  PurchaseDispute,
  PurchaseReceive,
  PurchaseShip,
  PurchaseSwitch,
  PurchaseSwitchAll,
} from '@nhonga/shared';
import { AdminOnly, RequireSession, staffActor } from '../../common/access.guard.js';
import { ZodBody } from '../../common/zod-body.js';
import type { DisputeReason } from './purchase-rules.js';
import {
  type DisputeView,
  type ListingOffer,
  type ProtectionInfo,
  PurchasesService,
  type PurchaseView,
  type ReceiveView,
} from './purchases.service.js';

function bearer(authz: string | undefined): string | null {
  return authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
}

/** Private pictures: never kept by a shared cache. */
function sendPhoto(res: Response, p: { contentType: string; bytes: Buffer }): void {
  res.set({
    'content-type': p.contentType,
    'cache-control': 'private, max-age=300',
    'x-content-type-options': 'nosniff',
  });
  res.end(p.bytes);
}

/** BUY-01: Compra Protegida. Off unless PROTECTED_PURCHASE=simulated. */
@Controller('purchases')
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  /** What the safety and help pages may promise; null when it is off. */
  @Get('info')
  info(): { info: ProtectionInfo | null } {
    return { info: this.purchases.info() };
  }

  /** What the listing page shows; null when it is off. */
  @Get('offer')
  async offer(
    @Query('product') ref: string | undefined,
    @Headers('authorization') authz?: string,
  ): Promise<{ offer: ListingOffer | null }> {
    return { offer: ref ? await this.purchases.offer(bearer(authz), ref.slice(0, 200)) : null };
  }

  @RequireSession()
  @Post('switch')
  @HttpCode(200)
  setEnabled(
    @Body(new ZodBody(PurchaseSwitch)) body: Parameters<PurchasesService['setEnabled']>[1],
    @Headers('authorization') authz?: string,
  ): Promise<{ enabled: boolean }> {
    return this.purchases.setEnabled(bearer(authz), body);
  }

  @RequireSession()
  @Post('switch-all')
  @HttpCode(200)
  setEnabledAll(
    @Body(new ZodBody(PurchaseSwitchAll)) body: Parameters<PurchasesService['setEnabledAll']>[1],
    @Headers('authorization') authz?: string,
  ): ReturnType<PurchasesService['setEnabledAll']> {
    return this.purchases.setEnabledAll(bearer(authz), body);
  }

  @RequireSession()
  @Get()
  list(
    @Headers('authorization') authz?: string,
  ): Promise<{ enabled: boolean; items: PurchaseView[] }> {
    return this.purchases.list(bearer(authz));
  }

  @RequireSession()
  @Post()
  @HttpCode(201)
  create(
    @Body(new ZodBody(PurchaseCreate))
    body: Parameters<PurchasesService['create']>[1],
    @Headers('authorization') authz?: string,
  ): Promise<PurchaseView> {
    return this.purchases.create(bearer(authz), body);
  }

  /** Disputes waiting for a decision, oldest first. */
  @AdminOnly('support', 'finance')
  @Get('admin/disputes')
  disputes(): Promise<DisputeView[]> {
    return this.purchases.disputes();
  }

  @AdminOnly('support', 'finance')
  @Post('admin/:reference/decide')
  @HttpCode(200)
  decide(
    @Param('reference') reference: string,
    @Body(new ZodBody(PurchaseDecision)) body: { refundCents: number; note: string },
    @Req() req: Request,
  ): ReturnType<PurchasesService['decide']> {
    const actor = staffActor(req);
    const by = actor?.kind === 'staff' ? actor.userId : null;
    return this.purchases.decide(reference, body, by);
  }

  /** BUY-02: ask for the product back; the seller pays the carrier. */
  @AdminOnly('support', 'finance')
  @Post('admin/:reference/return')
  @HttpCode(200)
  requestReturn(@Param('reference') reference: string): Promise<{ returnRequestedAt: string }> {
    return this.purchases.requestReturn(reference);
  }

  @AdminOnly('support', 'finance')
  @Get('admin/photos/:photoId')
  async teamPhoto(@Param('photoId') photoId: string, @Res() res: Response): Promise<void> {
    sendPhoto(res, await this.purchases.photoForTeam(photoId));
  }

  /** The page of whoever receives it: the link is the permission. */
  @Get('receive/:token')
  receiving(@Param('token') token: string): Promise<ReceiveView> {
    return this.purchases.receiving(token);
  }

  @Post('receive/:token')
  @HttpCode(200)
  receive(
    @Param('token') token: string,
    @Body(new ZodBody(PurchaseReceive)) body: { name: string; photos: string[] },
  ): Promise<ReceiveView> {
    return this.purchases.receive(token, body);
  }

  @Get('receive/:token/photos/:photoId')
  async receiverPhoto(
    @Param('token') token: string,
    @Param('photoId') photoId: string,
    @Res() res: Response,
  ): Promise<void> {
    sendPhoto(res, await this.purchases.photoForReceiver(token, photoId));
  }

  @RequireSession()
  @Get(':id/photos/:photoId')
  async photo(
    @Param('id') id: string,
    @Param('photoId') photoId: string,
    @Res() res: Response,
    @Headers('authorization') authz?: string,
  ): Promise<void> {
    sendPhoto(res, await this.purchases.photoForSide(bearer(authz), id, photoId));
  }

  @RequireSession()
  @Get(':id')
  get(@Param('id') id: string, @Headers('authorization') authz?: string): Promise<PurchaseView> {
    return this.purchases.get(bearer(authz), id);
  }

  @RequireSession()
  @Post(':id/pay-simulated')
  @HttpCode(200)
  pay(@Param('id') id: string, @Headers('authorization') authz?: string): Promise<PurchaseView> {
    return this.purchases.paySimulated(bearer(authz), id);
  }

  @RequireSession()
  @Post(':id/ship')
  @HttpCode(200)
  ship(
    @Param('id') id: string,
    @Body(new ZodBody(PurchaseShip)) body: { note?: string; photos: string[] },
    @Headers('authorization') authz?: string,
  ): Promise<PurchaseView> {
    return this.purchases.ship(bearer(authz), id, body);
  }

  @RequireSession()
  @Post(':id/deliver')
  @HttpCode(200)
  deliver(
    @Param('id') id: string,
    @Body(new ZodBody(PurchaseCode)) body: { code: string; photos?: string[] },
    @Headers('authorization') authz?: string,
  ): Promise<PurchaseView> {
    return this.purchases.deliver(bearer(authz), id, body.code, body.photos);
  }

  @RequireSession()
  @Post(':id/confirm')
  @HttpCode(200)
  confirm(
    @Param('id') id: string,
    @Headers('authorization') authz?: string,
  ): Promise<PurchaseView> {
    return this.purchases.confirm(bearer(authz), id);
  }

  @RequireSession()
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id') id: string, @Headers('authorization') authz?: string): Promise<PurchaseView> {
    return this.purchases.cancel(bearer(authz), id);
  }

  @RequireSession()
  @Post(':id/return-sent')
  @HttpCode(200)
  returnSent(
    @Param('id') id: string,
    @Body(new ZodBody(PurchaseReturnSent)) body: { note?: string | undefined; photos: string[] },
    @Headers('authorization') authz?: string,
  ): Promise<PurchaseView> {
    return this.purchases.returnSent(bearer(authz), id, body);
  }

  @RequireSession()
  @Post(':id/returned')
  @HttpCode(200)
  returned(
    @Param('id') id: string,
    @Headers('authorization') authz?: string,
  ): Promise<PurchaseView> {
    return this.purchases.returned(bearer(authz), id);
  }

  @RequireSession()
  @Post(':id/dispute')
  @HttpCode(200)
  dispute(
    @Param('id') id: string,
    @Body(new ZodBody(PurchaseDispute))
    body: { reason: DisputeReason; text: string; photos?: string[] },
    @Headers('authorization') authz?: string,
  ): Promise<PurchaseView> {
    return this.purchases.dispute(bearer(authz), id, body);
  }

  @RequireSession()
  @Post(':id/answer')
  @HttpCode(200)
  answer(
    @Param('id') id: string,
    @Body(new ZodBody(PurchaseAnswer)) body: { text: string; photos?: string[] },
    @Headers('authorization') authz?: string,
  ): Promise<PurchaseView> {
    return this.purchases.answer(bearer(authz), id, body.text, body.photos);
  }
}
