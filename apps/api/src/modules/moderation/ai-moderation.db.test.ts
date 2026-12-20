import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { category, product, productVariant } from '../../db/schema/catalog.js';
import { complaint } from '../../db/schema/complaints.js';
import { moderationCase } from '../../db/schema/moderation.js';
import { listingReport } from '../../db/schema/reports.js';
import { vendor } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { AiModerationService } from './ai-moderation.service.js';
import { NoPhotoModerator } from './photo-moderator.js';

// AI-09 against Postgres: a risky listing is hidden and queued, reports and
// complaints reach the queue with the AI's reading, and the team's decision
// publishes or removes. The AI is stubbed; the queue and the statuses are real.
describe.skipIf(!hasTestDb)('AI moderation queue (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let mod: AiModerationService;
  const tag = randomUUID().slice(0, 8);
  const shop = randomUUID();
  const clean = randomUUID();
  const risky = randomUUID();
  const notes: string[] = [];
  let answer: string | null = null;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    const cat = randomUUID();
    await db
      .insert(category)
      .values({ id: cat, slug: `md-${tag}`, namePt: 'Telemóveis', nameEn: 'Phones', level: 1 });
    await db.insert(vendor).values({
      id: shop,
      slug: `md-${tag}`,
      legalName: 'Loja',
      displayName: 'Loja Teste',
      vendorType: 'individual',
      status: 'active',
    });
    for (const [id, title] of [
      [clean, 'Samsung A15 como novo'],
      [risky, 'iPhone 15 Pro a 2000 MT, pague o sinal primeiro'],
    ] as const) {
      await db.insert(product).values({
        id,
        vendorId: shop,
        categoryId: cat,
        slug: `md-${id.slice(0, 8)}`,
        titlePt: title,
        descriptionPt: 'Contacte',
        status: 'active',
        publishedAt: new Date(),
      });
      await db.insert(productVariant).values({
        id: randomUUID(),
        productId: id,
        sku: `MD-${id.slice(0, 8)}`,
        priceCents: 200_000,
        stockQuantity: 1,
      });
    }
    const ai = { judge: async () => answer };
    const notifications = {
      notifyVendorOwners: async (_v: string, n: { title: string }) => void notes.push(n.title),
    };
    mod = new AiModerationService(db, ai as never, notifications as never, new NoPhotoModerator());
  });
  afterAll(async () => {
    await db.delete(moderationCase).where(eq(moderationCase.vendorId, shop));
    await close();
  });

  const statusOf = async (id: string) =>
    (await db.select({ s: product.status }).from(product).where(eq(product.id, id)))[0]?.s;

  it('publishes a clean listing without a case', async () => {
    answer = '{"verdict":"allow","risk":5,"reasons":[]}';
    expect((await mod.reviewListing(clean)).action).toBe('publish');
    expect(await statusOf(clean)).toBe('active');
  });

  it('hides a risky listing, queues it and tells the seller', async () => {
    answer = '{"verdict":"block","risk":88,"reasons":["preço irreal para um iPhone 15 Pro"]}';
    const d = await mod.reviewListing(risky);
    expect(d.action).toBe('hold');
    expect(await statusOf(risky)).toBe('pending_review');
    expect(notes.at(-1)).toBe('O seu anúncio está em revisão');
    const [c] = await mod.cases();
    expect(c).toMatchObject({ kind: 'listing', held: true, aiUsed: true, risk: 88 });
    expect(c!.reasons).toEqual(
      expect.arrayContaining(['pede pagamento adiantado', 'preço irreal para um iPhone 15 Pro']),
    );
  });

  it('publishes the listing when the team approves', async () => {
    const [c] = await mod.cases();
    expect(await mod.decide(c!.id, 'approve', 'staff-1')).toEqual({
      id: c!.id,
      status: 'approved',
    });
    expect(await statusOf(risky)).toBe('active');
    expect(notes.at(-1)).toBe('O seu anúncio foi publicado');
    await expect(mod.decide(c!.id, 'approve', 'staff-1')).rejects.toMatchObject({ status: 404 });
  });

  it('keeps one case per reported listing and removes it on the team decision', async () => {
    answer = '{"suggestion":"remove","risk":80,"reasons":["burla provável"]}';
    for (const reason of ['fraud', 'spam']) {
      await db.insert(listingReport).values({
        id: randomUUID(),
        productId: clean,
        productSlug: `md-${clean.slice(0, 8)}`,
        reason,
      });
      await mod.onListingReport(clean);
    }
    const reports = (await mod.cases()).filter((c) => c.kind === 'report');
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      suggestion: 'remove',
      verdict: 'block',
      listing: { title: 'Samsung A15 como novo' },
    });
    await mod.decide(reports[0]!.id, 'remove', 'staff-1');
    expect(await statusOf(clean)).toBe('suspended');
    const open = await db.select().from(listingReport).where(eq(listingReport.productId, clean));
    expect(open.every((r) => r.status === 'reviewed')).toBe(true);
  });

  it('gives a complaint a topic and a draft reply', async () => {
    const reference = `R-${tag}`;
    await db.insert(complaint).values({
      id: randomUUID(),
      reference,
      name: 'Ana',
      contact: '840000000',
      subject: 'payment',
      body: 'Paguei o sinal e o vendedor desapareceu.',
    });
    answer =
      '{"topic":"burla","urgency":90,"reply":"Lamentamos o sucedido. Denuncie o anúncio e guarde as mensagens."}';
    await mod.onComplaint(reference);
    const c = (await mod.cases()).find((x) => x.complaint?.reference === reference);
    expect(c).toMatchObject({
      kind: 'complaint',
      risk: 90,
      draftReply: expect.stringMatching(/^Lamentamos/),
    });
    expect(c!.reasons).toContain('assunto: burla');
    await db.delete(moderationCase).where(eq(moderationCase.complaintReference, reference));
  });

  it('still queues reports when the AI is off', async () => {
    answer = null;
    await mod.reviewListing(clean); // suspended: nothing to hide
    await db.update(product).set({ status: 'active' }).where(eq(product.id, risky));
    await db.insert(listingReport).values({
      id: randomUUID(),
      productId: risky,
      productSlug: `md-${risky.slice(0, 8)}`,
      reason: 'fraud',
    });
    await mod.onListingReport(risky);
    const r = (await mod.cases()).find((c) => c.kind === 'report');
    expect(r).toMatchObject({ aiUsed: false, suggestion: null });
    expect(r!.risk).toBeGreaterThanOrEqual(45);
  });
});
