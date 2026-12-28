import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { devicePushToken } from '../../db/schema/notifications.js';
import { appUser } from '../../db/schema/identity.js';
import type { AppConfig } from '../../config/config.schema.js';
import { NotificationsService } from './notifications.service.js';
import { createSmsSender, type SmsSender } from './sms.sender.js';
import { createPushSender, type PushMessage, type PushSender } from './push.sender.js';
import { WhatsAppAlertSender } from './whatsapp.sender.js';

/**
 * The outbound delivery layer: SMS (gateway or mock) and native push (Expo or
 * mock), plus the device-token registry. Shared by the alerts sweeper and any
 * other trigger that wants to reach a user off-app. Both channels are
 * best-effort and default to mock, matching the OTP/payments demo posture.
 */
@Injectable()
export class DeliveryService {
  private readonly sms: SmsSender;
  /** Null when WhatsApp is not configured or its alert template is off. */
  private readonly whatsapp: WhatsAppAlertSender | null = WhatsAppAlertSender.fromEnv();
  private readonly push: PushSender;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notifications: NotificationsService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.sms = createSmsSender({
      mode: config.get('smsMode', { infer: true }),
      gatewayUrl: config.get('smsGatewayUrl', { infer: true }),
      gatewayToken: config.get('smsGatewayToken', { infer: true }),
      senderId: config.get('smsSenderId', { infer: true }),
      provider: process.env['SMS_PROVIDER'] ?? null,
      senderFallback: process.env['SMS_SENDER_FALLBACK'] ?? null,
    });
    this.push = createPushSender({
      mode: config.get('pushMode', { infer: true }),
      accessToken: config.get('expoAccessToken', { infer: true }),
    });
    this.notifications.usePusher((userId, m) => this.pushToUser(userId, m));
  }

  // ── Device tokens ───────────────────────────────────────────────
  async registerToken(userId: string, token: string, platform: string): Promise<void> {
    const t = token.trim();
    if (!t) return;
    await this.db
      .insert(devicePushToken)
      .values({ token: t, userId, platform: platform || 'unknown', lastSeenAt: new Date() })
      .onConflictDoUpdate({
        target: devicePushToken.token,
        set: { userId, platform: platform || 'unknown', lastSeenAt: new Date() },
      });
  }

  async removeToken(token: string): Promise<void> {
    await this.db.delete(devicePushToken).where(eq(devicePushToken.token, token.trim()));
  }

  private async tokensForUser(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ token: devicePushToken.token })
      .from(devicePushToken)
      .where(eq(devicePushToken.userId, userId));
    return rows.map((r) => r.token);
  }

  private async userIdForPhone(phoneE164: string): Promise<string | null> {
    const rows = await this.db
      .select({ id: appUser.id })
      .from(appUser)
      .where(eq(appUser.phoneE164, phoneE164))
      .limit(1);
    return rows[0]?.id ?? null;
  }

  // ── Sending ─────────────────────────────────────────────────────
  sendSms(toE164: string, message: string): Promise<{ sent: boolean; channel: string }> {
    return this.sms.send(toE164, message);
  }

  async pushToUser(userId: string, message: PushMessage): Promise<number> {
    const tokens = await this.tokensForUser(userId);
    if (tokens.length === 0) return 0;
    const res = await this.push.send(tokens, message);
    // The app was removed from these phones (AUD-70).
    for (const token of res.gone ?? []) await this.removeToken(token);
    return res.accepted;
  }

  /** Resolve a phone to its signed-in user and push to all of their devices. */
  async pushToPhone(phoneE164: string, message: PushMessage): Promise<number> {
    const userId = await this.userIdForPhone(phoneE164);
    if (!userId) return 0;
    return this.pushToUser(userId, message);
  }

  /**
   * Fan a single alert out for a phone. A signed-in user gets an in-app notice
   * and a push. SMS is paid, from the same credit as the sign-in codes, so it
   * goes only when neither WhatsApp nor a push reached them (AUTH-14).
   */
  async notifyPhone(
    phoneE164: string,
    msg: {
      title: string;
      body: string;
      href?: string;
      smsText: string;
      /** When set, WhatsApp is tried first and SMS is the fallback (GROW-10). */
      whatsapp?: { count: number; label: string; href: string };
    },
  ): Promise<{ sms: boolean; whatsapp: boolean; push: number; inApp: boolean }> {
    const userId = await this.userIdForPhone(phoneE164);
    const wa =
      msg.whatsapp && this.whatsapp
        ? await this.whatsapp.send(phoneE164, msg.whatsapp)
        : { sent: false };
    let push = 0;
    let inApp = false;
    if (userId) {
      push = await this.pushToUser(userId, {
        title: msg.title,
        body: msg.body,
        ...(msg.href ? { data: { href: msg.href } } : {}),
      });
      await this.notifications.notifyUser(
        userId,
        {
          type: 'saved_search',
          title: msg.title,
          body: msg.body,
          ...(msg.href ? { href: msg.href } : {}),
        },
        false, // already pushed above
      );
      inApp = true;
    }
    const smsRes =
      wa.sent || push > 0 ? { sent: false } : await this.sms.send(phoneE164, msg.smsText);
    return { sms: smsRes.sent, whatsapp: wa.sent, push, inApp };
  }
}
