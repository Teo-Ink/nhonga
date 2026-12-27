import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { MESSAGE_BLOCKED_TEXT, messageBlocked, messageRisk } from '@nhonga/shared';
import { conversation, message, messageReport, userBlock } from '../../db/schema/messaging.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { product } from '../../db/schema/catalog.js';
import { appUser } from '../../db/schema/identity.js';
import { AuthService, type AuthUser } from '../auth/auth.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  WhatsAppMessageSender,
  type MessageNoticeSender,
} from '../notifications/whatsapp.sender.js';

export class MessagingError extends Error {
  constructor(
    message: string,
    readonly code: 'invalid_input' | 'not_found' | 'forbidden' | 'blocked',
  ) {
    super(message);
    this.name = 'MessagingError';
  }
}

export interface ConversationDto {
  id: string;
  counterpart: string;
  productTitle: string | null;
  productSlug: string | null;
  lastMessage: string | null;
  lastMessageAt: string;
  unread: number;
  role: 'buyer' | 'seller';
}
export interface MessageDto {
  id: string;
  mine: boolean;
  body: string;
  createdAt: string;
  /** The team removed this message; `body` is empty. */
  removed?: boolean;
}

export const MESSAGE_REPORT_REASONS = ['scam', 'offensive', 'spam', 'other'] as const;
export type MessageReportReason = (typeof MESSAGE_REPORT_REASONS)[number];

/** One message the team should look at (AUD-14). */
export interface ReportedMessage {
  id: string;
  conversationId: string;
  body: string;
  sender: string;
  sentAt: string;
  /** Reports by people; 0 when only the scam rules flagged it. */
  reports: number;
  reasons: string[];
  notes: string[];
  at: string;
  /** The messages before it, shown only when a person reported. */
  context: { fromSender: boolean; body: string; createdAt: string }[];
}

@Injectable()
export class MessagingService {
  /** Sends the WhatsApp notice for a new message (MSG-WA); null when off. */
  whatsapp: MessageNoticeSender | null = WhatsAppMessageSender.fromEnv();
  /** The notice in flight, if any. Sending a message never waits for it. */
  lastNotice: Promise<void> = Promise.resolve();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly auth: AuthService,
    private readonly notifications: NotificationsService,
  ) {}

  private async me(token: string | null): Promise<AuthUser> {
    if (!token) throw new MessagingError('Inicie sessão para continuar.', 'forbidden');
    try {
      return await this.auth.me(token);
    } catch {
      throw new MessagingError('Inicie sessão para continuar.', 'forbidden');
    }
  }

  private async vendorIdsOf(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ vendorId: vendorUser.vendorId })
      .from(vendorUser)
      .where(eq(vendorUser.userId, userId));
    return rows.map((r) => r.vendorId);
  }

  /** Start (or reuse) a conversation with a shop and post the first message. */
  async start(
    input: { vendorSlug: string; productSlug?: string; body: string },
    token: string | null,
  ): Promise<{ id: string }> {
    const user = await this.me(token);
    const body = input.body.trim();
    if (body.length === 0)
      throw new MessagingError('Escreva a mensagem antes de enviar.', 'invalid_input');
    if (messageBlocked(body)) throw new MessagingError(MESSAGE_BLOCKED_TEXT, 'invalid_input');

    const shop = (
      await this.db
        .select({ id: vendor.id })
        .from(vendor)
        .where(
          and(
            eq(vendor.slug, input.vendorSlug),
            // Nobody can reach a shop the team suspended, or one that closed.
            notInArray(vendor.status, ['suspended', 'closed']),
          ),
        )
        .limit(1)
    )[0];
    if (!shop) throw new MessagingError('Loja não encontrada.', 'not_found');
    await this.assertNotBlocked(user.id, shop.id);

    let productId: string | null = null;
    let productTitle: string | null = null;
    if (input.productSlug) {
      const p = (
        await this.db
          .select({ id: product.id, title: product.titlePt })
          .from(product)
          .where(and(eq(product.slug, input.productSlug), eq(product.vendorId, shop.id)))
          .limit(1)
      )[0];
      if (p) {
        productId = p.id;
        productTitle = p.title;
      }
    }

    // Reuse an existing thread for the same buyer/shop/listing. One at a time,
    // so two taps do not open two conversations (AUD-66).
    const lock = `conv:${user.id}:${shop.id}:${productId ?? ''}`;
    const convId = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lock}))`);
      const existing = (
        await tx
          .select({ id: conversation.id })
          .from(conversation)
          .where(
            and(
              eq(conversation.vendorId, shop.id),
              eq(conversation.buyerUserId, user.id),
              productId ? eq(conversation.productId, productId) : isNull(conversation.productId),
            ),
          )
          .limit(1)
      )[0];
      if (existing) return existing.id;
      const newId = randomUUID();
      await tx.insert(conversation).values({
        id: newId,
        vendorId: shop.id,
        buyerUserId: user.id,
        productId,
        productTitle,
        lastMessageAt: new Date(),
        buyerLastReadAt: new Date(),
      });
      return newId;
    });
    await this.post(convId, user.id, body, { isBuyer: true, vendorId: shop.id });
    return { id: convId };
  }

  /** Append a message to a conversation the user takes part in. */
  async send(id: string, bodyRaw: string, token: string | null): Promise<{ ok: true }> {
    const user = await this.me(token);
    const body = bodyRaw.trim();
    if (body.length === 0)
      throw new MessagingError('Escreva a mensagem antes de enviar.', 'invalid_input');
    if (messageBlocked(body)) throw new MessagingError(MESSAGE_BLOCKED_TEXT, 'invalid_input');
    const { conv, role } = await this.participant(id, user);
    await this.assertNotBlocked(conv.buyerUserId, conv.vendorId);
    await this.post(id, user.id, body, { isBuyer: role === 'buyer', vendorId: conv.vendorId });
    return { ok: true };
  }

  // ── Blocks (P0-18) ─────────────────────────────────────────────────────────

  /** Either side blocked the other: no new conversation, no new message. */
  private async assertNotBlocked(buyerUserId: string, vendorId: string): Promise<void> {
    const rows = await this.db
      .select({ id: userBlock.id })
      .from(userBlock)
      .where(
        or(
          and(eq(userBlock.blockerUserId, buyerUserId), eq(userBlock.blockedVendorId, vendorId)),
          and(
            eq(userBlock.blockedUserId, buyerUserId),
            inArray(
              userBlock.blockerUserId,
              this.db
                .select({ id: vendorUser.userId })
                .from(vendorUser)
                .where(eq(vendorUser.vendorId, vendorId)),
            ),
          ),
        ),
      )
      .limit(1);
    if (rows.length > 0) {
      throw new MessagingError('Esta conversa foi bloqueada.', 'blocked');
    }
  }

  /** Block the other side of a conversation: the shop (as buyer) or the buyer
   *  (as seller). The conversation disappears from the blocker's inbox. */
  async block(id: string, token: string | null): Promise<{ ok: true }> {
    const user = await this.me(token);
    const { conv, role } = await this.participant(id, user);
    await this.db
      .insert(userBlock)
      .values({
        id: randomUUID(),
        blockerUserId: user.id,
        ...(role === 'buyer'
          ? { blockedVendorId: conv.vendorId }
          : { blockedUserId: conv.buyerUserId }),
      })
      .onConflictDoNothing();
    return { ok: true };
  }

  async unblock(id: string, token: string | null): Promise<{ ok: true }> {
    const user = await this.me(token);
    const { conv, role } = await this.participant(id, user);
    await this.db
      .delete(userBlock)
      .where(
        and(
          eq(userBlock.blockerUserId, user.id),
          role === 'buyer'
            ? eq(userBlock.blockedVendorId, conv.vendorId)
            : eq(userBlock.blockedUserId, conv.buyerUserId),
        ),
      );
    return { ok: true };
  }

  private async post(
    convId: string,
    senderId: string,
    body: string,
    ctx: { isBuyer: boolean; vendorId: string },
  ): Promise<void> {
    const messageId = randomUUID();
    await this.db
      .insert(message)
      .values({ id: messageId, conversationId: convId, senderUserId: senderId, body });
    // The scam rules that warn the reader also leave a mark for the team.
    const risk = messageRisk(body);
    if (risk) {
      await this.db
        .insert(messageReport)
        .values({
          id: randomUUID(),
          messageId,
          conversationId: convId,
          reporterUserId: null,
          reason: `auto_${risk}`,
        })
        .onConflictDoNothing();
    }
    await this.db
      .update(conversation)
      .set({
        lastMessageAt: new Date(),
        ...(ctx.isBuyer ? { buyerLastReadAt: new Date() } : { sellerLastReadAt: new Date() }),
      })
      .where(eq(conversation.id, convId));

    const snippet = body.slice(0, 80);
    if (ctx.isBuyer) {
      await this.notifications.notifyVendorOwners(ctx.vendorId, {
        type: 'message',
        title: 'Nova mensagem',
        body: snippet,
        href: `/mensagens/${convId}`,
      });
    } else {
      const conv = (
        await this.db
          .select({ buyerUserId: conversation.buyerUserId })
          .from(conversation)
          .where(eq(conversation.id, convId))
          .limit(1)
      )[0];
      if (conv) {
        await this.notifications.notifyUser(conv.buyerUserId, {
          type: 'message',
          title: 'Nova mensagem',
          body: snippet,
          href: `/mensagens/${convId}`,
        });
      }
    }
    this.lastNotice = this.whatsappNotice(convId, ctx).catch(() => undefined);
  }

  /**
   * MSG-WA: tell the other side on WhatsApp that a message is waiting, with a
   * button that opens the conversation. Only for people who asked for it; at
   * most one notice an hour per conversation and side; none while the reader
   * has the conversation open. The text of the message is not sent.
   */
  private async whatsappNotice(
    convId: string,
    ctx: { isBuyer: boolean; vendorId: string },
  ): Promise<void> {
    if (!this.whatsapp) return;
    const conv = (
      await this.db
        .select({
          buyerUserId: conversation.buyerUserId,
          productTitle: conversation.productTitle,
        })
        .from(conversation)
        .where(eq(conversation.id, convId))
        .limit(1)
    )[0];
    if (!conv) return;
    const readerIds = ctx.isBuyer
      ? (
          await this.db
            .select({ userId: vendorUser.userId })
            .from(vendorUser)
            .where(eq(vendorUser.vendorId, ctx.vendorId))
        ).map((r) => r.userId)
      : [conv.buyerUserId];
    const phones = await this.notifications.whatsappPhones(readerIds);
    if (phones.length === 0) return;

    const sentAt = ctx.isBuyer ? conversation.sellerWaAt : conversation.buyerWaAt;
    const readAt = ctx.isBuyer ? conversation.sellerLastReadAt : conversation.buyerLastReadAt;
    const claimed = await this.db
      .update(conversation)
      .set(ctx.isBuyer ? { sellerWaAt: new Date() } : { buyerWaAt: new Date() })
      .where(
        and(
          eq(conversation.id, convId),
          sql`(${sentAt} is null or ${sentAt} < now() - interval '1 hour')`,
          sql`(${readAt} is null or ${readAt} < now() - interval '2 minutes')`,
        ),
      )
      .returning({ id: conversation.id });
    if (claimed.length === 0) return;

    const shopName =
      (
        await this.db
          .select({ name: vendor.displayName })
          .from(vendor)
          .where(eq(vendor.id, ctx.vendorId))
          .limit(1)
      )[0]?.name ?? '';
    const buyerName = ctx.isBuyer
      ? ((
          await this.db
            .select({ name: appUser.displayName })
            .from(appUser)
            .where(eq(appUser.id, conv.buyerUserId))
            .limit(1)
        )[0]?.name ?? '')
      : '';
    const notice = {
      from: ctx.isBuyer ? buyerName || 'Um comprador' : shopName || 'O vendedor',
      about: conv.productTitle || shopName,
      href: `/mensagens/${convId}`,
    };
    for (const phone of phones) await this.whatsapp.send(phone, notice);
  }

  private async participant(
    id: string,
    user: AuthUser,
  ): Promise<{ conv: typeof conversation.$inferSelect; role: 'buyer' | 'seller' }> {
    const conv = (
      await this.db.select().from(conversation).where(eq(conversation.id, id)).limit(1)
    )[0];
    if (!conv) throw new MessagingError('Conversa não encontrada.', 'not_found');
    if (conv.buyerUserId === user.id) return { conv, role: 'buyer' };
    const vids = await this.vendorIdsOf(user.id);
    if (vids.includes(conv.vendorId)) return { conv, role: 'seller' };
    throw new MessagingError('Esta conversa não é sua.', 'forbidden');
  }

  async list(token: string | null): Promise<{ items: ConversationDto[]; unread: number }> {
    const user = await this.me(token);
    const vids = await this.vendorIdsOf(user.id);
    const cond =
      vids.length > 0
        ? or(eq(conversation.buyerUserId, user.id), inArray(conversation.vendorId, vids))
        : eq(conversation.buyerUserId, user.id);
    // Conversations with someone this user blocked are hidden from them.
    const notBlocked = sql`not exists (
      select 1 from user_block b
      where b.blocker_user_id = ${user.id}
        and (b.blocked_vendor_id = ${conversation.vendorId}
             or b.blocked_user_id = ${conversation.buyerUserId}))`;
    const isBuyer = sql`${conversation.buyerUserId} = ${user.id}`;

    // One query: last message and unread count as correlated subqueries (they
    // use message_conversation_idx), instead of two queries per conversation.
    const rows = await this.db
      .select({
        id: conversation.id,
        buyerUserId: conversation.buyerUserId,
        productTitle: conversation.productTitle,
        lastMessageAt: conversation.lastMessageAt,
        vendorName: vendor.displayName,
        buyerName: appUser.displayName,
        lastMessage: sql<string | null>`(
          select case when m.removed_at is null then m.body end
          from message m where m.conversation_id = ${conversation.id}
          order by m.created_at desc limit 1)`,
        unread: sql<number>`(
          select count(*)::int from message m
          where m.conversation_id = ${conversation.id}
            and m.sender_user_id <> ${user.id}
            and m.created_at > coalesce(
              case when ${isBuyer} then ${conversation.buyerLastReadAt}
                   else ${conversation.sellerLastReadAt} end,
              '-infinity'::timestamptz))`,
      })
      .from(conversation)
      .innerJoin(vendor, eq(conversation.vendorId, vendor.id))
      .innerJoin(appUser, eq(conversation.buyerUserId, appUser.id))
      .where(and(cond, notBlocked))
      .orderBy(desc(conversation.lastMessageAt))
      .limit(100);

    let unreadTotal = 0;
    const items: ConversationDto[] = rows.map((r) => {
      const role: 'buyer' | 'seller' = r.buyerUserId === user.id ? 'buyer' : 'seller';
      const n = Number(r.unread ?? 0);
      unreadTotal += n;
      return {
        id: r.id,
        counterpart: role === 'buyer' ? r.vendorName : r.buyerName,
        productTitle: r.productTitle,
        productSlug: null,
        lastMessage: r.lastMessage ?? null,
        lastMessageAt: new Date(r.lastMessageAt).toISOString(),
        unread: n,
        role,
      };
    });
    return { items, unread: unreadTotal };
  }

  async thread(
    id: string,
    token: string | null,
  ): Promise<{ counterpart: string; productTitle: string | null; messages: MessageDto[] }> {
    const user = await this.me(token);
    const { conv, role } = await this.participant(id, user);

    const [vrow, brow] = await Promise.all([
      this.db
        .select({ name: vendor.displayName })
        .from(vendor)
        .where(eq(vendor.id, conv.vendorId))
        .limit(1),
      this.db
        .select({ name: appUser.displayName })
        .from(appUser)
        .where(eq(appUser.id, conv.buyerUserId))
        .limit(1),
    ]);
    const counterpart = role === 'buyer' ? (vrow[0]?.name ?? '') : (brow[0]?.name ?? '');

    // The newest 500, shown oldest first: in a longer conversation the latest
    // messages are the ones people came to read (AUD-59).
    const rows = (
      await this.db
        .select()
        .from(message)
        .where(eq(message.conversationId, id))
        .orderBy(desc(message.createdAt))
        .limit(500)
    ).reverse();

    // Mark this side read.
    await this.db
      .update(conversation)
      .set(role === 'buyer' ? { buyerLastReadAt: new Date() } : { sellerLastReadAt: new Date() })
      .where(eq(conversation.id, id));

    return {
      counterpart,
      productTitle: conv.productTitle,
      messages: rows.map((m) => ({
        id: m.id,
        mine: m.senderUserId === user.id,
        body: m.removedAt ? '' : m.body,
        createdAt: m.createdAt.toISOString(),
        ...(m.removedAt ? { removed: true } : {}),
      })),
    };
  }

  // ── Reports and moderation (AUD-14) ────────────────────────────────────────

  /** A participant reports a message the other side sent. Once per person. */
  async report(
    convId: string,
    messageId: string,
    input: { reason: string; note?: string },
    token: string | null,
  ): Promise<{ ok: true }> {
    const user = await this.me(token);
    if (!(MESSAGE_REPORT_REASONS as readonly string[]).includes(input.reason)) {
      throw new MessagingError('Motivo de denúncia inválido.', 'invalid_input');
    }
    await this.participant(convId, user);
    const m = (
      await this.db
        .select({ id: message.id, senderUserId: message.senderUserId })
        .from(message)
        .where(and(eq(message.id, asUuid(messageId)), eq(message.conversationId, convId)))
        .limit(1)
    )[0];
    if (!m) throw new MessagingError('Mensagem não encontrada.', 'not_found');
    if (m.senderUserId === user.id) {
      throw new MessagingError('Não pode denunciar uma mensagem sua.', 'invalid_input');
    }
    const note = input.note?.trim() ? input.note.trim().slice(0, 1000) : null;
    await this.db
      .insert(messageReport)
      .values({
        id: randomUUID(),
        messageId: m.id,
        conversationId: convId,
        reporterUserId: user.id,
        reason: input.reason,
        note,
      })
      .onConflictDoNothing();
    return { ok: true };
  }

  /** Team: messages with open reports or flags, newest first. */
  async reported(): Promise<ReportedMessage[]> {
    const rows = (await this.db.execute(sql`
      select m.id, m.conversation_id as "conversationId", m.body, m.created_at as "sentAt",
             m.sender_user_id as "senderId",
             coalesce(u.display_name, '') as sender,
             count(r.reporter_user_id)::int as reports,
             array_agg(distinct r.reason) as reasons,
             coalesce(array_agg(r.note) filter (where r.note is not null), '{}') as notes,
             max(r.created_at) as at
      from message_report r
      join message m on m.id = r.message_id
      left join app_user u on u.id = m.sender_user_id
      where r.status = 'open' and m.removed_at is null
      group by m.id, u.display_name
      order by count(r.reporter_user_id) desc, max(r.created_at) desc
      limit 100`)) as unknown as {
      id: string;
      conversationId: string;
      body: string;
      sentAt: Date | string;
      senderId: string;
      sender: string;
      reports: number;
      reasons: string[];
      notes: string[];
      at: Date | string;
    }[];
    const out: ReportedMessage[] = [];
    for (const r of rows) {
      const sentAt = new Date(r.sentAt);
      // The team reads the talk around a message only when a person asked.
      const before =
        r.reports > 0
          ? await this.db
              .select({
                senderUserId: message.senderUserId,
                body: message.body,
                createdAt: message.createdAt,
                removedAt: message.removedAt,
              })
              .from(message)
              .where(
                and(
                  eq(message.conversationId, r.conversationId),
                  sql`${message.createdAt} < ${sentAt.toISOString()}::timestamptz`,
                ),
              )
              .orderBy(desc(message.createdAt))
              .limit(10)
          : [];
      out.push({
        id: r.id,
        conversationId: r.conversationId,
        body: r.body,
        sender: r.sender,
        sentAt: sentAt.toISOString(),
        reports: Number(r.reports),
        reasons: r.reasons,
        notes: r.notes,
        at: new Date(r.at).toISOString(),
        context: before.reverse().map((c) => ({
          fromSender: c.senderUserId === r.senderId,
          body: c.removedAt ? '' : c.body,
          createdAt: c.createdAt.toISOString(),
        })),
      });
    }
    return out;
  }

  /** Team: take a message out of the conversation and close its reports. */
  async removeMessage(messageId: string): Promise<{ ok: true }> {
    const done = await this.db
      .update(message)
      .set({ removedAt: new Date() })
      .where(eq(message.id, asUuid(messageId)))
      .returning({ id: message.id });
    if (done.length === 0) throw new MessagingError('Mensagem não encontrada.', 'not_found');
    await this.db
      .update(messageReport)
      .set({ status: 'reviewed' })
      .where(and(eq(messageReport.messageId, asUuid(messageId)), eq(messageReport.status, 'open')));
    return { ok: true };
  }

  /** Team: nothing wrong with this message; close its reports. */
  async dismissReports(messageId: string): Promise<{ ok: true }> {
    const done = await this.db
      .update(messageReport)
      .set({ status: 'dismissed' })
      .where(and(eq(messageReport.messageId, asUuid(messageId)), eq(messageReport.status, 'open')))
      .returning({ id: messageReport.id });
    if (done.length === 0) throw new MessagingError('Denúncia não encontrada.', 'not_found');
    return { ok: true };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A malformed id matches nothing, instead of failing the query. */
function asUuid(v: string): string {
  return UUID.test(v) ? v : '00000000-0000-0000-0000-000000000000';
}
