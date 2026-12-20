import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Optional,
  Param,
  Post,
} from '@nestjs/common';
import { AiModerationService } from '../moderation/ai-moderation.service.js';
import {
  MessagingError,
  MessagingService,
  type ConversationDto,
  type MessageDto,
  type ReportedMessage,
} from './messaging.service.js';
import { ConversationStart, MessageReport, MessageSend } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { ConversationListOut, IdOut, OkOut, ReportedMessagesOut, ThreadOut } from '@nhonga/shared';
import { Returns } from '../../common/returns.js';
import { AdminOnly, RequireSession } from '../../common/access.guard.js';

function bearer(authz: string | undefined): string | null {
  return authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
}
function toHttp(e: unknown): HttpException {
  if (e instanceof MessagingError) {
    if (e.code === 'not_found') return new NotFoundException({ message: e.message });
    if (e.code === 'forbidden') return new ForbiddenException({ message: e.message });
    if (e.code === 'blocked') {
      return new ForbiddenException({ message: e.message, code: 'blocked' });
    }
    return new BadRequestException({ message: e.message });
  }
  throw e;
}

/** In-app buyer↔seller messaging (I). */
@Controller('conversations')
export class MessagingController {
  constructor(
    private readonly messaging: MessagingService,
    // AI-09: reported messages go to the team's queue with the AI's reading.
    @Optional()
    @Inject(AiModerationService)
    private readonly aiModeration?: AiModerationService | null,
  ) {}

  /** Team: messages people reported or the scam rules flagged (AUD-14). */
  @Returns(ReportedMessagesOut)
  @AdminOnly('support')
  @Get('admin/reports')
  async reported(): Promise<{ items: ReportedMessage[] }> {
    return { items: await this.messaging.reported() };
  }

  /** Team: remove a message from its conversation. */
  @Returns(OkOut)
  @AdminOnly('support')
  @Post('admin/messages/:messageId/remove')
  @HttpCode(200)
  async removeMessage(@Param('messageId') messageId: string): Promise<{ ok: true }> {
    try {
      return await this.messaging.removeMessage(messageId);
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Team: nothing wrong with the message; close its reports. */
  @Returns(OkOut)
  @AdminOnly('support')
  @Post('admin/messages/:messageId/dismiss')
  @HttpCode(200)
  async dismissReports(@Param('messageId') messageId: string): Promise<{ ok: true }> {
    try {
      return await this.messaging.dismissReports(messageId);
    } catch (e) {
      throw toHttp(e);
    }
  }

  @Returns(ConversationListOut)
  @RequireSession()
  @Get()
  list(
    @Headers('authorization') authz?: string,
  ): Promise<{ items: ConversationDto[]; unread: number }> {
    return this.messaging.list(bearer(authz)).catch((e) => {
      throw toHttp(e);
    });
  }

  @Returns(IdOut)
  @RequireSession()
  @Post()
  @HttpCode(201)
  async start(
    @Body(new ZodBody(ConversationStart))
    body: { vendorSlug?: unknown; productSlug?: unknown; body?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<{ id: string }> {
    const str = (v: unknown): string => (typeof v === 'string' ? v : '');
    if (!str(body.vendorSlug) || !str(body.body)) {
      throw new BadRequestException({ message: 'Indique o vendedor e escreva a mensagem.' });
    }
    try {
      return await this.messaging.start(
        {
          vendorSlug: str(body.vendorSlug),
          ...(str(body.productSlug) ? { productSlug: str(body.productSlug) } : {}),
          body: str(body.body),
        },
        bearer(authz),
      );
    } catch (e) {
      throw toHttp(e);
    }
  }

  @Returns(ThreadOut)
  @RequireSession()
  @Get(':id')
  async thread(
    @Param('id') id: string,
    @Headers('authorization') authz?: string,
  ): Promise<{ counterpart: string; productTitle: string | null; messages: MessageDto[] }> {
    try {
      return await this.messaging.thread(id, bearer(authz));
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Block the other side of this conversation (P0-18). */
  @Returns(OkOut)
  @RequireSession()
  @Post(':id/block')
  @HttpCode(200)
  async block(
    @Param('id') id: string,
    @Headers('authorization') authz?: string,
  ): Promise<{ ok: true }> {
    try {
      return await this.messaging.block(id, bearer(authz));
    } catch (e) {
      throw toHttp(e);
    }
  }

  @Returns(OkOut)
  @RequireSession()
  @Delete(':id/block')
  @HttpCode(200)
  async unblock(
    @Param('id') id: string,
    @Headers('authorization') authz?: string,
  ): Promise<{ ok: true }> {
    try {
      return await this.messaging.unblock(id, bearer(authz));
    } catch (e) {
      throw toHttp(e);
    }
  }

  @Returns(OkOut)
  @RequireSession()
  @Post(':id/messages')
  @HttpCode(201)
  async send(
    @Param('id') id: string,
    @Body(new ZodBody(MessageSend)) body: { body?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<{ ok: true }> {
    const text = typeof body.body === 'string' ? body.body : '';
    try {
      return await this.messaging.send(id, text, bearer(authz));
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Report a message the other side sent (AUD-14). */
  @Returns(OkOut)
  @RequireSession()
  @Post(':id/messages/:messageId/report')
  @HttpCode(201)
  async report(
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Body(new ZodBody(MessageReport)) body: { reason?: unknown; note?: unknown },
    @Headers('authorization') authz?: string,
  ): Promise<{ ok: true }> {
    const reason = typeof body.reason === 'string' ? body.reason : '';
    const note = typeof body.note === 'string' ? body.note : undefined;
    try {
      const out = await this.messaging.report(
        id,
        messageId,
        { reason, ...(note !== undefined ? { note } : {}) },
        bearer(authz),
      );
      void this.aiModeration?.onMessageReport(messageId);
      return out;
    } catch (e) {
      throw toHttp(e);
    }
  }
}
