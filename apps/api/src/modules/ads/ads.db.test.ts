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

// GTM-07: the team puts sold campaigns on the site, with their own dates and
// the agreed price, and the advertiser follows them on a private link.
describe.skipIf(!hasTestDb)('AdsService.createByStaff and report (Postgres)', () => {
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

  const day = 86_400_000;
  const iso = (ms: number): string => new Date(ms).toISOString();
  function input(category: string, startMs: number, endMs: number, name = 'Banco Teste') {
    return {
      advertiserName: name,
      imageUrl: 'https://example.com/banner.png',
      clickUrl: 'https://example.com/',
      headline: 'Crédito para a sua viatura',
      placement: 'leaderboard' as const,
      categorySlug: category,
      startsAt: iso(startMs),
      endsAt: iso(endMs),
      priceMt: 45000,
      invoiceRef: 'FT 2026/001',
    };
  }

  it('keeps a future campaign off the site until it starts, with its agreed price', async () => {
    const category = `teste-${randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const { campaign, overlaps } = await ads.createByStaff(
      input(category, now + day, now + 30 * day),
    );
    expect(campaign.status).toBe('active');
    expect(campaign.priceCents).toBe(4_500_000);
    expect(campaign.invoiceRef).toBe('FT 2026/001');
    expect(campaign.reportPath).toMatch(/^\/anunciar\/relatorio\/[A-Za-z0-9_-]{43}$/);
    expect(overlaps).toEqual([]);
    expect(await ads.serve('leaderboard', category)).toBeNull();

    const token = campaign.reportPath!.split('/').pop()!;
    const report = await ads.report(token);
    expect(report?.state).toBe('scheduled');
    expect(report?.advertiserName).toBe('Banco Teste');
  });

  it('serves a running campaign, counts people but not robots, and reports it', async () => {
    const category = `teste-${randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const { campaign } = await ads.createByStaff(input(category, now - day, now + day));
    expect((await ads.serve('leaderboard', category, false))?.id).toBe(campaign.id);
    expect((await ads.serve('leaderboard', category))?.id).toBe(campaign.id);
    expect(await ads.recordClick(campaign.id, false)).toBe('https://example.com/');
    expect(await ads.recordClick(campaign.id)).toBe('https://example.com/');

    const report = await ads.report(campaign.reportPath!.split('/').pop()!);
    expect(report).toMatchObject({ state: 'live', impressions: 1, clicks: 1 });
  });

  it('names the campaign already sold in the same slot and dates', async () => {
    const category = `teste-${randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const first = await ads.createByStaff(input(category, now + day, now + 10 * day, 'Banco A'));
    const second = await ads.createByStaff(
      input(category, now + 5 * day, now + 20 * day, 'Banco B'),
    );
    expect(second.overlaps.map((o) => o.id)).toEqual([first.campaign.id]);
    const later = await ads.createByStaff(
      input(category, now + 11 * day, now + 12 * day, 'Banco C'),
    );
    expect(later.overlaps.map((o) => o.advertiserName)).toEqual(['Banco B']);
  });

  it('refuses dates that make no sense', async () => {
    const now = Date.now();
    await expect(ads.createByStaff(input('x', now + day, now))).rejects.toBeInstanceOf(AdError);
    await expect(ads.createByStaff(input('x', now - 3 * day, now - day))).rejects.toBeInstanceOf(
      AdError,
    );
    await expect(
      ads.createByStaff({ ...input('x', now, now + day), startsAt: 'amanhã' }),
    ).rejects.toBeInstanceOf(AdError);
  });

  it('answers nothing for an unknown or malformed token', async () => {
    expect(await ads.report('a'.repeat(43))).toBeNull();
    expect(await ads.report('../../etc')).toBeNull();
  });
});
