import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/config.schema.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import type { PaymentProvidersService } from '../payments/providers.service.js';
import { AdError, AdsService } from './ads.service.js';

// Staff can take a campaign off the site (SEC-02 console): once ended it is
// no longer served, and it stays in the list with its numbers.
describe.skipIf(!hasTestDb)('AdsService.end (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  let ads: AdsService;
  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
    ads = new AdsService(db, {} as PaymentProvidersService, {} as ConfigService<AppConfig, true>);
  });
  afterAll(async () => {
    await close();
  });

  // A category of its own, so campaigns of other tests are never served here.
  async function live(): Promise<{ id: string; category: string }> {
    const category = `teste-${randomUUID().slice(0, 8)}`;
    const { id } = await ads.book({
      advertiserName: `Anunciante ${category}`,
      imageUrl: 'https://example.com/banner.png',
      clickUrl: 'https://example.com/',
      placement: 'mpu',
      categorySlug: category,
      days: 3,
    });
    await ads.activate(id);
    return { id, category };
  }

  it('stops serving the campaign and keeps it in the list as ended', async () => {
    const { id, category } = await live();
    expect((await ads.serve('mpu', category))?.id).toBe(id);

    const ended = await ads.end(id);
    expect(ended.status).toBe('ended');
    expect(ended.id).toBe(id);
    // The impression counted above is kept.
    expect(ended.impressions).toBe(1);

    const served = await ads.serve('mpu', category);
    expect(served?.id).not.toBe(id);
    const listed = (await ads.listAdmin()).find((c) => c.id === id);
    expect(listed?.status).toBe('ended');
  });

  it('ending twice changes nothing', async () => {
    const { id } = await live();
    const first = await ads.end(id);
    const second = await ads.end(id);
    expect(second.status).toBe('ended');
    expect(second.endsAt).toBe(first.endsAt);
  });

  it('says so when there is no such campaign', async () => {
    await expect(ads.end(randomUUID())).rejects.toMatchObject({ code: 'not_found' });
    await expect(ads.end('not-an-id')).rejects.toBeInstanceOf(AdError);
  });
});
