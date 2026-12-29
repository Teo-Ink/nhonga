import { unexpected } from '../../common/problem-details.filter.js';
import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import {
  ReviewError,
  ReviewsService,
  type CreateReviewInput,
  type ReviewDto,
  type ReviewListDto,
  type StaffReviewDto,
} from './reviews.service.js';
import { ReviewCreate } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { AdminOnly, RequireSession } from '../../common/access.guard.js';

interface CreateBody {
  rating?: unknown;
  comment?: unknown;
  productSlug?: unknown;
}

/** Seller reviews. Listing is public; leaving a review needs a signed-in session. */
@Controller('vendors')
export class ReviewsController {
  constructor(
    private readonly reviews: ReviewsService,
    private readonly auth: AuthService,
  ) {}

  /** Team: the latest reviews, to find one that has to go (SEC-23). */
  @AdminOnly('support')
  @Get('admin/reviews')
  async recent(): Promise<{ items: StaffReviewDto[] }> {
    return { items: await this.reviews.recent() };
  }

  /** Team: remove a false or abusive review. */
  @AdminOnly('support')
  @Post('admin/reviews/:reviewId/remove')
  @HttpCode(200)
  async remove(@Param('reviewId') reviewId: string): Promise<{ ok: true }> {
    try {
      return await this.reviews.remove(reviewId);
    } catch (e) {
      throw toHttp(e);
    }
  }

  @Get(':vendorId/reviews')
  list(@Param('vendorId') vendorId: string): Promise<ReviewListDto> {
    return this.reviews.list(vendorId);
  }

  @RequireSession()
  @Post(':vendorId/reviews')
  @HttpCode(201)
  async create(
    @Param('vendorId') vendorId: string,
    @Headers('authorization') authz: string | undefined,
    @Body(new ZodBody(ReviewCreate)) body: CreateBody,
  ): Promise<ReviewDto> {
    const user = await this.authUser(authz);
    const input: CreateReviewInput = { rating: Number(body.rating) };
    if (typeof body.comment === 'string') input.comment = body.comment;
    if (typeof body.productSlug === 'string') input.productSlug = body.productSlug;
    try {
      return await this.reviews.create(vendorId, user.id, user.displayName, input);
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Resolve the signed-in reviewer, or 401. */
  private async authUser(authz: string | undefined): Promise<{ id: string; displayName: string }> {
    const m = authz ? /^Bearer\s+(.+)$/i.exec(authz.trim()) : null;
    try {
      return await this.auth.me(m ? m[1]! : null);
    } catch {
      throw new UnauthorizedException({ message: 'Inicie sessão para avaliar um vendedor.' });
    }
  }
}

function toHttp(e: unknown): HttpException {
  if (e instanceof ReviewError) {
    const payload = { error: 'Review', message: e.message, code: e.code };
    if (e.code === 'not_found') return new NotFoundException(payload);
    if (e.code === 'own_shop' || e.code === 'no_contact') return new ForbiddenException(payload);
    return new BadRequestException(payload);
  }
  return unexpected(e, 'Não foi possível tratar a avaliação. Tente de novo.');
}
