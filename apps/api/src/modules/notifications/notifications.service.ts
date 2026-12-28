import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { notification, notificationPref } from '../../db/schema/notifications.js';
import { appUser } from '../../db/schema/identity.js';
import { vendorUser } from '../../db/schema/vendors.js';
import { AuthService } from '../auth/auth.service.js';
import { WhatsAppMessageSender } from './whatsapp.sender.js';

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationPrefsDto {
  contact: boolean;
  review: boolean;
  whatsapp: boolean;
  whatsappAvailable: boolean;
}

export interface NewNotification {
  type: string;
  title: string;
  body?: string;
  href?: string;
}
/** Shows a notice on every phone of a user; set by DeliveryService. */
type Pusher = (
  userId: string,
  m: { title: string; body: string; data?: Record<string, unknown> },
) => Promise<unknown>;

@Injectable()
export class NotificationsService implements OnModuleDestroy {
  private pusher: Pusher | null = null;
  private readonly pushing = new Set<Promise<unknown>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly auth: AuthService,
  ) {}

  usePusher(pusher: Pusher): void {
    this.pusher = pusher;
  }

  /** The scheduled jobs end right after their work: let the last ones leave. */
  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled([...this.pushing]);
  }

  /**
   * AUD-71: what appears in the app's list also shows on the phone, or a seller
   * only learns of a message by opening the app. Sent in the background, so
   * nobody waits for it. The text of a private message stays in the app.
   */
  private pushTo(userIds: string[], n: NewNotification): void {
    if (!this.pusher) return;
    const message = {
      title: n.title,
      body: n.type === 'message' ? 'Toque para ler e responder.' : (n.body ?? ''),
      ...(n.href ? { data: { href: n.href } } : {}),
    };
    for (const id of new Set(userIds)) {
      const p: Promise<unknown> = this.pusher(id, message)
        .catch(() => undefined)
        .finally(() => this.pushing.delete(p));
      this.pushing.add(p);
    }
  }

  /** Create a notification for every owner/manager of a vendor. Best-effort. */
  async notifyVendorOwners(vendorId: string, n: NewNotification): Promise<void> {
    try {
      const owners = await this.db
        .select({ userId: vendorUser.userId })
        .from(vendorUser)
        .where(eq(vendorUser.vendorId, vendorId));
      if (owners.length === 0) return;

      // Respect each recipient's preferences (default: everything on).
      const ownerIds = owners.map((o) => o.userId);
      const prefs = await this.db
        .select()
        .from(notificationPref)
        .where(inArray(notificationPref.userId, ownerIds));
      const prefMap = new Map(prefs.map((p) => [p.userId, p]));
      const recipients = ownerIds.filter((id) => {
        const p = prefMap.get(id);
        if (!p) return true;
        if (n.type === 'review') return p.reviewEnabled;
        if (n.type === 'contact') return p.contactEnabled;
        return true;
      });
      if (recipients.length === 0) return;

      await this.db.insert(notification).values(
        recipients.map((userId) => ({
          id: randomUUID(),
          userId,
          type: n.type,
          title: n.title,
          body: n.body ?? null,
          href: n.href ?? null,
        })),
      );
      this.pushTo(recipients, n);
    } catch {
      // Notifications are best-effort; never fail the triggering action.
    }
  }

  /** Notify one specific user (e.g. the buyer in a conversation). Best-effort. */
  async notifyUser(userId: string, n: NewNotification, push = true): Promise<void> {
    try {
      await this.db.insert(notification).values({
        id: randomUUID(),
        userId,
        type: n.type,
        title: n.title,
        body: n.body ?? null,
        href: n.href ?? null,
      });
      if (push) this.pushTo([userId], n);
    } catch {
      /* best-effort */
    }
  }

  async list(sessionToken: string | null): Promise<{ items: NotificationDto[]; unread: number }> {
    if (!sessionToken) return { items: [], unread: 0 };
    let userId: string;
    try {
      userId = (await this.auth.me(sessionToken)).id;
    } catch {
      return { items: [], unread: 0 };
    }
    const rows = await this.db
      .select()
      .from(notification)
      .where(eq(notification.userId, userId))
      .orderBy(desc(notification.createdAt))
      .limit(50);
    return {
      items: rows.map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        body: r.body,
        href: r.href,
        isRead: r.isRead,
        createdAt: r.createdAt.toISOString(),
      })),
      unread: rows.filter((r) => !r.isRead).length,
    };
  }

  /** `whatsappAvailable`: the server can send WhatsApp notices at all (MSG-WA). */
  async getPrefs(sessionToken: string | null): Promise<NotificationPrefsDto> {
    const whatsappAvailable = WhatsAppMessageSender.fromEnv() !== null;
    const on = { contact: true, review: true, whatsapp: false, whatsappAvailable };
    if (!sessionToken) return on;
    let userId: string;
    try {
      userId = (await this.auth.me(sessionToken)).id;
    } catch {
      return on;
    }
    const p = (
      await this.db
        .select()
        .from(notificationPref)
        .where(eq(notificationPref.userId, userId))
        .limit(1)
    )[0];
    if (!p) return on;
    return {
      contact: p.contactEnabled,
      review: p.reviewEnabled,
      whatsapp: p.whatsappMessages,
      whatsappAvailable,
    };
  }

  /** `whatsapp` left out (an older app) keeps the stored choice. */
  async setPrefs(
    sessionToken: string | null,
    prefs: { contact: boolean; review: boolean; whatsapp?: boolean },
  ): Promise<NotificationPrefsDto> {
    const whatsappAvailable = WhatsAppMessageSender.fromEnv() !== null;
    if (!sessionToken) return { ...prefs, whatsapp: prefs.whatsapp === true, whatsappAvailable };
    const userId = (await this.auth.me(sessionToken)).id;
    const wa = prefs.whatsapp === undefined ? {} : { whatsappMessages: prefs.whatsapp };
    const [row] = await this.db
      .insert(notificationPref)
      .values({
        userId,
        contactEnabled: prefs.contact,
        reviewEnabled: prefs.review,
        ...wa,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: notificationPref.userId,
        set: {
          contactEnabled: prefs.contact,
          reviewEnabled: prefs.review,
          ...wa,
          updatedAt: new Date(),
        },
      })
      .returning({ whatsapp: notificationPref.whatsappMessages });
    return {
      contact: prefs.contact,
      review: prefs.review,
      whatsapp: row?.whatsapp === true,
      whatsappAvailable,
    };
  }

  /** Of these users, the phones of those who asked for WhatsApp notices. */
  async whatsappPhones(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return [];
    const rows = await this.db
      .select({ phone: appUser.phoneE164 })
      .from(notificationPref)
      .innerJoin(appUser, eq(appUser.id, notificationPref.userId))
      .where(
        and(inArray(notificationPref.userId, userIds), eq(notificationPref.whatsappMessages, true)),
      );
    return rows.map((r) => r.phone).filter((p): p is string => typeof p === 'string' && p !== '');
  }

  async markAllRead(sessionToken: string | null): Promise<{ ok: true }> {
    if (!sessionToken) return { ok: true };
    try {
      const userId = (await this.auth.me(sessionToken)).id;
      await this.db
        .update(notification)
        .set({ isRead: true })
        .where(and(eq(notification.userId, userId), eq(notification.isRead, false)));
    } catch {
      /* ignore */
    }
    return { ok: true };
  }
}
