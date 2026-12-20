import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { AiModerationService } from '../moderation/ai-moderation.service.js';
import { ComplaintCreate, ComplaintResolve } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import {
  ComplaintsService,
  type ComplaintInput,
  type ComplaintView,
} from './complaints.service.js';
import { AdminOnly } from '../../common/access.guard.js';

function bearer(authz: string | undefined): string | null {
  return authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
}

/** Formal complaints to the platform (LEG-02). */
@Controller('complaints')
export class ComplaintsController {
  constructor(
    private readonly complaints: ComplaintsService,
    // AI-09: a new complaint gets a topic, an urgency and a draft reply.
    @Optional()
    @Inject(AiModerationService)
    private readonly aiModeration?: AiModerationService | null,
  ) {}

  /** Anyone may complain; the answer carries the reference to quote. */
  @Post()
  @HttpCode(201)
  async create(
    @Body(new ZodBody(ComplaintCreate)) body: ComplaintInput,
    @Headers('authorization') authz?: string,
  ): Promise<{ reference: string }> {
    const out = await this.complaints.create(body, bearer(authz));
    void this.aiModeration?.onComplaint(out.reference);
    return out;
  }

  /** Ops: complaints, newest first. */
  @AdminOnly('support')
  @Get('admin')
  list(@Query('status') status?: string): Promise<ComplaintView[]> {
    return this.complaints.list(status);
  }

  /** Ops: record the answer given to a complaint. */
  @AdminOnly('support')
  @Post('admin/:reference/resolve')
  @HttpCode(200)
  resolve(
    @Param('reference') reference: string,
    @Body(new ZodBody(ComplaintResolve))
    body: { status: 'answered' | 'closed'; resolution: string },
  ): Promise<ComplaintView> {
    return this.complaints.resolve(reference, body);
  }
}
