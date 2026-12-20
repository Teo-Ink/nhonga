import {
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminOnly, staffActor } from '../../common/access.guard.js';
import type { CaseStatus } from '../../db/schema/moderation.js';
import { AiModerationService, type CaseAction, type CaseView } from './ai-moderation.service.js';

const STATUSES: readonly CaseStatus[] = ['open', 'approved', 'removed', 'dismissed'];
const ACTIONS: readonly CaseAction[] = ['approve', 'remove', 'dismiss'];

/** AI-09: the team's moderation queue (ops only; every call is audited). */
@Controller('moderation')
export class ModerationController {
  constructor(private readonly moderation: AiModerationService) {}

  @AdminOnly('support')
  @Get('admin/cases')
  async cases(@Query('status') status?: string): Promise<{ items: CaseView[] }> {
    const s = (STATUSES as readonly string[]).includes(status ?? '')
      ? (status as CaseStatus)
      : 'open';
    return { items: await this.moderation.cases(s) };
  }

  @AdminOnly('support')
  @Post('admin/cases/:id/:action')
  @HttpCode(200)
  decide(
    @Param('id') id: string,
    @Param('action') action: string,
    @Req() req: Request,
  ): Promise<{ id: string; status: CaseStatus }> {
    if (!(ACTIONS as readonly string[]).includes(action)) {
      return Promise.reject(new NotFoundException({ message: 'Acção desconhecida.' }));
    }
    const actor = staffActor(req);
    const by = actor?.kind === 'staff' ? actor.userId : 'token';
    return this.moderation.decide(id, action as CaseAction, by);
  }
}
