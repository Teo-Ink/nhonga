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
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import {
  MessagingError,
  MessagingService,
  type ConversationDto,
  type MessageDto,
} from './messaging.service.js';
import { ConversationStart, MessageSend } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { ConversationListOut, IdOut, OkOut, ThreadOut } from '@nhonga/shared';
import { Returns } from '../../common/returns.js';
import { RequireSession } from '../../common/access.guard.js';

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
  constructor(private readonly messaging: MessagingService) {}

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
}
