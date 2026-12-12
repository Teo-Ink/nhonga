import { isMalformedId } from '../../common/problem-details.filter.js';
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  StreamableFile,
} from '@nestjs/common';
import {
  BannerError,
  BannersService,
  type BannerVariant,
  type QuotaView,
} from './banners.service.js';
import { PRESETS } from './banner-render.js';
import { BannerApply, BannerEdit, BannerGenerate, BannerUnapply } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { RequireSession } from '../../common/access.guard.js';

function bearer(authz: string | undefined): string | null {
  return authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
}

// AI Banner Studio. A seller generates promotional banners for an owned listing
// (template-composited server-side), previews variants, and applies one. The
// rendered SVG is public (used as the listing's image and in shared cards).
@Controller('banners')
export class BannersController {
  constructor(private readonly banners: BannersService) {}

  /** The style presets the UI offers. */
  @Get('presets')
  presets(): { presets: readonly string[] } {
    return { presets: PRESETS };
  }

  @RequireSession()
  @Get('quota')
  async quota(@Headers('authorization') authz?: string): Promise<QuotaView> {
    try {
      return await this.banners.quota(bearer(authz));
    } catch (e) {
      throw toHttp(e);
    }
  }

  @RequireSession()
  @Post('generate')
  @HttpCode(200)
  async generate(
    @Body(new ZodBody(BannerGenerate))
    body: {
      productId?: unknown;
      ratio?: unknown;
      preset?: unknown;
      prompt?: unknown;
      background?: unknown;
    },
    @Headers('authorization') authz?: string,
  ): Promise<{
    variants: BannerVariant[];
    aiUsed: boolean;
    aiBackground: boolean;
    quota: QuotaView;
  }> {
    const productId = typeof body.productId === 'string' ? body.productId : '';
    if (!productId)
      throw new HttpException({ message: 'Falta o anúncio (productId).' }, HttpStatus.BAD_REQUEST);
    const arg: {
      productId: string;
      ratio?: string;
      preset?: string;
      prompt?: string;
      background?: string;
    } = {
      productId,
    };
    if (typeof body.ratio === 'string') arg.ratio = body.ratio;
    if (typeof body.preset === 'string') arg.preset = body.preset;
    if (typeof body.prompt === 'string') arg.prompt = body.prompt;
    if (typeof body.background === 'string') arg.background = body.background;
    try {
      return await this.banners.generate(bearer(authz), arg);
    } catch (e) {
      throw toHttp(e);
    }
  }

  @RequireSession()
  @Post('edit')
  @HttpCode(200)
  async edit(
    @Body(new ZodBody(BannerEdit))
    body: {
      bannerId?: unknown;
      headline?: unknown;
      subheadline?: unknown;
      cta?: unknown;
      preset?: unknown;
    },
    @Headers('authorization') authz?: string,
  ): Promise<BannerVariant> {
    const bannerId = typeof body.bannerId === 'string' ? body.bannerId : '';
    if (!bannerId)
      throw new HttpException({ message: 'Falta o banner (bannerId).' }, HttpStatus.BAD_REQUEST);
    const patch: { headline?: string; subheadline?: string; cta?: string; preset?: string } = {};
    if (typeof body.headline === 'string') patch.headline = body.headline;
    if (typeof body.subheadline === 'string') patch.subheadline = body.subheadline;
    if (typeof body.cta === 'string') patch.cta = body.cta;
    if (typeof body.preset === 'string') patch.preset = body.preset;
    try {
      return await this.banners.edit(bearer(authz), bannerId, patch);
    } catch (e) {
      throw toHttp(e);
    }
  }

  @RequireSession()
  @Post('apply')
  @HttpCode(200)
  async apply(
    @Body(new ZodBody(BannerApply)) body: { bannerId?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<{ bannerId: string }> {
    const bannerId = typeof body.bannerId === 'string' ? body.bannerId : '';
    try {
      return await this.banners.apply(bearer(authz), bannerId);
    } catch (e) {
      throw toHttp(e);
    }
  }

  @RequireSession()
  @Post('unapply')
  @HttpCode(200)
  async unapply(
    @Body(new ZodBody(BannerUnapply)) body: { productId?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<{ ok: true }> {
    const productId = typeof body.productId === 'string' ? body.productId : '';
    try {
      return await this.banners.unapply(bearer(authz), productId);
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Public: a listing's share picture (og:image, WhatsApp Status). One hour
   *  of cache: the price or photo can change, the address stays the same. */
  @Get('share/:slug.png')
  @Header('cache-control', 'public, max-age=3600')
  @Header('cross-origin-resource-policy', 'cross-origin')
  @Header('access-control-allow-origin', '*')
  async share(@Param('slug') slug: string): Promise<StreamableFile> {
    const png = await this.banners.shareCard(slug.replace(/\.png$/i, ''));
    if (!png) throw new NotFoundException({ message: 'Anúncio não encontrado.' });
    return new StreamableFile(png, { type: 'image/png', disposition: 'inline' });
  }

  /** Public SVG — served with a long cache (banner content is immutable).
   *  CORP allows the mobile app (served from a different origin) to load it. */
  @Get(':id.svg')
  @Header('cache-control', 'public, max-age=31536000, immutable')
  @Header('cross-origin-resource-policy', 'cross-origin')
  @Header('access-control-allow-origin', '*')
  async svg(@Param('id') id: string): Promise<StreamableFile> {
    const svg = await this.banners.svg(id.replace(/\.svg$/i, ''));
    if (!svg) throw new NotFoundException({ message: 'Banner não encontrado.' });
    return new StreamableFile(Buffer.from(svg, 'utf-8'), {
      type: 'image/svg+xml; charset=utf-8',
      disposition: 'inline',
    });
  }

  /** Public PNG — a real raster image for social cards (og:image) and downloads. */
  @Get(':id.png')
  @Header('cache-control', 'public, max-age=31536000, immutable')
  @Header('cross-origin-resource-policy', 'cross-origin')
  @Header('access-control-allow-origin', '*')
  async png(@Param('id') id: string): Promise<StreamableFile> {
    const png = await this.banners.png(id.replace(/\.png$/i, ''));
    if (!png) throw new NotFoundException({ message: 'Banner não encontrado.' });
    return new StreamableFile(png, { type: 'image/png', disposition: 'inline' });
  }
}

function toHttp(e: unknown): HttpException {
  if (e instanceof BannerError) {
    const status =
      e.code === 'invalid_input'
        ? HttpStatus.BAD_REQUEST
        : e.code === 'unauthenticated'
          ? HttpStatus.UNAUTHORIZED
          : e.code === 'forbidden'
            ? HttpStatus.FORBIDDEN
            : e.code === 'not_found'
              ? HttpStatus.NOT_FOUND
              : e.code === 'quota'
                ? HttpStatus.PAYMENT_REQUIRED
                : HttpStatus.BAD_REQUEST;
    return new HttpException({ message: e.message, code: e.code }, status);
  }
  if (e instanceof HttpException) return e;
  if (e instanceof HttpException) return e;
  if (isMalformedId(e)) return new NotFoundException({ message: 'Não encontrado.' });
  return new HttpException({ message: 'Erro ao gerar banner.' }, HttpStatus.INTERNAL_SERVER_ERROR);
}
