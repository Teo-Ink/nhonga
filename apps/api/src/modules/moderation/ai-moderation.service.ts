import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { category, product, productVariant } from '../../db/schema/catalog.js';
import { complaint } from '../../db/schema/complaints.js';
import { message } from '../../db/schema/messaging.js';
import { moderationCase, type CaseKind, type CaseStatus } from '../../db/schema/moderation.js';
import { listingReport } from '../../db/schema/reports.js';
import { vendor } from '../../db/schema/vendors.js';
import { AssistantService } from '../assistant/assistant.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  COMPLAINT_PROMPT,
  HOLD_RISK,
  LISTING_PROMPT,
  MESSAGE_PROMPT,
  REPORT_PROMPT,
  decideListing,
  parseJudgement,
  ruleFindings,
  type ListingAction,
  type Verdict,
} from './moderation-rules.js';
import { photoModeratorFromEnv, type PhotoCheck, type PhotoModerator } from './photo-moderator.js';

export const PHOTO_MODERATOR = Symbol('PHOTO_MODERATOR');

/** Report reasons and complaint subjects are stored as codes; the AI reads words. */
const REPORT_REASON: Record<string, string> = {
  fraud: 'burla',
  prohibited: 'artigo proibido',
  spam: 'spam',
  wrong_category: 'categoria errada',
  offensive: 'conteúdo ofensivo',
  other: 'outro',
};
const COMPLAINT_SUBJECT: Record<string, string> = {
  payment: 'pagamento',
  listing: 'anúncio',
  account: 'conta',
  privacy: 'privacidade',
  advertising: 'publicidade',
  other: 'outro',
};

export interface CaseView {
  id: string;
  kind: CaseKind;
  status: CaseStatus;
  risk: number;
  verdict: Verdict;
  reasons: string[];
  suggestion: string | null;
  draftReply: string | null;
  held: boolean;
  aiUsed: boolean;
  createdAt: string;
  listing: { slug: string; title: string; status: string; shop: string } | null;
  message: { id: string; body: string } | null;
  complaint: { reference: string; subject: string } | null;
}

export type CaseAction = 'approve' | 'remove' | 'dismiss';

/**
 * AI-09: photo checks, word rules and the AI, feeding one queue for the team.
 * Nothing here ever fails the person's own action: a check that cannot run
 * lets it through, and the team still sees reports and complaints.
 */
@Injectable()
export class AiModerationService {
  private readonly log = new Logger('Moderation');
  private readonly photos: PhotoModerator;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ai: AssistantService,
    private readonly notifications: NotificationsService,
    @Inject(PHOTO_MODERATOR) photos: PhotoModerator | null = null,
  ) {
    this.photos = photos ?? photoModeratorFromEnv();
  }

  /** One photo, before it is stored. */
  checkPhoto(bytes: Buffer): Promise<PhotoCheck> {
    return this.photos.check(bytes);
  }

  /**
   * A listing just published or edited: rules and AI read its words, the
   * photo checks already ran. High risk hides it until the team decides.
   */
  async reviewListing(
    productId: string,
    photoChecks: readonly PhotoCheck[] = [],
  ): Promise<{ action: ListingAction; reasons: string[] }> {
    try {
      const row = (
        await this.db
          .select({
            title: product.titlePt,
            description: product.descriptionPt,
            status: product.status,
            vendorId: product.vendorId,
            category: category.namePt,
          })
          .from(product)
          .innerJoin(category, eq(category.id, product.categoryId))
          .where(eq(product.id, productId))
      )[0];
      if (!row) return { action: 'publish', reasons: [] };
      const price = (
        await this.db
          .select({ p: sql<number>`min(${productVariant.priceCents})::bigint` })
          .from(productVariant)
          .where(and(eq(productVariant.productId, productId), eq(productVariant.isActive, true)))
      )[0];
      const words = `${row.title}\n${row.description ?? ''}`;
      const rules = ruleFindings(words);
      const priceMt = Math.round(Number(price?.p ?? 0) / 100);
      const ai = parseJudgement(
        await this.ai.judge(
          LISTING_PROMPT,
          `Categoria: ${row.category}\nPreço: ${priceMt > 0 ? `${priceMt} MT` : 'sem preço'}\nTítulo: ${row.title}\nDescrição: ${(row.description ?? '').slice(0, 2000)}`,
          { timeoutMs: 6000 },
        ),
      );
      const decision = decideListing({ photos: photoChecks, rules, ai });
      if (decision.action === 'publish') return decision;

      const held = decision.action === 'hold';
      if (held && row.status === 'active') {
        await this.db
          .update(product)
          .set({ status: 'pending_review', updatedAt: new Date() })
          .where(eq(product.id, productId));
        await this.notifications.notifyVendorOwners(row.vendorId, {
          type: 'moderation',
          title: 'O seu anúncio está em revisão',
          body: `«${row.title}» fica escondido até a equipa do Nhonga o ver, normalmente no mesmo dia. Motivo: ${decision.reasons.slice(0, 2).join('; ') || 'verificação de segurança'}.`,
          href: '/vender',
        });
      }
      await this.upsertProductCase('listing', productId, row.vendorId, {
        risk: decision.risk,
        verdict: held ? 'block' : 'review',
        reasons: decision.reasons,
        action: held ? 'hold' : null,
        aiUsed: ai !== null,
      });
      return decision;
    } catch (e) {
      this.log.warn(`reviewListing failed: ${e instanceof Error ? e.message : e}`);
      return { action: 'publish', reasons: [] };
    }
  }

  /** A buyer reported a listing: the AI suggests what to do. Best-effort. */
  async onListingReport(idOrSlug: string): Promise<void> {
    try {
      const isUuid = /^[0-9a-f-]{36}$/i.test(idOrSlug);
      const p = (
        await this.db
          .select({
            id: product.id,
            vendorId: product.vendorId,
            title: product.titlePt,
            description: product.descriptionPt,
          })
          .from(product)
          .where(isUuid ? eq(product.id, idOrSlug) : eq(product.slug, idOrSlug))
      )[0];
      if (!p) return;
      const reports = await this.db
        .select({ reason: listingReport.reason, note: listingReport.note })
        .from(listingReport)
        .where(and(eq(listingReport.productId, p.id), eq(listingReport.status, 'open')))
        .limit(20);
      const rules = ruleFindings(`${p.title}\n${p.description ?? ''}`);
      const ai = parseJudgement(
        await this.ai.judge(
          REPORT_PROMPT,
          `Anúncio: ${p.title}\n${(p.description ?? '').slice(0, 1500)}\n\nDenúncias (${reports.length}):\n${reports
            .map(
              (r) =>
                `- ${REPORT_REASON[r.reason] ?? r.reason}${r.note ? `: ${r.note.slice(0, 200)}` : ''}`,
            )
            .join('\n')}`,
        ),
      );
      // More reports, more urgency, even without the AI.
      const base = Math.min(90, 30 + reports.length * 15);
      const risk = Math.max(base, rules.verdict === 'block' ? 85 : 0, ai?.risk ?? 0);
      await this.upsertProductCase('report', p.id, p.vendorId, {
        risk,
        verdict: risk >= HOLD_RISK ? 'block' : 'review',
        reasons: [...new Set([...rules.reasons, ...(ai?.reasons ?? [])])].slice(0, 6),
        suggestion: ai?.suggestion ?? null,
        action: null,
        aiUsed: ai !== null,
      });
    } catch (e) {
      this.log.warn(`onListingReport failed: ${e instanceof Error ? e.message : e}`);
    }
  }

  /** A reported message: scam or abuse? Best-effort. */
  async onMessageReport(messageId: string): Promise<void> {
    try {
      const m = (
        await this.db
          .select({ id: message.id, body: message.body })
          .from(message)
          .where(eq(message.id, messageId))
      )[0];
      if (!m) return;
      const rules = ruleFindings(m.body);
      const ai = parseJudgement(await this.ai.judge(MESSAGE_PROMPT, m.body.slice(0, 2000)));
      const risk = Math.max(
        rules.verdict === 'block' ? 90 : rules.verdict === 'review' ? 55 : 30,
        ai?.risk ?? 0,
      );
      await this.db
        .insert(moderationCase)
        .values({
          kind: 'message',
          messageId: m.id,
          risk,
          verdict: risk >= HOLD_RISK ? 'block' : 'review',
          reasons: [...new Set([...rules.reasons, ...(ai?.reasons ?? [])])].slice(0, 6),
          suggestion: ai?.suggestion ?? null,
          aiUsed: ai !== null,
        })
        .onConflictDoNothing();
    } catch (e) {
      this.log.warn(`onMessageReport failed: ${e instanceof Error ? e.message : e}`);
    }
  }

  /** A new complaint: topic, urgency and a draft reply for the team. */
  async onComplaint(reference: string): Promise<void> {
    try {
      const c = (
        await this.db
          .select({ subject: complaint.subject, body: complaint.body })
          .from(complaint)
          .where(eq(complaint.reference, reference))
      )[0];
      if (!c) return;
      const ai = parseJudgement(
        await this.ai.judge(
          COMPLAINT_PROMPT,
          `Assunto: ${COMPLAINT_SUBJECT[c.subject] ?? c.subject}\n\n${c.body.slice(0, 3000)}`,
        ),
      );
      const rules = ruleFindings(c.body);
      await this.db
        .insert(moderationCase)
        .values({
          kind: 'complaint',
          complaintReference: reference,
          risk: ai?.risk ?? 40,
          verdict: 'review',
          reasons: [ai?.topic ? `assunto: ${ai.topic}` : '', ...rules.reasons].filter(Boolean),
          draftReply: ai?.reply ?? null,
          aiUsed: ai !== null,
        })
        .onConflictDoNothing();
    } catch (e) {
      this.log.warn(`onComplaint failed: ${e instanceof Error ? e.message : e}`);
    }
  }

  private async upsertProductCase(
    kind: 'listing' | 'report',
    productId: string,
    vendorId: string,
    v: {
      risk: number;
      verdict: Verdict;
      reasons: string[];
      suggestion?: string | null;
      action: string | null;
      aiUsed: boolean;
    },
  ): Promise<void> {
    const open = (
      await this.db
        .select({ id: moderationCase.id, action: moderationCase.action })
        .from(moderationCase)
        .where(
          and(
            eq(moderationCase.kind, kind),
            eq(moderationCase.productId, productId),
            eq(moderationCase.status, 'open'),
          ),
        )
    )[0];
    const values = {
      risk: v.risk,
      verdict: v.verdict,
      reasons: v.reasons,
      suggestion: v.suggestion ?? null,
      aiUsed: v.aiUsed,
      updatedAt: new Date(),
    };
    if (open) {
      await this.db
        .update(moderationCase)
        .set({ ...values, action: v.action ?? open.action })
        .where(eq(moderationCase.id, open.id));
    } else {
      await this.db
        .insert(moderationCase)
        .values({ kind, productId, vendorId, ...values, action: v.action })
        .onConflictDoNothing();
    }
  }

  /** True while the team has not decided on a listing that was held (AUD-42). */
  async isHeld(productId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: moderationCase.id })
      .from(moderationCase)
      .where(
        and(
          eq(moderationCase.kind, 'listing'),
          eq(moderationCase.productId, productId),
          eq(moderationCase.status, 'open'),
          eq(moderationCase.action, 'hold'),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  // ── The team's queue ────────────────────────────────────────────

  async cases(status: CaseStatus = 'open'): Promise<CaseView[]> {
    const rows = await this.db
      .select({
        c: moderationCase,
        slug: product.slug,
        title: product.titlePt,
        productStatus: product.status,
        shop: vendor.displayName,
        body: message.body,
        subject: complaint.subject,
      })
      .from(moderationCase)
      .leftJoin(product, eq(product.id, moderationCase.productId))
      .leftJoin(vendor, eq(vendor.id, moderationCase.vendorId))
      .leftJoin(message, eq(message.id, moderationCase.messageId))
      .leftJoin(complaint, eq(complaint.reference, moderationCase.complaintReference))
      .where(eq(moderationCase.status, status))
      .orderBy(desc(moderationCase.risk), desc(moderationCase.createdAt))
      .limit(100);
    return rows.map((r) => ({
      id: r.c.id,
      kind: r.c.kind,
      status: r.c.status,
      risk: r.c.risk,
      verdict: r.c.verdict,
      reasons: r.c.reasons,
      suggestion: r.c.suggestion,
      draftReply: r.c.draftReply,
      held: r.c.action === 'hold' && r.productStatus === 'pending_review',
      aiUsed: r.c.aiUsed,
      createdAt: r.c.createdAt.toISOString(),
      listing: r.slug
        ? { slug: r.slug, title: r.title ?? '', status: r.productStatus ?? '', shop: r.shop ?? '' }
        : null,
      message: r.c.messageId && r.body !== null ? { id: r.c.messageId, body: r.body } : null,
      complaint: r.c.complaintReference
        ? { reference: r.c.complaintReference, subject: r.subject ?? '' }
        : null,
    }));
  }

  /**
   * The team's decision. approve: a held listing goes live; remove: the
   * listing is suspended or the message removed; dismiss: closed, nothing
   * changes. The seller hears about a listing's outcome.
   */
  async decide(
    id: string,
    action: CaseAction,
    by: string,
  ): Promise<{ id: string; status: CaseStatus }> {
    const c = (
      await this.db
        .select()
        .from(moderationCase)
        .where(
          and(
            /^[0-9a-f-]{36}$/i.test(id) ? eq(moderationCase.id, id) : sql`false`,
            eq(moderationCase.status, 'open'),
          ),
        )
    )[0];
    if (!c) throw new NotFoundException({ message: 'Caso não encontrado ou já decidido.' });
    const now = new Date();
    const status: CaseStatus =
      action === 'approve' ? 'approved' : action === 'remove' ? 'removed' : 'dismissed';

    if (c.productId) {
      const p = (
        await this.db
          .select({ status: product.status, title: product.titlePt, vendorId: product.vendorId })
          .from(product)
          .where(eq(product.id, c.productId))
      )[0];
      // "Está bem, fechar" on a held listing means it is fine: publish it, or it
      // would stay hidden with no case left to decide (AUD-42).
      const publish = action === 'approve' || (action === 'dismiss' && c.kind === 'listing');
      if (p && publish && p.status === 'pending_review') {
        await this.db
          .update(product)
          .set({ status: 'active', updatedAt: now })
          .where(eq(product.id, c.productId));
        await this.notifications.notifyVendorOwners(p.vendorId, {
          type: 'moderation',
          title: 'O seu anúncio foi publicado',
          body: `A equipa do Nhonga reviu «${p.title}» e o anúncio já está visível.`,
          href: '/vender',
        });
      }
      if (p && action === 'remove' && p.status !== 'suspended') {
        await this.db
          .update(product)
          .set({ status: 'suspended', updatedAt: now })
          .where(eq(product.id, c.productId));
        await this.db
          .update(listingReport)
          .set({ status: 'reviewed' })
          .where(and(eq(listingReport.productId, c.productId), eq(listingReport.status, 'open')));
        await this.notifications.notifyVendorOwners(p.vendorId, {
          type: 'moderation',
          title: 'Anúncio retirado',
          body: `A equipa do Nhonga retirou «${p.title}» por não cumprir as regras. Se acha que é um engano, fale com o apoio.`,
          href: '/ajuda',
        });
      }
      if (action === 'dismiss' && c.kind === 'report') {
        await this.db
          .update(listingReport)
          .set({ status: 'dismissed' })
          .where(and(eq(listingReport.productId, c.productId), eq(listingReport.status, 'open')));
      }
    }
    if (c.messageId && action === 'remove') {
      await this.db.update(message).set({ removedAt: now }).where(eq(message.id, c.messageId));
    }
    await this.db
      .update(moderationCase)
      .set({ status, decidedBy: by, decidedAt: now, updatedAt: now })
      .where(eq(moderationCase.id, c.id));
    return { id: c.id, status };
  }
}
