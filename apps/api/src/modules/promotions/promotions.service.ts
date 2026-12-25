import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db, Tx } from '../../db/types.js';
import { product } from '../../db/schema/catalog.js';
import { productPromotion, promotionPlan } from '../../db/schema/promotions.js';

export class PromotionError extends Error {
  constructor(
    message: string,
    readonly code: 'invalid_input' | 'not_found' | 'unavailable',
  ) {
    super(message);
    this.name = 'PromotionError';
  }
}

export interface PlanDto {
  code: string;
  name: string;
  kind: 'feature' | 'bump';
  priceCents: number;
  durationDays: number;
}
export interface ReceiptDto {
  id: string;
  productSlug: string;
  productTitle: string;
  planCode: string;
  planName: string;
  amountCents: number;
  paymentMethod: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
}

@Injectable()
export class PromotionsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listPlans(lang: 'pt' | 'en'): Promise<PlanDto[]> {
    const rows = await this.db
      .select()
      .from(promotionPlan)
      .where(eq(promotionPlan.isActive, true))
      .orderBy(asc(promotionPlan.sortOrder));
    return rows.map((p) => ({
      code: p.code,
      name: lang === 'en' ? p.nameEn : p.namePt,
      kind: p.kind as 'feature' | 'bump',
      priceCents: p.priceCents,
      durationDays: p.durationDays,
    }));
  }

  /** Look up an active plan's pricing (for a wallet-paid boost). */
  async planFor(code: string): Promise<{
    code: string;
    name: string;
    kind: 'feature' | 'bump';
    priceCents: number;
    durationDays: number;
  } | null> {
    const p = (
      await this.db.select().from(promotionPlan).where(eq(promotionPlan.code, code)).limit(1)
    )[0];
    if (!p || !p.isActive) return null;
    return {
      code: p.code,
      name: p.namePt,
      kind: p.kind as 'feature' | 'bump',
      priceCents: Number(p.priceCents),
      durationDays: p.durationDays,
    };
  }

  /** Apply a plan to a listing and record the receipt. Used after the wallet
   *  has already settled payment, so no payment provider is involved here. */
  async applyToProduct(
    productId: string,
    planCode: string,
    paymentMethod: string,
    /** The purchase it belongs to, so the charge and the highlight stand together. */
    tx?: Tx,
  ): Promise<{ endsAt: Date | null; planName: string }> {
    const db = tx ?? this.db;
    const plan = (
      await db.select().from(promotionPlan).where(eq(promotionPlan.code, planCode)).limit(1)
    )[0];
    if (!plan || !plan.isActive)
      throw new PromotionError('Plano de destaque não encontrado.', 'not_found');
    const id = randomUUID();
    const startsAt = new Date();
    // A highlight bought while another still runs adds its days to what is left.
    const current =
      plan.kind === 'feature'
        ? (
            await db
              .select({ until: product.featuredUntil })
              .from(product)
              .where(eq(product.id, productId))
          )[0]?.until
        : null;
    const base = Math.max(startsAt.getTime(), current?.getTime() ?? 0);
    const endsAt = plan.kind === 'feature' ? new Date(base + plan.durationDays * 86_400_000) : null;
    await db.insert(productPromotion).values({
      id,
      productId,
      planCode: plan.code,
      amountCents: plan.priceCents,
      paymentMethod,
      status: 'active',
      startsAt,
      endsAt,
    });
    if (plan.kind === 'feature') {
      await db
        .update(product)
        .set({ featuredUntil: endsAt, bumpedAt: startsAt })
        .where(eq(product.id, productId));
    } else {
      await db.update(product).set({ bumpedAt: startsAt }).where(eq(product.id, productId));
    }
    return { endsAt, planName: plan.namePt };
  }

  async receipt(id: string): Promise<ReceiptDto> {
    const row = (
      await this.db
        .select({
          id: productPromotion.id,
          planCode: productPromotion.planCode,
          amountCents: productPromotion.amountCents,
          paymentMethod: productPromotion.paymentMethod,
          status: productPromotion.status,
          startsAt: productPromotion.startsAt,
          endsAt: productPromotion.endsAt,
          createdAt: productPromotion.createdAt,
          slug: product.slug,
          title: product.titlePt,
          planName: promotionPlan.namePt,
        })
        .from(productPromotion)
        .innerJoin(product, eq(productPromotion.productId, product.id))
        .innerJoin(promotionPlan, eq(productPromotion.planCode, promotionPlan.code))
        .where(eq(productPromotion.id, id))
        .limit(1)
    )[0];
    if (!row) throw new PromotionError('Destaque não encontrado.', 'not_found');
    return {
      id: row.id,
      productSlug: row.slug,
      productTitle: row.title,
      planCode: row.planCode,
      planName: row.planName,
      amountCents: row.amountCents,
      paymentMethod: row.paymentMethod,
      status: row.status,
      startsAt: row.startsAt?.toISOString() ?? null,
      endsAt: row.endsAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** Admin-lite: active promotions with their listing, for the ops view (E4). */
  async listActive(): Promise<ReceiptDto[]> {
    const rows = await this.db
      .select({ id: productPromotion.id })
      .from(productPromotion)
      .where(and(eq(productPromotion.status, 'active')))
      .orderBy(desc(productPromotion.createdAt))
      .limit(100);
    return Promise.all(rows.map((r) => this.receipt(r.id)));
  }
}
