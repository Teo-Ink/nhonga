import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { jobsInApi } from '../../jobs/jobs-in-api.js';
import { checkoutIntent } from '../../db/schema/checkout.js';
import { wallet, walletTransaction } from '../../db/schema/wallet.js';
import { MAX_TOPUP_CENTS, WalletService, packageById } from '../wallet/wallet.service.js';
import { creditFor } from './checkout.credit.js';

export { creditFor };
import { buildCheckoutSetup, type CheckoutSetup } from './checkout.config.js';
import {
  GatewayUnavailableError,
  PAY_METHODS,
  type CheckoutGateway,
  type FetchLike,
  type GatewayId,
  type RefundResult,
  type PayMethod,
} from './checkout.types.js';

export const CHECKOUT_SETUP = Symbol('CHECKOUT_SETUP');

/** Unpaid intents give up after this long (PawaPay's page itself lasts 15 min). */
export const INTENT_TTL_MS = 30 * 60_000;
const MIN_TOPUP_CENTS = 1_000; // 10 MT
const MAX_OPEN_PER_VENDOR = 5;
const SWEEP_EVERY_MS = 60_000;

export interface CheckoutView {
  id: string;
  status: 'pending' | 'paid' | 'failed' | 'expired' | 'review';
  purpose: string;
  amountCents: number;
  method: string;
  gateway: string;
  checkoutUrl: string | null;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
}

type Intent = typeof checkoutIntent.$inferSelect;

export function checkoutSetupFromEnv(): CheckoutSetup {
  return buildCheckoutSetup(process.env, fetch as unknown as FetchLike);
}

/** Where the payer comes back after the provider's page. */
export type ReturnTo = 'web' | 'app';

/**
 * Hosted checkout: create a payment at the gateway, send the buyer to its page,
 * and credit the wallet exactly once when the gateway confirms.
 *
 * - Webhooks are hints; the outcome always comes from the gateway's status API.
 * - Settlement is a single conditional UPDATE (pending/expired → paid) in the
 *   same transaction as the wallet credit, so a webhook, a poll and the sweep
 *   racing each other still credit once.
 * - A paid amount that differs from the intent goes to 'review', not the wallet.
 * - If the primary gateway is unreachable (network/5xx), the backup is tried.
 */
@Injectable()
export class CheckoutService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Checkout');
  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly wallets: WalletService,
    @Inject(CHECKOUT_SETUP) private readonly setup: CheckoutSetup,
  ) {}

  onModuleInit(): void {
    this.log.log(`mode=${this.setup.mode} gateways=${this.setup.chain.map((g) => g.id).join('→')}`);
    // With JOBS_IN_API=false the scheduled jobs task sweeps instead (ARC-02).
    if (!jobsInApi()) return;
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_EVERY_MS);
    this.sweepTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  /** Which wallets can be offered right now (for the method picker). */
  methods(): { mode: string; methods: PayMethod[] } {
    const set = new Set<PayMethod>();
    for (const g of this.setup.chain) for (const m of g.methods) set.add(m);
    return { mode: this.setup.mode, methods: PAY_METHODS.filter((m) => set.has(m)) };
  }

  async startTopup(
    token: string | null,
    amountCents: number,
    method: string,
    returnTo: ReturnTo = 'web',
  ): Promise<CheckoutView> {
    if (!token) throw new UnauthorizedException('Inicie sessão para carregar a carteira.');
    const shop = await this.wallets.requireShop(token);
    const amount = Math.round(amountCents);
    if (!Number.isFinite(amount) || amount < MIN_TOPUP_CENTS || amount > MAX_TOPUP_CENTS) {
      throw new BadRequestException('Montante inválido (mínimo 10 MT, máximo 100 000 MT).');
    }
    return this.start(shop.id, 'wallet_topup', amount, method, {}, 'Carregamento Nhonga', returnTo);
  }

  /** Buy a wallet package (balance + bonus + points), credited once paid. */
  async startPackage(
    token: string | null,
    packageId: string,
    method: string,
    returnTo: ReturnTo = 'web',
  ): Promise<CheckoutView> {
    if (!token) throw new UnauthorizedException('Inicie sessão para comprar um pacote.');
    const shop = await this.wallets.requireShop(token);
    const pkg = packageById(packageId);
    if (!pkg) throw new BadRequestException('Pacote inválido.');
    return this.start(
      shop.id,
      'wallet_package',
      pkg.priceCents,
      method,
      { packageId: pkg.id },
      pkg.name,
      returnTo,
    );
  }

  private async start(
    vendorId: string,
    purpose: 'wallet_topup' | 'wallet_package',
    amount: number,
    method: string,
    payload: Record<string, unknown>,
    description: string,
    returnTo: ReturnTo = 'web',
  ): Promise<CheckoutView> {
    if (!PAY_METHODS.includes(method as PayMethod)) {
      throw new BadRequestException('Método de pagamento inválido.');
    }
    const payMethod = method as PayMethod;
    const candidates = this.setup.chain.filter((g) => g.methods.includes(payMethod));
    if (candidates.length === 0) {
      throw new BadRequestException('Esse método de pagamento ainda não está disponível.');
    }

    const open = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(checkoutIntent)
      .where(
        and(
          eq(checkoutIntent.vendorId, vendorId),
          eq(checkoutIntent.status, 'pending'),
          sql`${checkoutIntent.createdAt} > now() - interval '30 minutes'`,
        ),
      );
    if ((open[0]?.n ?? 0) >= MAX_OPEN_PER_VENDOR) {
      throw new BadRequestException(
        'Tem pagamentos por concluir. Termine-os ou aguarde alguns minutos.',
      );
    }

    const id = randomUUID();
    const first = candidates[0] as CheckoutGateway;
    await this.db.insert(checkoutIntent).values({
      id,
      purpose,
      vendorId,
      payload,
      amountCents: amount,
      method: payMethod,
      gateway: first.id,
    });

    let lastError: unknown = null;
    for (const gw of candidates) {
      try {
        const created = await gw.create({
          intentId: id,
          amountCents: amount,
          method: payMethod,
          description,
          // The app has no website session, so its payers come back to a page
          // that needs none and hands them back to the app (phone test, 8 Dec).
          returnUrl:
            returnTo === 'app'
              ? `${this.setup.publicWebUrl}/pagamento/app/${id}`
              : `${this.setup.publicWebUrl}/pagamento/${id}`,
          webhookUrl: `${this.setup.publicApiUrl}/checkout/webhooks/${gw.id}`,
        });
        const [row] = await this.db
          .update(checkoutIntent)
          .set({
            gateway: gw.id,
            gatewayRef: created.gatewayRef,
            checkoutUrl: created.checkoutUrl,
            updatedAt: sql`now()`,
          })
          .where(eq(checkoutIntent.id, id))
          .returning();
        if (gw !== first) this.log.warn(`intent ${id}: ${first.id} unavailable, used ${gw.id}`);
        return view(row as Intent);
      } catch (e) {
        lastError = e;
        if (e instanceof GatewayUnavailableError) {
          this.log.warn(`intent ${id}: ${e.message}; trying next gateway`);
          continue;
        }
        break; // a rejected request would be rejected by the backup too
      }
    }
    await this.db
      .update(checkoutIntent)
      .set({ status: 'failed', failureReason: errText(lastError), updatedAt: sql`now()` })
      .where(eq(checkoutIntent.id, id));
    this.log.error(`intent ${id}: could not start payment: ${errText(lastError)}`);
    throw new ServiceUnavailableException(
      'Não foi possível iniciar o pagamento agora. Não foi cobrado nada. Tente de novo dentro de alguns minutos.',
    );
  }

  /** The caller's own intent, refreshed from the gateway while still pending. */
  async get(token: string | null, id: string): Promise<CheckoutView> {
    if (!token) throw new UnauthorizedException('Inicie sessão.');
    const shop = await this.wallets.requireShop(token);
    const intent = await this.find(id);
    if (!intent || intent.vendorId !== shop.id)
      throw new NotFoundException('Pagamento não encontrado.');
    return view(intent.status === 'pending' ? await this.refresh(intent) : intent);
  }

  /**
   * Gateway callback. Returns 'ok' for anything we could act on or safely
   * ignore (unknown refs, already settled), so gateways stop retrying; throws
   * 401 on a bad signature.
   */
  async handleWebhook(
    gatewayId: string,
    headers: Readonly<Record<string, string | undefined>>,
    rawBody: string,
  ): Promise<'ok'> {
    const gw = this.setup.byId.get(gatewayId as GatewayId);
    if (!gw) throw new NotFoundException();
    const parsed = await gw.parseWebhook({ headers, rawBody });
    if (!parsed.valid) {
      this.log.warn(
        `webhook ${gatewayId}: ${parsed.reason}${parsed.detail ? ` (${parsed.detail})` : ''}`,
      );
      if (parsed.reason === 'bad_signature') throw new UnauthorizedException();
      return 'ok';
    }
    const intent = (
      await this.db
        .select()
        .from(checkoutIntent)
        .where(
          and(eq(checkoutIntent.gateway, gw.id), eq(checkoutIntent.gatewayRef, parsed.gatewayRef)),
        )
        .limit(1)
    )[0];
    if (!intent) {
      this.log.warn(`webhook ${gatewayId}: unknown ref ${parsed.gatewayRef}`);
      return 'ok';
    }
    // A payment that arrives late still has to be credited: after the intent
    // expired, or after a first try failed and the payer tried again on the
    // gateway's page (AUD-53).
    if (LATE_OK.includes(intent.status)) await this.refresh(intent, true);
    return 'ok';
  }

  /** Dev simulator: approve or decline a mock payment (mock mode only). */
  async mockDecide(
    token: string | null,
    id: string,
    outcome: 'paid' | 'failed',
  ): Promise<CheckoutView> {
    if (!this.setup.mock) throw new ForbiddenException('Simulador indisponível.');
    if (!token) throw new UnauthorizedException('Inicie sessão.');
    const shop = await this.wallets.requireShop(token);
    const intent = await this.find(id);
    if (!intent || intent.vendorId !== shop.id || !intent.gatewayRef) {
      throw new NotFoundException('Pagamento não encontrado.');
    }
    this.setup.mock.decide(intent.gatewayRef, outcome);
    return view(intent.status === 'pending' ? await this.refresh(intent) : intent);
  }

  /** Reconcile pending intents whose callback we may have missed. */
  async sweep(): Promise<number> {
    try {
      return await this.sweepPending();
    } catch (e) {
      this.log.warn(`sweep failed: ${errText(e)}`);
      return 0;
    }
  }

  /**
   * The sweep itself, for the scheduled jobs task (ARC-02): one payment that
   * cannot be refreshed is logged and skipped, but not being able to read the
   * pending payments at all is thrown, so the run is reported as failed.
   */
  async sweepPending(): Promise<number> {
    const rows = await this.db
      .select()
      .from(checkoutIntent)
      .where(
        and(
          eq(checkoutIntent.status, 'pending'),
          lt(checkoutIntent.createdAt, sql`now() - interval '1 minute'`),
        ),
      )
      .orderBy(checkoutIntent.createdAt)
      .limit(50);
    let n = 0;
    for (const r of rows) {
      await this.refresh(r).catch((e) => this.log.warn(`sweep ${r.id}: ${errText(e)}`));
      n++;
    }
    return n;
  }

  private async find(id: string): Promise<Intent | undefined> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    return (
      await this.db.select().from(checkoutIntent).where(eq(checkoutIntent.id, id)).limit(1)
    )[0];
  }

  /** Ask the gateway, then settle / fail / expire. Never throws on gateway outages. */
  private async refresh(intent: Intent, allowLate = false): Promise<Intent> {
    const gw = this.setup.byId.get(intent.gateway as GatewayId);
    const expired = Date.now() - intent.createdAt.getTime() > INTENT_TTL_MS;
    if (!gw || !intent.gatewayRef) {
      return expired ? this.transition(intent, 'expired', 'Sem resposta do gateway') : intent;
    }
    let s;
    try {
      s = await gw.status(intent.gatewayRef, intent.createdAt);
    } catch (e) {
      this.log.warn(`status ${intent.id}: ${errText(e)}`);
      return intent; // try again on the next poll / sweep
    }
    if (s.status === 'paid') {
      return this.settle(intent, s.amountCents, allowLate);
    }
    if (s.status === 'failed') return this.transition(intent, 'failed', s.failureReason);
    return expired ? this.transition(intent, 'expired', 'Tempo esgotado') : intent;
  }

  private async transition(
    intent: Intent,
    to: 'failed' | 'expired',
    reason: string | null,
  ): Promise<Intent> {
    const [row] = await this.db
      .update(checkoutIntent)
      .set({ status: to, failureReason: reason, updatedAt: sql`now()` })
      .where(and(eq(checkoutIntent.id, intent.id), eq(checkoutIntent.status, 'pending')))
      .returning();
    return row ?? ((await this.find(intent.id)) as Intent);
  }

  // ── Refunds (P2-02) ────────────────────────────────────────────────────────

  /**
   * Refunds a paid top-up or package (ops only). One refund per payment, for
   * its full amount. For a credited payment, the credit is taken back from the
   * wallet first, in the same transaction that claims the refund — so a
   * seller cannot spend money that is on its way back to them; if they already
   * spent it, there is nothing to refund automatically (409). A payment in
   * "review" was never credited, so only the money goes back. If the gateway
   * refuses, the credit is restored.
   */
  async refund(id: string, reason: string): Promise<RefundView> {
    const intent = await this.find(id);
    if (!intent) throw new NotFoundException('Pagamento não encontrado.');
    if (intent.refundStatus === 'pending' || intent.refundStatus === 'refunded') {
      return this.refundOf(intent);
    }
    if (intent.status !== 'paid' && intent.status !== 'review') {
      throw new ConflictException('Só se reembolsa um pagamento recebido.');
    }
    const gateway = this.setup.byId.get(intent.gateway as GatewayId);
    if (!gateway || !intent.gatewayRef) {
      throw new ConflictException('Este pagamento não tem um gateway que o possa devolver.');
    }
    const credit = intent.status === 'paid' ? creditFor(intent) : null;
    const amount = Number(intent.amountCents);

    const claimed = await this.db
      .transaction(async (tx) => {
        const [row] = await tx
          .update(checkoutIntent)
          .set({
            refundStatus: 'pending',
            refundAmountCents: amount,
            refundReason: reason.slice(0, 500),
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(checkoutIntent.id, intent.id),
              sql`(${checkoutIntent.refundStatus} is null or ${checkoutIntent.refundStatus} = 'failed')`,
            ),
          )
          .returning();
        if (!row) return null;
        if (credit && row.vendorId) {
          const debited = await tx
            .update(wallet)
            .set({
              balanceCents: sql`${wallet.balanceCents} - ${credit.balanceCents}`,
              points: sql`${wallet.points} - ${credit.points}`,
              updatedAt: sql`now()`,
            })
            .where(
              and(
                eq(wallet.vendorId, row.vendorId),
                sql`${wallet.balanceCents} >= ${credit.balanceCents}`,
                sql`${wallet.points} >= ${credit.points}`,
              ),
            )
            .returning({ v: wallet.vendorId });
          if (debited.length === 0) throw new RefundBlocked();
          await tx.insert(walletTransaction).values({
            vendorId: row.vendorId,
            kind: 'refund',
            amountCents: -credit.balanceCents,
            points: -credit.points,
            description: `Reembolso: ${credit.description}`,
          });
        }
        return row;
      })
      .catch((e: unknown) => {
        if (e instanceof RefundBlocked) {
          throw new ConflictException(
            'O saldo deste carregamento já foi usado; o reembolso automático não é possível.',
          );
        }
        throw e;
      });
    if (!claimed) return this.refundOf((await this.find(id)) as Intent);

    // No refund API (PaySuite): the credit is held here and a person returns the
    // money in the gateway's dashboard, then says so with confirmRefund (AUD-54).
    if (!gateway.refund) {
      this.log.log(`refund held for a person intent=${intent.id} amount=${amount}`);
      return this.refundOf(claimed);
    }

    let result: RefundResult;
    try {
      result = await gateway.refund({
        refundId: intent.id,
        gatewayRef: intent.gatewayRef,
        amountCents: amount,
      });
    } catch (e) {
      // No answer is not a refusal: the money may be on its way, so the credit
      // stays held until the gateway says what happened (AUD-55).
      if (e instanceof GatewayUnavailableError) {
        this.log.error(`ALERT refund_failed intent=${intent.id} reason=no answer, still pending`);
        return this.refundOf(claimed);
      }
      result = { status: 'rejected', reason: errText(e) };
    }
    if (result.status === 'rejected') {
      await this.failRefund(claimed, credit, result.reason ?? 'recusado');
      this.log.error(`ALERT refund_failed intent=${intent.id} reason=${result.reason}`);
      throw new ConflictException(`O gateway recusou o reembolso: ${result.reason ?? ''}`.trim());
    }
    const [done] = await this.db
      .update(checkoutIntent)
      .set(
        result.status === 'completed'
          ? { refundStatus: 'refunded', refundedAt: sql`now()`, updatedAt: sql`now()` }
          : { updatedAt: sql`now()` },
      )
      .where(eq(checkoutIntent.id, intent.id))
      .returning();
    this.log.log(`refund ${result.status} intent=${intent.id} amount=${amount}`);
    return this.refundOf(done ?? claimed);
  }

  /**
   * A person says how a refund made in the gateway's dashboard ended. Only for
   * gateways without a refund API; the others answer for themselves.
   */
  async confirmRefund(id: string, outcome: 'returned' | 'not_returned'): Promise<RefundView> {
    const intent = await this.find(id);
    if (!intent) throw new NotFoundException('Pagamento não encontrado.');
    if (intent.refundStatus !== 'pending' || !this.isManual(intent)) {
      throw new ConflictException('Este pagamento não tem um reembolso à espera de confirmação.');
    }
    if (outcome === 'not_returned') {
      await this.failRefund(
        intent,
        intent.status === 'paid' ? creditFor(intent) : null,
        intent.refundReason ?? 'não devolvido',
      );
    } else {
      await this.db
        .update(checkoutIntent)
        .set({ refundStatus: 'refunded', refundedAt: sql`now()`, updatedAt: sql`now()` })
        .where(and(eq(checkoutIntent.id, id), eq(checkoutIntent.refundStatus, 'pending')));
    }
    this.log.log(`refund confirmed intent=${id} outcome=${outcome}`);
    return this.refundOf((await this.find(id)) as Intent);
  }

  private isManual(i: Intent): boolean {
    const gw = this.setup.byId.get(i.gateway as GatewayId);
    return gw !== undefined && !gw.refund;
  }

  private refundOf(i: Intent): RefundView {
    return refundView(i, this.isManual(i));
  }

  /** Re-reads a pending refund from the gateway (ops view, sweep). */
  async refreshRefund(id: string): Promise<RefundView> {
    const intent = await this.find(id);
    if (!intent) throw new NotFoundException('Pagamento não encontrado.');
    const gateway = this.setup.byId.get(intent.gateway as GatewayId);
    if (intent.refundStatus === 'pending' && gateway?.refundStatus) {
      const r = await gateway.refundStatus(intent.id);
      if (r.status === 'completed') {
        const [row] = await this.db
          .update(checkoutIntent)
          .set({ refundStatus: 'refunded', refundedAt: sql`now()`, updatedAt: sql`now()` })
          .where(and(eq(checkoutIntent.id, id), eq(checkoutIntent.refundStatus, 'pending')))
          .returning();
        return this.refundOf(row ?? intent);
      }
      if (r.status === 'rejected') {
        await this.failRefund(
          intent,
          intent.status === 'paid' ? creditFor(intent) : null,
          r.reason ?? 'FAILED',
        );
        this.log.error(`ALERT refund_failed intent=${id} reason=${r.reason}`);
        return this.refundOf((await this.find(id)) as Intent);
      }
    }
    return this.refundOf(intent);
  }

  /** The gateway will not return the money: give the credit back. */
  private async failRefund(
    intent: Intent,
    credit: ReturnType<typeof creditFor>,
    reason: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(checkoutIntent)
        .set({ refundStatus: 'failed', refundReason: reason.slice(0, 500), updatedAt: sql`now()` })
        .where(and(eq(checkoutIntent.id, intent.id), eq(checkoutIntent.refundStatus, 'pending')))
        .returning();
      if (!row || !credit || !row.vendorId) return;
      await tx
        .update(wallet)
        .set({
          balanceCents: sql`${wallet.balanceCents} + ${credit.balanceCents}`,
          points: sql`${wallet.points} + ${credit.points}`,
          updatedAt: sql`now()`,
        })
        .where(eq(wallet.vendorId, row.vendorId));
      await tx.insert(walletTransaction).values({
        vendorId: row.vendorId,
        kind: 'refund_reversal',
        amountCents: credit.balanceCents,
        points: credit.points,
        description: 'Reembolso recusado: crédito reposto',
      });
    });
  }

  /** Exactly-once credit: the status flip and the wallet credit commit together. */
  private async settle(
    intent: Intent,
    paidCents: number | null,
    allowLate: boolean,
  ): Promise<Intent> {
    const amountOk = paidCents === null || paidCents === Number(intent.amountCents);
    // A paid intent we cannot map to a credit (unknown package) is never
    // silently swallowed: it goes to review like an amount mismatch.
    const credit = creditFor(intent);
    const ok = amountOk && credit !== null;
    const reason = !amountOk
      ? `Montante recebido ${paidCents} ≠ ${intent.amountCents}`
      : credit === null
        ? 'Pagamento recebido sem crédito associado'
        : null;
    const from = allowLate ? [...LATE_OK] : ['pending'];
    const row = await this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(checkoutIntent)
        .set({
          status: ok ? 'paid' : 'review',
          paidAt: sql`now()`,
          failureReason: reason,
          updatedAt: sql`now()`,
        })
        .where(and(eq(checkoutIntent.id, intent.id), inArray(checkoutIntent.status, from)))
        .returning();
      if (!updated) return null; // someone else settled it first
      if (ok && credit && updated.vendorId) {
        await tx.insert(wallet).values({ vendorId: updated.vendorId }).onConflictDoNothing();
        await tx
          .update(wallet)
          .set({
            balanceCents: sql`${wallet.balanceCents} + ${credit.balanceCents}`,
            points: sql`${wallet.points} + ${credit.points}`,
            updatedAt: sql`now()`,
          })
          .where(eq(wallet.vendorId, updated.vendorId));
        await tx.insert(walletTransaction).values({
          vendorId: updated.vendorId,
          kind: credit.kind,
          amountCents: credit.balanceCents,
          points: credit.points,
          description: credit.description,
        });
      }
      return updated;
    });
    if (row) {
      if (row.status === 'review')
        this.log.error(`ALERT payment_review intent=${row.id} reason=${row.failureReason}`);
      else this.log.log(`intent ${row.id} paid via ${row.gateway}`);
      return row;
    }
    return (await this.find(intent.id)) as Intent;
  }
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function view(i: Intent): CheckoutView {
  return {
    id: i.id,
    status: i.status as CheckoutView['status'],
    purpose: i.purpose,
    amountCents: Number(i.amountCents),
    method: i.method,
    gateway: i.gateway,
    checkoutUrl: i.status === 'pending' ? i.checkoutUrl : null,
    failureReason: i.failureReason,
    createdAt: i.createdAt.toISOString(),
    paidAt: i.paidAt ? i.paidAt.toISOString() : null,
  };
}

class RefundBlocked extends Error {}

/** Statuses a payment confirmed by the gateway may still be credited from. */
const LATE_OK: readonly string[] = ['pending', 'expired', 'failed'];

export interface RefundView {
  readonly id: string;
  readonly status: string;
  readonly amountCents: number;
  readonly refundStatus: 'pending' | 'refunded' | 'failed' | null;
  readonly refundAmountCents: number | null;
  readonly refundReason: string | null;
  readonly refundedAt: string | null;
  /** A person returns the money in the gateway's dashboard, then confirms. */
  readonly manual: boolean;
}

export function refundView(i: Intent, manual = false): RefundView {
  return {
    id: i.id,
    status: i.status,
    amountCents: Number(i.amountCents),
    refundStatus: (i.refundStatus ?? null) as RefundView['refundStatus'],
    refundAmountCents: i.refundAmountCents === null ? null : Number(i.refundAmountCents),
    refundReason: i.refundReason ?? null,
    refundedAt: i.refundedAt ? new Date(i.refundedAt).toISOString() : null,
    manual,
  };
}
