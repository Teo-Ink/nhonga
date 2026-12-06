import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { vendor } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { hasTestDb, migrateTestDb, openTestDb } from '../../test/pg.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { ProReminders } from './pro-reminders.js';

const DAY = 86_400_000;

describe.skipIf(!hasTestDb)('ProReminders (Postgres)', () => {
  let db: Db;
  let close: () => Promise<void>;
  beforeAll(() => {
    migrateTestDb();
    ({ db, close } = openTestDb());
  });
  afterAll(async () => close());

  const mkVendor = async (proUntil: Date | null) => {
    const id = randomUUID();
    await db.insert(vendor).values({
      id,
      slug: `pror-${id.slice(0, 8)}`,
      legalName: 'P',
      displayName: 'P',
      vendorType: 'individual',
      status: 'active',
      proUntil,
      proPlan: proUntil ? 'pro_loja' : null,
    });
    return id;
  };

  it('reminds once three days before the end, once after it, and again after a renewal', async () => {
    const sent: { vendorId: string; title: string }[] = [];
    const notifications = {
      notifyVendorOwners: async (vendorId: string, n: { title: string }) => {
        sent.push({ vendorId, title: n.title });
      },
    } as unknown as NotificationsService;
    const job = new ProReminders(db, notifications);
    const of = (id: string) => sent.filter((s) => s.vendorId === id).map((s) => s.title);

    const soon = await mkVendor(new Date(Date.now() + 2 * DAY));
    const far = await mkVendor(new Date(Date.now() + 20 * DAY));
    const justEnded = await mkVendor(new Date(Date.now() - 1 * DAY));
    const longEnded = await mkVendor(new Date(Date.now() - 60 * DAY));
    const never = await mkVendor(null);

    await job.sweep();
    await job.sweep();

    expect(of(soon)).toHaveLength(1);
    expect(of(soon)[0]).toMatch(/termina a/);
    expect(of(justEnded)).toEqual(['O seu plano Pro Loja terminou']);
    expect(of(far)).toEqual([]);
    expect(of(longEnded)).toEqual([]);
    expect(of(never)).toEqual([]);

    // Renewed for another month, then that period comes to its last days.
    await db
      .update(vendor)
      .set({ proUntil: new Date(Date.now() + 1 * DAY) })
      .where(eq(vendor.id, soon));
    await job.sweep();
    expect(of(soon)).toHaveLength(2);
  });
});
