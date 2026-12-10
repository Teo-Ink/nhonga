import { isMalformedId } from '../../common/problem-details.filter.js';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AdError,
  AdsService,
  type CampaignAdmin,
  type CampaignOverlap,
  type CampaignReport,
  type Placement,
  type ServedAd,
} from './ads.service.js';
import { AuthService } from '../auth/auth.service.js';
import { AdBooking, AdCampaignCreate } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { AdminOnly, RequireSession } from '../../common/access.guard.js';

interface AdCampaignCreateBody {
  advertiserName: string;
  advertiserContact?: string;
  imageUrl: string;
  clickUrl: string;
  headline?: string;
  placement: string;
  categorySlug?: string;
  startsAt: string;
  endsAt: string;
  priceMt: number;
  invoiceRef?: string;
}

interface BookBody {
  advertiserName?: unknown;
  advertiserContact?: unknown;
  imageUrl?: unknown;
  clickUrl?: unknown;
  headline?: unknown;
  placement?: unknown;
  categorySlug?: unknown;
  days?: unknown;
  paymentMethod?: unknown;
}

/** Display-ad serving, click tracking, and self-serve booking (house-ads). */
@Controller('ads')
export class AdsController {
  constructor(
    private readonly ads: AdsService,
    private readonly auth: AuthService,
  ) {}

  /** Serve a live creative for a slot (counts an impression). */
  /** count=0: the page was asked for by a robot or a monitor (GTM-09); the
   *  creative is served but not counted as an impression. */
  @Get()
  async serve(
    @Query('placement') placement?: string,
    @Query('category') category?: string,
    @Query('count') count?: string,
  ): Promise<{ ad: ServedAd | null }> {
    if (!placement) return { ad: null };
    const ad = await this.ads.serve(placement, category, count !== '0');
    return { ad };
  }

  /** The advertiser's private report (GTM-07). The token in the link is the
   *  only key; an unknown one is 404 like any other missing page. */
  @Get('report/:token')
  async report(@Param('token') token: string): Promise<CampaignReport> {
    const r = await this.ads.report(token);
    if (r === null) throw new NotFoundException({ message: 'Relatório não encontrado.' });
    return r;
  }

  /** Example rate card (cents/day per placement) for the booking UI. */
  @Get('plans')
  plans(): Record<Placement, number> {
    return this.ads.rateCard();
  }

  /** Ops/admin-lite: all campaigns with impressions/clicks. */
  @AdminOnly('support', 'finance')
  @Get('admin')
  admin(): Promise<CampaignAdmin[]> {
    return this.ads.listAdmin();
  }

  /** Staff (GTM-07): put on the site a campaign the team sold, with its own
   *  dates and the agreed price. Answers with any other campaign in the same
   *  slot and dates, so the team can keep the exclusivity it sold. */
  @AdminOnly('support')
  @Post('admin')
  @HttpCode(201)
  async create(
    @Body(new ZodBody(AdCampaignCreate)) body: AdCampaignCreateBody,
  ): Promise<{ campaign: CampaignAdmin; overlaps: CampaignOverlap[] }> {
    try {
      return await this.ads.createByStaff({
        advertiserName: body.advertiserName,
        ...(body.advertiserContact ? { advertiserContact: body.advertiserContact } : {}),
        imageUrl: body.imageUrl,
        clickUrl: body.clickUrl,
        ...(body.headline ? { headline: body.headline } : {}),
        placement: body.placement as Placement,
        ...(body.categorySlug ? { categorySlug: body.categorySlug } : {}),
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        priceMt: body.priceMt,
        ...(body.invoiceRef ? { invoiceRef: body.invoiceRef } : {}),
      });
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Staff: take a campaign off the site now. It stays in the list as ended. */
  @AdminOnly('support')
  @Post('admin/:id/end')
  @HttpCode(200)
  async end(@Param('id') id: string): Promise<CampaignAdmin> {
    try {
      return await this.ads.end(id);
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Book a campaign and pay (mock) — it goes live immediately. */
  @RequireSession()
  @Post()
  @HttpCode(201)
  async book(
    @Body(new ZodBody(AdBooking)) body: BookBody,
    @Headers('authorization') authz?: string,
  ): Promise<{ id: string; priceCents: number; status: string; endsAt: string }> {
    // Booking needs an account, so every creative is traceable to a person.
    await this.requireUser(authz);
    const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
    const input = {
      advertiserName: str(body.advertiserName) ?? '',
      ...(str(body.advertiserContact) ? { advertiserContact: str(body.advertiserContact)! } : {}),
      imageUrl: str(body.imageUrl) ?? '',
      clickUrl: str(body.clickUrl) ?? '',
      ...(str(body.headline) ? { headline: str(body.headline)! } : {}),
      placement: (str(body.placement) ?? '') as Placement,
      ...(str(body.categorySlug) ? { categorySlug: str(body.categorySlug)! } : {}),
      days: Number(body.days),
    };
    try {
      return await this.ads.bookAndPay(input, str(body.paymentMethod) ?? '');
    } catch (e) {
      throw toHttp(e);
    }
  }

  private async requireUser(authz: string | undefined): Promise<void> {
    const token = authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
    try {
      await this.auth.me(token);
    } catch {
      throw new UnauthorizedException({ message: 'Inicie sessão para continuar.' });
    }
  }

  /** Count a click; returns the destination URL for the caller to redirect to. */
  @Post(':id/click')
  @HttpCode(200)
  async click(
    @Param('id') id: string,
    @Query('count') count?: string,
  ): Promise<{ clickUrl: string }> {
    const url = await this.ads.recordClick(id, count !== '0');
    if (url === null)
      throw new NotFoundException({ message: 'Anúncio publicitário não encontrado.' });
    return { clickUrl: url };
  }
}

function toHttp(e: unknown): HttpException {
  if (e instanceof AdError) {
    const payload = { error: 'Ad', message: e.message, code: e.code };
    if (e.code === 'not_found') return new NotFoundException(payload);
    if (e.code === 'unavailable') return new HttpException(payload, HttpStatus.SERVICE_UNAVAILABLE);
    return new BadRequestException(payload);
  }
  if (e instanceof HttpException) return e;
  if (isMalformedId(e)) return new NotFoundException({ message: 'Não encontrado.' });
  return new HttpException(
    { message: 'Não foi possível tratar o anúncio publicitário. Tente de novo.' },
    HttpStatus.INTERNAL_SERVER_ERROR,
  );
}
