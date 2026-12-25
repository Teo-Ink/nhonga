import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db, Tx } from '../../db/types.js';
import { wallet, walletTransaction } from '../../db/schema/wallet.js';
import { vendor, vendorUser } from '../../db/schema/vendors.js';
import { product } from '../../db/schema/catalog.js';
import type { AppConfig } from '../../config/config.schema.js';
import { AuthService } from '../auth/auth.service.js';
import { PromotionsService } from '../promotions/promotions.service.js';
import { PACKAGES, packageById, type WalletPackage } from './packages.js';
import {
  AI_VISIBILITY,
  aiVisibilityPriceCents,
  limitsFor,
  periodPriceCents,
  planByCode,
} from '../subscriptions/plans.js';

export { packageById, type WalletPackage };

export interface WalletTx {
  id: string;
  kind: string;
  amountCents: number;
  points: number;
  description: string;
  createdAt: string;
}

export interface WalletView {
  hasShop: boolean;
  shopName: string | null;
  balanceCents: number;
  points: number;
  /** "Loja Pro" subscription: active flag + expiry (ISO) when active. */
  isPro: boolean;
  proUntil: string | null;
  /** "Visibilidade IA" (AI-08) active until, or null. */
  aiUnlimitedUntil: string | null;
  transactions: WalletTx[];
  /** Nhonga Pro plan code while the plan is active, else null. */
  proPlan: string | null;
  /** 7-day highlights included in the plan and still unused. */
  boostCredits: number;
  /** Active-listing limits that apply now; null = unlimited. */
  listingLimit: number | null;
  restrictedLimit: number | null;
  /** Photos allowed on one listing under the current plan. */
  photoLimit: number;
}

/** Loja Pro subscription: monthly price and duration. */
const PRO_DAYS = 30;
/** The promotion plan a Nhonga Pro highlight credit pays for (7 days). */
const CREDIT_PLAN_CODE = 'destaque';

export interface BoostResult {
  wallet: WalletView;
  planName: string;
  endsAt: string | null;
}

// Prepaid seller packages. Buying one credits balance (+ a bonus) and loyalty
// points. Demo payment: the balance is real and persisted, but no money moves.

export const MAX_TOPUP_CENTS = 10_000_000; // 100 000 MT per top-up

// Points cost of a bump plan: 1 point ≈ 1 MT of the plan's price.
const pointsCostOf = (priceCents: number): number => Math.max(1, Math.round(priceCents / 100));

// A promotion plan as the wallet presents it: feature plans cost balance,
// bump plans cost loyalty points.
export interface BoostPlanDto {
  code: string;
  name: string;
  kind: 'feature' | 'bump';
  priceCents: number;
  pointsCost: number;
  durationDays: number;
}

@Injectable()
export class WalletService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly auth: AuthService,
    private readonly promotions: PromotionsService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /**
   * The instant top-up and package endpoints credit money without a payment.
   * They exist only for the mock/dev flow; with real payments, money enters
   * through the hosted checkout (modules/checkout) instead.
   */
  private assertMockPayments(): void {
    if (this.config.get('paymentsMode', { infer: true }) !== 'mock') {
      throw new ForbiddenException(
        'Carregue a carteira pelo pagamento seguro, em Vender → Carteira.',
      );
    }
  }

  /**
   * Take `cents` of balance and/or `points` in one conditional UPDATE, so two
   * concurrent purchases can never push the wallet below zero.
   */
  private async debit(tx: Tx, vendorId: string, cents: number, points: number): Promise<boolean> {
    const rows = await tx
      .update(wallet)
      .set({
        balanceCents: sql`${wallet.balanceCents} - ${cents}`,
        points: sql`${wallet.points} - ${points}`,
        updatedAt: sql`now()`,
      })
      .where(
        and(
          eq(wallet.vendorId, vendorId),
          sql`${wallet.balanceCents} >= ${cents}`,
          sql`${wallet.points} >= ${points}`,
        ),
      )
      .returning({ vendorId: wallet.vendorId });
    return rows.length > 0;
  }

  /**
   * One purchase paid from the wallet: charge, delivery and the line in the
   * statement are saved together or not at all. The shop's row is locked first,
   * so purchases made at the same moment (two tabs, two phones) run one after
   * the other and each adds its own days.
   */
  private async purchaseTx(vendorId: string, work: (tx: Tx) => Promise<void>): Promise<void> {
    await this.ensureWallet(vendorId);
    await this.db.transaction(async (tx) => {
      await tx.select({ id: vendor.id }).from(vendor).where(eq(vendor.id, vendorId)).for('update');
      await work(tx);
    });
  }

  packages(): readonly WalletPackage[] {
    return PACKAGES;
  }

  /** Promotion plans, priced the way the wallet charges them (balance vs points). */
  async boostPlans(lang: 'pt' | 'en'): Promise<BoostPlanDto[]> {
    const plans = await this.promotions.listPlans(lang);
    return plans.map((p) => ({
      code: p.code,
      name: p.name,
      kind: p.kind,
      priceCents: p.kind === 'feature' ? p.priceCents : 0,
      pointsCost: p.kind === 'bump' ? pointsCostOf(p.priceCents) : 0,
      durationDays: p.durationDays,
    }));
  }

  /** The signed-in user's shop (first vendor they own), or null. */
  private async vendorOf(token: string | null): Promise<{ id: string; name: string } | null> {
    if (!token) return null;
    let userId: string;
    try {
      userId = (await this.auth.me(token)).id;
    } catch {
      return null;
    }
    const row = (
      await this.db
        .select({ id: vendor.id, name: vendor.displayName })
        .from(vendorUser)
        .innerJoin(vendor, eq(vendor.id, vendorUser.vendorId))
        .where(eq(vendorUser.userId, userId))
        .limit(1)
    )[0];
    return row ?? null;
  }

  private async ensureWallet(vendorId: string): Promise<void> {
    await this.db.insert(wallet).values({ vendorId }).onConflictDoNothing();
  }

  private async snapshot(vendorId: string, shopName: string): Promise<WalletView> {
    await this.ensureWallet(vendorId);
    const w = (await this.db.select().from(wallet).where(eq(wallet.vendorId, vendorId)))[0];
    const v = (
      await this.db
        .select({
          proUntil: vendor.proUntil,
          proPlan: vendor.proPlan,
          aiUntil: vendor.aiUnlimitedUntil,
          boostCredits: vendor.boostCredits,
          giftBoosts: vendor.giftBoosts,
        })
        .from(vendor)
        .where(eq(vendor.id, vendorId))
    )[0];
    const proActive = v?.proUntil != null && v.proUntil.getTime() > Date.now();
    const limits = limitsFor(v?.proPlan, v?.proUntil);
    const txs = await this.db
      .select()
      .from(walletTransaction)
      .where(eq(walletTransaction.vendorId, vendorId))
      .orderBy(desc(walletTransaction.createdAt))
      .limit(10);
    return {
      hasShop: true,
      shopName,
      balanceCents: Number(w?.balanceCents ?? 0),
      points: w?.points ?? 0,
      isPro: proActive,
      proUntil: proActive ? v!.proUntil!.toISOString() : null,
      aiUnlimitedUntil:
        v?.aiUntil != null && v.aiUntil.getTime() > Date.now() ? v.aiUntil.toISOString() : null,
      proPlan: proActive ? (planByCode(v!.proPlan ?? 'pro_loja')?.code ?? null) : null,
      boostCredits: (proActive ? (v!.boostCredits ?? 0) : 0) + (v?.giftBoosts ?? 0),
      listingLimit: limits.listingLimit,
      restrictedLimit: limits.restrictedLimit,
      photoLimit: limits.photoLimit,
      transactions: txs.map((t) => ({
        id: t.id,
        kind: t.kind,
        amountCents: Number(t.amountCents),
        points: t.points,
        description: t.description,
        createdAt: t.createdAt.toISOString(),
      })),
    };
  }

  async get(token: string | null): Promise<WalletView> {
    const v = await this.vendorOf(token);
    if (!v) {
      return {
        hasShop: false,
        shopName: null,
        balanceCents: 0,
        points: 0,
        isPro: false,
        proUntil: null,
        aiUnlimitedUntil: null,
        proPlan: null,
        boostCredits: 0,
        listingLimit: limitsFor(null, null).listingLimit,
        restrictedLimit: limitsFor(null, null).restrictedLimit,
        photoLimit: limitsFor(null, null).photoLimit,
        transactions: [],
      };
    }
    return this.snapshot(v.id, v.name);
  }

  async topup(token: string | null, amountCents: number): Promise<WalletView> {
    this.assertMockPayments();
    const v = await this.requireVendor(token);
    const amount = Math.round(amountCents);
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_TOPUP_CENTS) {
      throw new BadRequestException('Montante inválido.');
    }
    await this.ensureWallet(v.id);
    await this.db
      .update(wallet)
      .set({ balanceCents: sql`${wallet.balanceCents} + ${amount}`, updatedAt: sql`now()` })
      .where(eq(wallet.vendorId, v.id));
    await this.db.insert(walletTransaction).values({
      vendorId: v.id,
      kind: 'topup',
      amountCents: amount,
      points: 0,
      description: 'Carregamento de saldo',
    });
    return this.snapshot(v.id, v.name);
  }

  async purchase(token: string | null, packageId: string): Promise<WalletView> {
    this.assertMockPayments();
    const v = await this.requireVendor(token);
    const pkg = PACKAGES.find((p) => p.id === packageId);
    if (!pkg) throw new BadRequestException('Pacote inválido.');
    await this.ensureWallet(v.id);
    await this.db
      .update(wallet)
      .set({
        balanceCents: sql`${wallet.balanceCents} + ${pkg.balanceCents}`,
        points: sql`${wallet.points} + ${pkg.points}`,
        updatedAt: sql`now()`,
      })
      .where(eq(wallet.vendorId, v.id));
    await this.db.insert(walletTransaction).values({
      vendorId: v.id,
      kind: 'purchase',
      amountCents: pkg.balanceCents,
      points: pkg.points,
      description: pkg.name,
    });
    return this.snapshot(v.id, v.name);
  }

  /** Spend balance to promote one of the seller's own listings. */
  async boost(
    token: string | null,
    productId: string,
    planCode: string,
    immediateStart = false,
  ): Promise<BoostResult> {
    const v = await this.requireVendor(token);
    if (!productId) throw new BadRequestException('Anúncio inválido.');
    // Ownership: the listing must belong to the caller's shop.
    const owned = (
      await this.db
        .select({ id: product.id })
        .from(product)
        .where(and(eq(product.id, productId), eq(product.vendorId, v.id)))
        .limit(1)
    )[0];
    if (!owned) throw new BadRequestException('Esse anúncio não é da sua loja.');
    const plan = await this.promotions.planFor(planCode);
    if (!plan) throw new BadRequestException('Plano de destaque inválido.');
    let applied: { endsAt: Date | null; planName: string } | undefined;
    await this.purchaseTx(v.id, async (tx) => {
      if (plan.kind === 'bump') {
        // "Subir ao topo" is paid with loyalty points (1 point ≈ 1 MT of price).
        const pts = pointsCostOf(plan.priceCents);
        if (!(await this.debit(tx, v.id, 0, pts))) {
          throw new BadRequestException(
            'Pontos insuficientes. Compra um pacote para ganhar pontos.',
          );
        }
        await tx.insert(walletTransaction).values({
          vendorId: v.id,
          kind: 'spend',
          immediateStart,
          amountCents: 0,
          points: -pts,
          description: `Subir ao topo: ${plan.name}`,
        });
      } else if (plan.code === CREDIT_PLAN_CODE && (await this.spendBoostCredit(tx, v.id))) {
        // A Nhonga Pro plan includes 7-day highlights: use one before balance.
        await tx.insert(walletTransaction).values({
          vendorId: v.id,
          kind: 'spend',
          immediateStart,
          amountCents: 0,
          points: 0,
          description: `Destaque incluído (plano ou convite): ${plan.name}`,
        });
      } else {
        // "Destaque"/"Turbo" are paid with balance.
        if (!(await this.debit(tx, v.id, plan.priceCents, 0))) {
          throw new BadRequestException('Saldo insuficiente. Carregue a sua conta.');
        }
        await tx.insert(walletTransaction).values({
          vendorId: v.id,
          kind: 'spend',
          immediateStart,
          amountCents: -plan.priceCents,
          points: 0,
          description: `Destaque: ${plan.name}`,
        });
      }
      applied = await this.promotions.applyToProduct(productId, planCode, 'wallet', tx);
    });
    return {
      wallet: await this.snapshot(v.id, v.name),
      planName: applied?.planName ?? plan.name,
      endsAt: applied?.endsAt ? applied.endsAt.toISOString() : null,
    };
  }

  /**
   * Take one included highlight, only while the plan is active. One conditional
   * UPDATE, so two requests can never spend the same credit.
   */
  private async spendBoostCredit(tx: Tx, vendorId: string): Promise<boolean> {
    // GROW-08: a highlight earned by inviting a friend goes first, Pro or not.
    const gift = await tx
      .update(vendor)
      .set({ giftBoosts: sql`${vendor.giftBoosts} - 1` })
      .where(and(eq(vendor.id, vendorId), sql`${vendor.giftBoosts} > 0`))
      .returning({ id: vendor.id });
    if (gift.length > 0) return true;
    const rows = await tx
      .update(vendor)
      .set({ boostCredits: sql`${vendor.boostCredits} - 1` })
      .where(
        and(
          eq(vendor.id, vendorId),
          sql`${vendor.boostCredits} > 0`,
          sql`${vendor.proUntil} > now()`,
        ),
      )
      .returning({ id: vendor.id });
    return rows.length > 0;
  }

  /**
   * Subscribe to or renew a Nhonga Pro plan, paid from wallet balance (money
   * enters the wallet through the hosted checkout). Renewing the same plan
   * adds time to what is left; changing plan starts the new one now and keeps
   * the unused highlights.
   */
  async subscribePro(
    token: string | null,
    planCode: string = 'pro_loja',
    months: number = 1,
    immediateStart = false,
  ): Promise<WalletView> {
    const v = await this.requireVendor(token);
    const plan = planByCode(planCode);
    if (!plan) throw new BadRequestException('Plano inválido.');
    const price = periodPriceCents(plan, months);
    if (price === undefined) throw new BadRequestException('Período inválido.');
    await this.purchaseTx(v.id, async (tx) => {
      if (!(await this.debit(tx, v.id, price, 0))) {
        throw new BadRequestException('Saldo insuficiente. Carregue a sua conta.');
      }
      const row = (
        await tx
          .select({ proUntil: vendor.proUntil, proPlan: vendor.proPlan })
          .from(vendor)
          .where(eq(vendor.id, v.id))
      )[0];
      const now = Date.now();
      const active = row?.proUntil != null && row.proUntil.getTime() > now;
      const samePlan = active && planByCode(row?.proPlan ?? 'pro_loja')?.code === plan.code;
      const base = samePlan ? row!.proUntil!.getTime() : now;
      const newUntil = new Date(base + months * PRO_DAYS * 86_400_000);
      await tx
        .update(vendor)
        .set({
          proUntil: newUntil,
          proPlan: plan.code,
          // Highlights of a lapsed plan are gone; those of an active one carry over.
          boostCredits: active
            ? sql`${vendor.boostCredits} + ${plan.monthlyBoosts * months}`
            : plan.monthlyBoosts * months,
        })
        .where(eq(vendor.id, v.id));
      await tx.insert(walletTransaction).values({
        vendorId: v.id,
        kind: 'spend',
        immediateStart,
        amountCents: -price,
        points: 0,
        description: `${plan.namePt} (${months * PRO_DAYS} dias)`,
      });
    });
    return this.snapshot(v.id, v.name);
  }

  /**
   * "Visibilidade IA" (AI-08): no monthly limit in the Modo IA top 5. Paid from
   * the wallet like a Pro plan; adds 30 days per month bought to what is left.
   */
  async buyAiVisibility(
    token: string | null,
    months: number = 1,
    immediateStart = false,
  ): Promise<WalletView> {
    const v = await this.requireVendor(token);
    const price = aiVisibilityPriceCents(months);
    if (price === undefined) throw new BadRequestException('Período inválido.');
    await this.purchaseTx(v.id, async (tx) => {
      if (!(await this.debit(tx, v.id, price, 0))) {
        throw new BadRequestException('Saldo insuficiente. Carregue a sua conta.');
      }
      const row = (
        await tx.select({ until: vendor.aiUnlimitedUntil }).from(vendor).where(eq(vendor.id, v.id))
      )[0];
      const now = Date.now();
      const base = row?.until != null && row.until.getTime() > now ? row.until.getTime() : now;
      await tx
        .update(vendor)
        .set({ aiUnlimitedUntil: new Date(base + months * AI_VISIBILITY.days * 86_400_000) })
        .where(eq(vendor.id, v.id));
      await tx.insert(walletTransaction).values({
        vendorId: v.id,
        kind: 'spend',
        immediateStart,
        amountCents: -price,
        points: 0,
        description: `${AI_VISIBILITY.namePt} (${months * AI_VISIBILITY.days} dias)`,
      });
    });
    return this.snapshot(v.id, v.name);
  }

  /** The caller's shop, or a 400 when they have none (used by checkout). */
  requireShop(token: string | null): Promise<{ id: string; name: string }> {
    return this.requireVendor(token);
  }

  private async requireVendor(token: string | null): Promise<{ id: string; name: string }> {
    const v = await this.vendorOf(token);
    if (!v) throw new BadRequestException('Crie a sua loja antes de usar a carteira.');
    return v;
  }
}
