import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Post,
  UnauthorizedException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { AccountService } from './account.service.js';
import { AuthError, AuthService, type AuthUser } from './auth.service.js';
import { ConsentIn, OtpRequest, OtpVerify } from '@nhonga/shared';
import { ZodBody } from '../../common/zod-body.js';
import { AuthUserOut, OkOut, OtpRequestOut, OtpChannelsOut, SessionOut } from '@nhonga/shared';
import { Returns } from '../../common/returns.js';
import { RequireSession } from '../../common/access.guard.js';

interface RequestBody {
  phone?: unknown;
  channel?: unknown;
  web?: boolean;
  appHash?: string;
}
interface VerifyBody {
  challengeId?: unknown;
  code?: unknown;
  referralCode?: unknown;
  transferConsent?: unknown;
}

/** Phone-OTP authentication. The web BFF stores the session token in an httpOnly cookie. */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly account: AccountService,
  ) {}

  @Returns(OtpRequestOut)
  @Post('otp/request')
  @HttpCode(200)
  async request(@Body(new ZodBody(OtpRequest)) body: RequestBody): Promise<{
    challengeId: string;
    expiresInSeconds: number;
    channel: 'whatsapp' | 'sms';
    autoRead?: boolean;
    devCode?: string;
  }> {
    if (typeof body.phone !== 'string' || body.phone.trim() === '') {
      throw new BadRequestException({ message: 'Indique o número de telemóvel.' });
    }
    try {
      const channel =
        body.channel === 'sms' || body.channel === 'whatsapp' ? body.channel : undefined;
      return await this.auth.requestOtp(body.phone.trim(), 'login', channel, body);
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Which ways of receiving the code this environment offers (AUTH-12). */
  @Returns(OtpChannelsOut)
  @Get('otp/channels')
  channels(): { channels: ('whatsapp' | 'sms')[] } {
    return { channels: this.auth.otpChannels() };
  }

  @Returns(SessionOut)
  @Post('otp/verify')
  @HttpCode(200)
  async verify(
    @Body(new ZodBody(OtpVerify)) body: VerifyBody,
  ): Promise<{ sessionToken: string; expiresAt: string; user: AuthUser }> {
    if (typeof body.challengeId !== 'string' || typeof body.code !== 'string') {
      throw new BadRequestException({ message: 'Indique o código que recebeu.' });
    }
    const referralCode = typeof body.referralCode === 'string' ? body.referralCode : undefined;
    try {
      return await this.auth.verifyOtp(
        body.challengeId,
        body.code,
        referralCode,
        body.transferConsent === true,
      );
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Record a consent after signing in, for accounts opened with Google or Facebook (LEGAL-01). */
  @Returns(OkOut)
  @RequireSession()
  @Post('me/consent')
  @HttpCode(200)
  async consent(
    @Body(new ZodBody(ConsentIn)) _body: { transfer: true },
    @Headers('authorization') authz?: string,
  ): Promise<{ ok: true }> {
    try {
      await this.auth.recordTransferConsent(await this.auth.requireUserId(bearer(authz)));
      return { ok: true };
    } catch (e) {
      throw toHttp(e);
    }
  }

  @Returns(AuthUserOut)
  @RequireSession()
  @Get('me')
  async me(@Headers('authorization') authz?: string): Promise<AuthUser> {
    try {
      return await this.auth.me(bearer(authz));
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Delete my account (P0-06): immediate, every session ends. */
  @Returns(OkOut)
  @RequireSession()
  @Delete('me')
  @HttpCode(200)
  async deleteMe(@Headers('authorization') authz?: string): Promise<{ ok: true }> {
    try {
      return await this.account.deleteAccount(bearer(authz));
    } catch (e) {
      throw toHttp(e);
    }
  }

  /** Download my data as JSON (P0-06). */
  @RequireSession()
  @Get('me/export')
  async exportMe(@Headers('authorization') authz?: string): Promise<Record<string, unknown>> {
    try {
      return await this.account.exportData(bearer(authz));
    } catch (e) {
      throw toHttp(e);
    }
  }

  @Returns(OkOut)
  @Post('logout')
  @HttpCode(200)
  async logout(@Headers('authorization') authz?: string): Promise<{ ok: true }> {
    await this.auth.logout(bearer(authz));
    return { ok: true };
  }
}

export function bearer(authz: string | undefined): string | null {
  if (!authz) return null;
  const m = /^Bearer\s+(.+)$/i.exec(authz.trim());
  return m ? m[1]! : null;
}

export function toHttp(e: unknown): HttpException {
  if (e instanceof AuthError) {
    const payload = { error: 'Auth', message: e.userMessage, code: e.code };
    if (e.code === 'unauthenticated') return new UnauthorizedException(payload);
    if (e.code === 'invalid_handoff') return new UnauthorizedException(payload);
    if (e.code === 'rate_limited') return new HttpException(payload, HttpStatus.TOO_MANY_REQUESTS);
    if (e.code === 'not_allowed') return new HttpException(payload, HttpStatus.FORBIDDEN);
    if (
      e.code === 'sms_unavailable' ||
      e.code === 'whatsapp_unavailable' ||
      e.code === 'provider_unavailable'
    ) {
      return new HttpException(payload, HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (e.code === 'phone_required') return new HttpException(payload, HttpStatus.FORBIDDEN);
    if (e.code === 'not_available') return new HttpException(payload, HttpStatus.NOT_FOUND);
    if (
      e.code === 'phone_in_use' ||
      e.code === 'identity_in_use' ||
      e.code === 'already_linked' ||
      e.code === 'last_sign_in_method'
    ) {
      return new HttpException(payload, HttpStatus.CONFLICT);
    }
    return new BadRequestException(payload);
  }
  return e instanceof HttpException
    ? e
    : new HttpException(
        { message: 'Não foi possível concluir o início de sessão. Tente de novo.' },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
}
