import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { and, isNotNull, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import { vendor } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { jobsInApi } from '../../jobs/jobs-in-api.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { GRACE_DAYS, planByCode } from '../subscriptions/plans.js';

/** Days before the end of a plan at which the seller is reminded. */
export const PRO_REMINDER_DAYS = 3;

const HREF = '/vender/planos';

function day(d: Date): string {
  return d.toLocaleDateString('pt-PT', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Maputo',
  });
}

/**
 * Nhonga Pro renewal notices (PRO-04). A plan does not renew by itself: the
 * seller pays again from the wallet. Without a notice the plan simply lapses
 * and listings above the free limit stop being accepted, which reads as a bug.
 *
 * Two notices per paid period, each sent once: three days before the end, and
 * when it has ended. The claim is one UPDATE ... RETURNING, so two API tasks
 * running the sweep at the same time cannot both send.
 */
@Injectable()
export class ProReminders implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('ProReminders');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly notifications: NotificationsService,
  ) {}

  /** Sends what is due now; returns how many notices of each kind. */
  async sweep(): Promise<{ ending: number; ended: number }> {
    const ending = await this.db
      .update(vendor)
      .set({ proRemindedFor: sql`${vendor.proUntil}` })
      .where(
        and(
          isNotNull(vendor.proUntil),
          sql`${vendor.proUntil} > now()`,
          sql`${vendor.proUntil} <= now() + make_interval(days => ${PRO_REMINDER_DAYS})`,
          sql`${vendor.proRemindedFor} is distinct from ${vendor.proUntil}`,
        ),
      )
      .returning({ id: vendor.id, proUntil: vendor.proUntil, proPlan: vendor.proPlan });
    for (const v of ending) {
      const name = planByCode(v.proPlan ?? 'pro_loja')?.namePt ?? 'Nhonga Pro';
      await this.notifications.notifyVendorOwners(v.id, {
        type: 'pro',
        title: `O seu plano ${name} termina a ${day(v.proUntil!)}`,
        body: 'Renove a partir da carteira para manter os limites e o selo.',
        href: HREF,
      });
    }

    // Only plans that ended in the last week: an old lapsed plan gets no notice
    // the first time this job runs.
    const ended = await this.db
      .update(vendor)
      .set({ proEndedNotifiedFor: sql`${vendor.proUntil}` })
      .where(
        and(
          isNotNull(vendor.proUntil),
          sql`${vendor.proUntil} <= now()`,
          sql`${vendor.proUntil} > now() - interval '7 days'`,
          sql`${vendor.proEndedNotifiedFor} is distinct from ${vendor.proUntil}`,
        ),
      )
      .returning({ id: vendor.id, proPlan: vendor.proPlan });
    for (const v of ended) {
      const name = planByCode(v.proPlan ?? 'pro_loja')?.namePt ?? 'Nhonga Pro';
      await this.notifications.notifyVendorOwners(v.id, {
        type: 'pro',
        title: `O seu plano ${name} terminou`,
        body: `Tem ${GRACE_DAYS} dias para renovar sem perder os limites do plano. Os anúncios publicados continuam no ar.`,
        href: HREF,
      });
    }
    return { ending: ending.length, ended: ended.length };
  }

  onApplicationBootstrap(): void {
    // With JOBS_IN_API=false the scheduled jobs task does this instead (ARC-02).
    if (process.env['NODE_ENV'] === 'test' || !jobsInApi()) return;
    const run = () =>
      void this.sweep()
        .then(
          (r) =>
            (r.ending > 0 || r.ended > 0) &&
            this.log.log(`pro_reminders ending=${r.ending} ended=${r.ended}`),
        )
        .catch((e: unknown) => this.log.warn(`pro reminders failed: ${String(e)}`));
    this.timer = setInterval(run, 6 * 3_600_000);
    this.timer.unref();
    run();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
