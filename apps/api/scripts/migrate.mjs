// Container start-up migrations: drizzle's journaled migrations, then the
// hand-written ones. Runs before the API (see Dockerfile CMD). A Postgres
// advisory lock makes concurrent starts (several ECS tasks at once) take turns,
// so each migration runs exactly once. Exits non-zero on failure, so a task
// with a broken migration never starts serving.
//
//   DATABASE_URL=... node scripts/migrate.mjs
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { applyManualMigrations } from './manual-migrations.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..', 'drizzle');
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('migrate: DATABASE_URL is not set');
  process.exit(1);
}
const LOCK_KEY = 7_204_331_901; // arbitrary, fixed: "nhonga migrations"
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  await sql`select pg_advisory_lock(${LOCK_KEY})`;
  await migrate(drizzle(sql), { migrationsFolder: dir });
  console.log('migrate: drizzle migrations up to date');
  await applyManualMigrations(sql, dir, (m) => console.log(`migrate: ${m}`));
  await seedDemoIfRequested(sql);
  await applyReferenceData(sql);
  console.log('migrate: done');
} catch (e) {
  console.error(`migrate: FAILED: ${e.message}`);
  process.exitCode = 1;
} finally {
  await sql`select pg_advisory_unlock(${LOCK_KEY})`.catch(() => {});
  await sql.end();
}

/**
 * Staging only: load the demo catalogue into a brand-new database, so a fresh
 * environment has something to browse. seed.sql TRUNCATEs the catalogue and
 * users, so it runs only when nobody and nothing is there yet (no users, shops
 * or listings), and never when NODE_ENV is production. Categories do not count:
 * an earlier start may have put the reference data in place already (GCP-02).
 */
async function seedDemoIfRequested(db) {
  if (process.env.SEED_DEMO !== '1') return;
  if (process.env.NODE_ENV === 'production') {
    console.log('migrate: SEED_DEMO ignored in production');
    return;
  }
  const [{ users, vendors, products }] = await db`
    select (select count(*) from app_user)::int as users,
           (select count(*) from vendor)::int as vendors,
           (select count(*) from product)::int as products`;
  if (users > 0 || vendors > 0 || products > 0) {
    console.log('migrate: demo seed skipped (database already has data)');
    return;
  }
  for (const file of ['seed.sql', 'districts.sql']) {
    await db.unsafe(await readFile(join(here, file), 'utf8'));
    console.log(`migrate: demo seed applied (${file})`);
  }
  // The corrected demo photos are migrations, which ran before the seed: put
  // them on the listings that have just arrived.
  const photos = (await readdir(dir)).filter((f) => /_demo_(phone_)?photos?(_\d+)?\.sql$/.test(f));
  for (const file of photos.sort()) {
    await db.unsafe(await readFile(join(dir, file), 'utf8'));
  }
  console.log(`migrate: demo photos corrected (${photos.length} files)`);
}

/**
 * Provinces, districts, categories and their fields, promotion plans: the site
 * cannot take a listing without them. Existing rows are never changed. The
 * database tests build their own, so they go without.
 */
async function applyReferenceData(db) {
  if (process.env.NODE_ENV === 'test') return;
  for (const file of ['reference.sql', 'districts.sql']) {
    await db.unsafe(await readFile(join(here, file), 'utf8'));
  }
  console.log('migrate: reference data in place');
}
