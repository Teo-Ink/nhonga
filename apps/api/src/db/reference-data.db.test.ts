import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasTestDb } from '../test/pg.js';

// OPS-12: a brand-new production database must be able to take a listing. The
// categories once existed only in the demo seed, which production never runs.
describe.skipIf(!hasTestDb)('A new production database (Postgres)', () => {
  const name = `nh_ref_${process.pid}`;
  const admin = hasTestDb ? postgres(process.env['TEST_DATABASE_URL'] ?? '', { max: 1 }) : null;
  const url = new URL(process.env['TEST_DATABASE_URL'] ?? 'postgres://localhost/x');
  url.pathname = `/${name}`;
  const migrate = (): string =>
    execFileSync(process.execPath, [join(process.cwd(), 'scripts/migrate.mjs')], {
      env: { ...process.env, NODE_ENV: 'production', SEED_DEMO: '1', DATABASE_URL: url.href },
      encoding: 'utf8',
    });

  beforeAll(async () => {
    await admin?.unsafe(`create database ${name}`);
    migrate();
  });
  afterAll(async () => {
    await admin?.unsafe(`drop database if exists ${name} with (force)`);
    await admin?.end();
  });

  it('has the places, the categories and their fields, and no demo data', async () => {
    const db = postgres(url.href, { max: 1 });
    try {
      const count = async (t: string): Promise<number> =>
        Number((await db.unsafe(`select count(*)::int as n from ${t}`))[0]?.['n']);
      expect(await count('province')).toBe(11);
      expect(await count('district')).toBeGreaterThan(60);
      expect(await count('promotion_plan')).toBe(3);
      expect(await count('product')).toBe(0);
      expect(await count('app_user')).toBe(0);
      const cats = await db`
        select c.slug, count(a.id)::int as fields from category c
        left join category_attribute a on a.category_id = c.id
        group by c.slug, c.sort_order order by c.sort_order`;
      expect(cats).toHaveLength(10);
      // The three the site launches with come first, each with its own fields.
      expect(cats.slice(0, 3).map((c) => c['slug'])).toEqual(['telemoveis', 'beleza', 'moda']);
      for (const c of cats.slice(0, 3)) expect(c['fields']).toBeGreaterThan(2);

      // A change made later survives the next start.
      await db`update category set name_pt = 'Outro nome' where slug = 'casa'`;
      migrate();
      const [casa] = await db`select name_pt from category where slug = 'casa'`;
      expect(casa?.['name_pt']).toBe('Outro nome');
    } finally {
      await db.end();
    }
  });
});
