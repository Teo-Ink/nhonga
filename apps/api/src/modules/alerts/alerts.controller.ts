import { isMalformedId } from '../../common/problem-details.filter.js';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
  AlertError,
  AlertsService,
  type AlertRunResult,
  type SavedSearchDto,
} from './alerts.service.js';
import { ADMIN_HEADER, isAdminToken } from '../../common/admin.js';
import { AuthService, type AuthUser } from '../auth/auth.service.js';
import { SavedSearchCreate } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { IdOut } from '@nhonga/shared';
import { Returns } from '../../common/returns.js';
import { AdminOnly, RequireSession } from '../../common/access.guard.js';

interface CreateBody {
  phone?: unknown;
  label?: unknown;
  href?: unknown;
  query?: unknown;
}

/**
 * Saved searches + SMS alerts (F).
 *
 * Every route needs a session: the alert goes to the signed-in user's own
 * verified number, never to a number typed in a form, so the endpoint cannot
 * be used to send SMS to strangers or to read another number's searches.
 * Running every alert at once is an ops job (admin token).
 */
@Controller('saved-searches')
export class AlertsController {
  constructor(
    private readonly alerts: AlertsService,
    private readonly auth: AuthService,
  ) {}

  @RequireSession()
  @Get()
  async list(@Headers('authorization') authz?: string): Promise<SavedSearchDto[]> {
    const user = await this.user(authz);
    return this.alerts.list(user.phoneE164);
  }

  @Returns(IdOut)
  @RequireSession()
  @Post()
  @HttpCode(201)
  async create(
    @Body(new ZodBody(SavedSearchCreate)) body: CreateBody,
    @Headers('authorization') authz?: string,
  ): Promise<{ id: string }> {
    const user = await this.user(authz);
    const str = (v: unknown): string => (typeof v === 'string' ? v : '');
    const label = str(body.label).trim();
    const href = str(body.href).trim();
    const query =
      body.query && typeof body.query === 'object' ? (body.query as Record<string, unknown>) : {};
    if (!label || !href) {
      throw new BadRequestException({ message: 'Falta o nome ou o endereço da pesquisa.' });
    }
    try {
      return await this.alerts.create({ phone: user.phoneE164, label, href, query });
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Check alerts. With ?id= the owner checks one of their own; without it,
   *  every alert is checked, which is the scheduled ops job (admin token). */
  @AdminOnly()
  @Post('run')
  @HttpCode(200)
  async run(
    @Query('id') id?: string,
    @Headers('authorization') authz?: string,
    @Headers(ADMIN_HEADER) adminToken?: string,
  ): Promise<AlertRunResult[]> {
    try {
      if (isAdminToken(adminToken)) return await this.alerts.run(id);
      if (!id) throw new NotFoundException({ message: 'Não encontrado.' });
      const user = await this.user(authz);
      return await this.alerts.run(id, user.phoneE164);
    } catch (e) {
      throw toHttp(e);
    }
  }

  @RequireSession()
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string, @Headers('authorization') authz?: string): Promise<void> {
    const user = await this.user(authz);
    await this.alerts.remove(id, user.phoneE164);
  }

  /** Alerts are sent by SMS, so they belong to a confirmed number. An account
   *  opened with Google/Facebook has to confirm one first (AUTH-10). */
  private async user(authz: string | undefined): Promise<AuthUser & { phoneE164: string }> {
    const token = authz?.startsWith('Bearer ') ? authz.slice(7).trim() : null;
    let me: AuthUser;
    try {
      me = await this.auth.me(token);
    } catch {
      throw new UnauthorizedException({ message: 'Inicie sessão para criar alertas.' });
    }
    if (me.phoneE164 === null) {
      throw new HttpException(
        {
          code: 'phone_required',
          message: 'Confirme o seu número de telefone para receber alertas por SMS.',
        },
        HttpStatus.FORBIDDEN,
      );
    }
    return { ...me, phoneE164: me.phoneE164 };
  }
}

function toHttp(e: unknown): HttpException {
  // An HTTP error raised on purpose (404 without a token, 401) keeps its status.
  if (e instanceof HttpException) return e;
  if (e instanceof AlertError) {
    if (e.code === 'not_found') return new NotFoundException({ message: e.message });
    return new BadRequestException({ message: e.message });
  }
  if (isMalformedId(e)) return new NotFoundException({ message: 'Não encontrado.' });
  return new HttpException(
    { message: 'Ocorreu um erro. Tente de novo.' },
    HttpStatus.INTERNAL_SERVER_ERROR,
  );
}
