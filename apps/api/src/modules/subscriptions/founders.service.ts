import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import { product } from '../../db/schema/catalog.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import type { Db } from '../../db/types.js';
import { AuthService } from '../auth/auth.service.js';
import { planByCode } from './plans.js';
import {
  REFUSAL_MESSAGE,
  claimRefusal,
  founderOffer,
  founderProUntil,
  type ClaimRefusal,
} from './founders.js';

export interface FounderStatus {
  slots: number;
  taken: number;
  days: number;
  endsAt: Date;
  open: boolean;
  /** The caller's founder number; null when not a founder or not signed in. */
  mine: number | null;
  /** Why the caller cannot claim now; null when they can (or are not signed in). */
  refusal: ClaimRefusal | null;
}

/** "Loja fundadora" (GROW-09): see founders.ts for the rules. */
@Injectable()
export class FoundersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly auth: AuthService,
  ) {}

  private async taken(db: Db = this.db): Promise<number> {
    const r = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(vendor)
      .where(isNotNull(vendor.founderNumber));
    return r[0]?.n ?? 0;
  }

  private async shopOf(token: string | null): Promise<{
    id: string;
    founderNumber: number | null;
    proUntil: Date | null;
    proPlan: string | null;
    activeListings: number;
  } | null> {
    let userId: string;
    try {
      userId = (await this.auth.me(token)).id;
    } catch {
      return null;
    }
    const row = (
      await this.db
        .select({
          id: vendor.id,
          founderNumber: vendor.founderNumber,
          proUntil: vendor.proUntil,
          proPlan: vendor.proPlan,
          activeListings: sql<number>`(select count(*)::int from ${product} p where p.vendor_id = ${vendor.id} and p.status = 'active')`,
        })
        .from(vendorUser)
        .innerJoin(vendor, eq(vendor.id, vendorUser.vendorId))
        .where(and(eq(vendorUser.userId, userId), sql`${vendorUser.role} in ('owner','manager')`))
        .limit(1)
    )[0];
    return row ?? null;
  }

  async status(token: string | null): Promise<FounderStatus> {
    const offer = founderOffer();
    const taken = await this.taken();
    const now = new Date();
    const open = now <= offer.endsAt && taken < offer.slots;
    const shop = token ? await this.shopOf(token) : null;
    return {
      slots: offer.slots,
      taken,
      days: offer.days,
      endsAt: offer.endsAt,
      open,
      mine: shop?.founderNumber ?? null,
      refusal: shop
        ? claimRefusal({
            offer,
            taken,
            now,
            founderNumber: shop.founderNumber,
            activeListings: shop.activeListings,
          })
        : token
          ? 'no_listing'
          : null,
    };
  }

  /** Takes the next founder number for the caller's shop and gives the Pro days. */
  async claim(token: string | null): Promise<FounderStatus> {
    try {
      await this.auth.me(token);
    } catch {
      throw new UnauthorizedException({ message: 'Inicie sessão para continuar.' });
    }
    const shop = await this.shopOf(token);
    if (!shop) {
      throw new NotFoundException({ message: REFUSAL_MESSAGE.no_listing, code: 'no_listing' });
    }
    const offer = founderOffer();
    const plan = planByCode('pro_loja')!;
    await this.db.transaction(async (tx) => {
      // One claim at a time, so two shops never get the same number.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('nhonga:founders'))`);
      const fresh = (
        await tx
          .select({
            founderNumber: vendor.founderNumber,
            proUntil: vendor.proUntil,
            proPlan: vendor.proPlan,
          })
          .from(vendor)
          .where(eq(vendor.id, shop.id))
          .limit(1)
          // A Pro plan bought at the same moment must not lose its days.
          .for('update')
      )[0]!;
      const taken = await this.taken(tx as unknown as Db);
      const now = new Date();
      const refusal = claimRefusal({
        offer,
        taken,
        now,
        founderNumber: fresh.founderNumber,
        activeListings: shop.activeListings,
      });
      if (refusal)
        throw new ConflictException({ message: REFUSAL_MESSAGE[refusal], code: refusal });
      // A shop on a bigger plan keeps it; otherwise it becomes Pro Loja.
      const keepPlan =
        fresh.proPlan === 'pro_stand' && (fresh.proUntil?.getTime() ?? 0) > now.getTime();
      await tx
        .update(vendor)
        .set({
          founderNumber: taken + 1,
          proPlan: keepPlan ? fresh.proPlan : plan.code,
          proUntil: founderProUntil(fresh.proUntil, now, offer.days),
          boostCredits: sql`${vendor.boostCredits} + ${plan.monthlyBoosts}`,
          updatedAt: now,
        })
        .where(eq(vendor.id, shop.id));
    });
    return this.status(token);
  }
}
