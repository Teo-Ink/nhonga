import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { freshPhone, signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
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
});
