import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { freshPhone, signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { MessagingService } from './messaging.service.js';

// Reports and moderation of messages (AUD-14).
describe.skipIf(!hasTestDb)('MessagingService moderation (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let messaging: MessagingService;
  let shop: { id: string; slug: string };
  let buyer: string;
  let seller: string;
  let outsider: string;
  let convId: string;
  const quiet = {
    notifyVendorOwners: () => Promise.resolve(),
    notifyUser: () => Promise.resolve(),
  } as unknown as NotificationsService;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    messaging = new MessagingService(db, auth, quiet);
    buyer = (await signIn(auth, freshPhone())).sessionToken;
    seller = (await signIn(auth, freshPhone())).sessionToken;
    outsider = (await signIn(auth, freshPhone())).sessionToken;
    const sellerId = await auth.requireUserId(seller);
    const [row] = (await db.execute(sql`
      insert into vendor (id, slug, legal_name, display_name, vendor_type, status)
      values (gen_random_uuid(), ${`loja-mod-${Date.now()}`}, 'Loja Moderação', 'Loja Moderação', 'individual', 'active')
      returning id, slug`)) as unknown as Array<{ id: string; slug: string }>;
    shop = row!;
    await db.execute(sql`
      insert into vendor_user (id, vendor_id, user_id, role)
      values (gen_random_uuid(), ${shop.id}, ${sellerId}, 'owner')`);
    convId = (
      await messaging.start({ vendorSlug: shop.slug, body: 'Ainda está disponível?' }, buyer)
    ).id;
  });
  afterAll(async () => {
    await db.execute(sql`delete from vendor where id = ${shop.id}`);
    await close();
  });

  const lastMessageId = async (): Promise<string> =>
    (
      (await db.execute(sql`
        select id from message where conversation_id = ${convId}
        order by created_at desc limit 1`)) as unknown as Array<{ id: string }>
    )[0]!.id;

  it('does not deliver a message that asks for a code', async () => {
    await expect(
      messaging.send(convId, 'Manda-me o código que recebeste por SMS', seller),
    ).rejects.toThrow(/não foi enviada/);
    const t = await messaging.thread(convId, buyer);
    expect(t.messages.map((m) => m.body)).toEqual(['Ainda está disponível?']);
  });

  it('flags a scam-like message for the team, without the talk around it', async () => {
    await messaging.send(convId, 'Para reservar envie 2000 MT de sinal pelo M-Pesa', seller);
    const id = await lastMessageId();
    const item = (await messaging.reported()).find((r) => r.id === id);
    expect(item).toMatchObject({ reports: 0, reasons: ['auto_advance'], context: [] });
  });

  it('a participant reports the other side once; not their own message, not a stranger', async () => {
    const id = await lastMessageId();
    await expect(messaging.report(convId, id, { reason: 'scam' }, seller)).rejects.toThrow(/sua/);
    await expect(messaging.report(convId, id, { reason: 'scam' }, outsider)).rejects.toThrow();
    await expect(messaging.report(convId, id, { reason: 'nope' }, buyer)).rejects.toThrow(
      /inválido/,
    );
    await messaging.report(convId, id, { reason: 'scam', note: 'Pede dinheiro antes.' }, buyer);
    await messaging.report(convId, id, { reason: 'scam' }, buyer);
    const item = (await messaging.reported()).find((r) => r.id === id);
    expect(item?.reports).toBe(1);
    expect(item?.notes).toEqual(['Pede dinheiro antes.']);
    expect(item?.context.map((c) => c.body)).toEqual(['Ainda está disponível?']);
    expect(item?.context[0]?.fromSender).toBe(false);
  });

  // AUD-71: a message reaches the phone, without its text.
  it('a new message shows on the seller’s phone, without its text', async () => {
    const pushed: Array<{ userId: string; title: string; body: string; data?: unknown }> = [];
    const notices = new NotificationsService(db, auth);
    notices.usePusher((userId, m) => {
      pushed.push({ userId, ...m });
      return Promise.reject(new Error('Expo is down')); // must not break the message
    });
    const chat = new MessagingService(db, auth, notices);
    const buyer = await signIn(auth, freshPhone());
    const { id } = await chat.start({ vendorSlug: shop.slug, body: 'segredo' }, buyer.sessionToken);
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toMatchObject({ title: 'Nova mensagem', data: { href: `/mensagens/${id}` } });
    expect(pushed[0]!.body).not.toContain('segredo');
    await notices.onModuleDestroy();
  });

  // AUD-59: a long conversation must open on its latest messages.
  it('shows the newest messages of a conversation longer than 500', async () => {
    const { sessionToken } = await signIn(auth, freshPhone());
    const { id } = await messaging.start({ vendorSlug: shop.slug, body: 'Olá' }, sessionToken);
    await db.execute(sql`
      insert into message (id, conversation_id, sender_user_id, body, created_at)
      select gen_random_uuid(), ${id}, buyer_user_id, 'm' || n, now() + n * interval '1 second'
      from conversation, generate_series(1, 510) n where conversation.id = ${id}`);
    const bodies = (await messaging.thread(id, sessionToken)).messages.map((m) => m.body);
    expect(bodies).toHaveLength(500);
    expect(bodies.at(-1)).toBe('m510');
    expect(bodies[0]).toBe('m11');
  });

  it('the team removes the message: both sides see it gone and the queue is clear', async () => {
    const id = await lastMessageId();
    await messaging.removeMessage(id);
    const t = await messaging.thread(convId, buyer);
    expect(t.messages.at(-1)).toMatchObject({ id, body: '', removed: true });
    expect(
      (await messaging.list(buyer)).items.find((c) => c.id === convId)?.lastMessage,
    ).toBeNull();
    expect((await messaging.reported()).some((r) => r.id === id)).toBe(false);
    await expect(messaging.dismissReports(id)).rejects.toThrow(/não encontrada/);
  });

  it('the team dismisses a flag that was nothing', async () => {
    await messaging.send(convId, 'Veja em https://exemplo.com/fotos', seller);
    const id = await lastMessageId();
    expect((await messaging.reported()).some((r) => r.id === id)).toBe(true);
    await messaging.dismissReports(id);
    expect((await messaging.reported()).some((r) => r.id === id)).toBe(false);
    expect((await messaging.thread(convId, buyer)).messages.at(-1)?.body).toContain('exemplo.com');
  });

  // ── WhatsApp notice for new messages (MSG-WA) ────────────────────────────
  describe('WhatsApp notice', () => {
    const sent: Array<{ to: string; from: string; about: string; href: string }> = [];
    let notifications: NotificationsService;
    let wa: MessagingService;
    let conv2: string;

    beforeAll(async () => {
      notifications = new NotificationsService(db, auth);
      wa = new MessagingService(db, auth, notifications);
      wa.whatsapp = {
        send: (to, n) => {
          sent.push({ to, ...n });
          return Promise.resolve({ sent: true });
        },
      };
      conv2 = (await wa.start({ vendorSlug: shop.slug, body: 'Bom dia, faz entregas?' }, outsider))
        .id;
      await wa.lastNotice;
    });

    it('sends nothing to someone who did not ask for it', () => {
      expect(sent).toEqual([]);
    });

    it('tells the seller once, without the text of the message', async () => {
      await notifications.setPrefs(seller, { contact: true, review: true, whatsapp: true });
      expect((await notifications.getPrefs(seller)).whatsapp).toBe(true);
      await db.execute(sql`update conversation set seller_last_read_at = null where id = ${conv2}`);
      await wa.send(conv2, 'Posso passar aí amanhã?', outsider);
      await wa.lastNotice;
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        from: expect.stringMatching(/^Cliente \d{4}$/) as unknown as string,
        about: 'Loja Moderação',
        href: `/mensagens/${conv2}`,
      });
      expect(JSON.stringify(sent[0])).not.toContain('amanhã');
      // A second message within the hour: no second notice.
      await wa.send(conv2, 'Ou depois de amanhã.', outsider);
      await wa.lastNotice;
      expect(sent).toHaveLength(1);
    });

    it('sends again after an hour, but not while the reader has the conversation open', async () => {
      await db.execute(sql`
        update conversation set seller_wa_at = now() - interval '2 hours', seller_last_read_at = now()
        where id = ${conv2}`);
      await wa.send(conv2, 'Ainda aí?', outsider);
      await wa.lastNotice;
      expect(sent).toHaveLength(1);
      await db.execute(sql`
        update conversation set seller_last_read_at = now() - interval '10 minutes'
        where id = ${conv2}`);
      await wa.send(conv2, 'Olá?', outsider);
      await wa.lastNotice;
      expect(sent).toHaveLength(2);
    });

    it('an older app that leaves the choice out does not turn it off', async () => {
      await notifications.setPrefs(seller, { contact: true, review: false });
      expect(await notifications.getPrefs(seller)).toMatchObject({ review: false, whatsapp: true });
    });

    it('a failing sender never fails the message', async () => {
      wa.whatsapp = { send: () => Promise.reject(new Error('down')) };
      await db.execute(sql`
        update conversation set seller_wa_at = null, seller_last_read_at = null where id = ${conv2}`);
      await expect(wa.send(conv2, 'Última tentativa.', outsider)).resolves.toMatchObject({
        ok: true,
      });
      await wa.lastNotice;
    });
  });
});
