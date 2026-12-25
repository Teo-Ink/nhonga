import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { category, product } from '../../db/schema/catalog.js';
import { moderationCase } from '../../db/schema/moderation.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import { signIn } from '../../test/session.js';
import { AuthService } from '../auth/auth.service.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { ModerationService } from '../catalog/moderation.service.js';
import { AiModerationService } from './ai-moderation.service.js';
import { NoPhotoModerator } from './photo-moderator.js';

// AUD-42: a seller must not be able to put a held or removed listing back
// online by archiving it, or by editing it while it is archived.
describe.skipIf(!hasTestDb)('a held or removed listing stays down (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let auth: AuthService;
  let catalog: CatalogService;
  let mod: AiModerationService;
  const made: string[] = [];
  const cat = `held-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    auth = new AuthService(db);
    const none = {} as never;
    mod = new AiModerationService(
      db,
      { judge: async () => null } as never,
      { notifyVendorOwners: async () => undefined } as never,
      new NoPhotoModerator(),
    );
    catalog = new CatalogService(db, none, auth, none, none, null, undefined, mod);
    await db
      .insert(category)
      .values({ id: randomUUID(), slug: cat, namePt: 'Held', nameEn: 'Held', level: 1 });
    process.env['LISTINGS_PER_DAY'] = '100';
  });
  afterAll(async () => {
    delete process.env['LISTINGS_PER_DAY'];
    // Leave no open case behind: other tests read the shared queue.
    if (made.length) {
      await db.delete(moderationCase).where(inArray(moderationCase.productId, made));
    }
    await close();
  });

  const post = async (token: string, title: string) => {
    const ad = await catalog.createListing(
      { title, categorySlug: cat, priceCents: 500_00, photos: [] },
      token,
    );
    made.push(ad.id);
    return ad;
  };
  const statusOf = async (id: string) =>
    (await db.select({ s: product.status }).from(product).where(eq(product.id, id)))[0]!.s;
  const caseOf = async (id: string) =>
    (await db.select().from(moderationCase).where(eq(moderationCase.productId, id)))[0]!;

  it('archiving a held listing does not open a way to publish it', async () => {
    const { sessionToken } = await signIn(auth);
    const ad = await post(sessionToken, 'Bónus 1xBet para novos jogadores');
    expect(ad.status).toBe('pending_review');
    await catalog.setListingStatus(ad.id, 'archived', sessionToken);
    await expect(catalog.setListingStatus(ad.id, 'active', sessionToken)).rejects.toMatchObject({
      status: 403,
      response: { code: 'pending_review' },
    });
    // Back in the team's queue, with the Publish button.
    expect(await statusOf(ad.id)).toBe('pending_review');
    const c = (await mod.cases()).find((x) => x.listing?.slug === ad.slug);
    expect(c?.held).toBe(true);
  });

  it('an edit made while archived is held when the seller publishes again', async () => {
    const { sessionToken } = await signIn(auth);
    const ad = await post(sessionToken, 'Cadeira de escritório');
    await catalog.setListingStatus(ad.id, 'archived', sessionToken);
    await catalog.updateListing(ad.id, { title: 'Bónus 1xBet, registe-se já' }, sessionToken);
    await expect(catalog.setListingStatus(ad.id, 'active', sessionToken)).rejects.toMatchObject({
      status: 403,
    });
    expect(await statusOf(ad.id)).toBe('pending_review');
  });

  it('deleting a removed listing does not undo the removal', async () => {
    const { sessionToken } = await signIn(auth);
    const ad = await post(sessionToken, 'Mesa de jantar');
    await new ModerationService(db).suspend(ad.slug);
    await expect(catalog.archiveListing(ad.id, sessionToken)).rejects.toMatchObject({
      status: 403,
      response: { code: 'suspended' },
    });
    expect(await statusOf(ad.id)).toBe('suspended');
  });

  it('a clean listing can still be archived and published again', async () => {
    const { sessionToken } = await signIn(auth);
    const ad = await post(sessionToken, 'Bicicleta de criança');
    await catalog.archiveListing(ad.id, sessionToken);
    await catalog.setListingStatus(ad.id, 'active', sessionToken);
    expect(await statusOf(ad.id)).toBe('active');
  });

  it('"Está bem, fechar" on a held listing publishes it instead of losing it', async () => {
    const { sessionToken } = await signIn(auth);
    const ad = await post(sessionToken, 'Bónus 1xBet antigo, colecção');
    await mod.decide((await caseOf(ad.id)).id, 'dismiss', 'team');
    expect(await statusOf(ad.id)).toBe('active');
  });

  it('publishing again respects the plan limit', async () => {
    const { sessionToken } = await signIn(auth);
    const first = await post(sessionToken, 'Artigo 1');
    await catalog.setListingStatus(first.id, 'archived', sessionToken);
    for (let i = 2; i <= 11; i++) await post(sessionToken, `Artigo ${i}`);
    await expect(catalog.setListingStatus(first.id, 'active', sessionToken)).rejects.toMatchObject({
      status: 403,
      response: { code: 'listing_limit' },
    });
  });
});
