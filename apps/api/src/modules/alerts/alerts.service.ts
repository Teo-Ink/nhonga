import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import type { Db } from '../../db/types.js';
import { savedSearch } from '../../db/schema/alerts.js';
import { CatalogService } from '../catalog/catalog.service.js';
import type { ProductFilters, SortKey } from '../catalog/catalog.types.js';
import { DeliveryService } from '../notifications/delivery.service.js';

export class AlertError extends Error {
  constructor(
    message: string,
    readonly code: 'invalid_input' | 'not_found',
  ) {
    super(message);
    this.name = 'AlertError';
  }
}

export interface SavedSearchDto {
  id: string;
  label: string;
  href: string;
  createdAt: string;
  lastRunAt: string | null;
}
export interface AlertRunResult {
  id: string;
  label: string;
  phone: string;
  total: number;
  newCount: number;
  sms: string | null;
  sent: boolean;
  /** How many devices the push reached (0 if the phone isn't a signed-in user). */
  push: number;
  /** Whether an in-app notification was also written. */
  inApp: boolean;
}

/** Saved searches per number: each one runs on every pass (AUD-61). */
export const MAX_SEARCHES = 20;

const SORTS: readonly SortKey[] = ['relevance', 'newest', 'price_asc', 'price_desc', 'rating'];

@Injectable()
export class AlertsService {
  private readonly log = new Logger('Alerts');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly catalog: CatalogService,
    private readonly delivery: DeliveryService,
  ) {}

  async create(input: {
    phone: string;
    label: string;
    href: string;
    query: Record<string, unknown>;
  }): Promise<{ id: string }> {
    const phone = input.phone.replace(/[^\d+]/g, '');
    if (phone.replace(/\D/g, '').length < 9) {
      throw new AlertError('O número de telemóvel não é válido.', 'invalid_input');
    }
    if (!input.label.trim() || !input.href.trim()) {
      throw new AlertError('Falta o nome ou o endereço da pesquisa.', 'invalid_input');
    }
    const mine = await this.db
      .select({ id: savedSearch.id })
      .from(savedSearch)
      .where(eq(savedSearch.phoneE164, phone));
    if (mine.length >= MAX_SEARCHES) {
      throw new AlertError(
        `Pode ter até ${MAX_SEARCHES} alertas. Apague um para criar outro.`,
        'invalid_input',
      );
    }
    const id = randomUUID();
    await this.db.insert(savedSearch).values({
      id,
      phoneE164: phone,
      label: input.label.slice(0, 120),
      href: input.href.slice(0, 512),
      query: sanitizeFilters(input.query),
    });
    return { id };
  }

  async list(phone: string): Promise<SavedSearchDto[]> {
    const rows = await this.db
      .select()
      .from(savedSearch)
      .where(eq(savedSearch.phoneE164, phone.replace(/[^\d+]/g, '')));
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      href: r.href,
      createdAt: r.createdAt.toISOString(),
      lastRunAt: r.lastRunAt?.toISOString() ?? null,
    }));
  }

  /** Deletes one of the owner's searches; another number's search is left alone. */
  async remove(id: string, ownerPhoneE164: string): Promise<void> {
    await this.db
      .delete(savedSearch)
      .where(and(eq(savedSearch.id, asUuid(id)), eq(savedSearch.phoneE164, ownerPhoneE164)));
  }

  /**
   * Check a saved search (or all of them) for matching listings and "send" an
   * SMS when there are new ones. New = published/bumped since the last run; on
   * the very first run every current match counts, so the alert is demonstrable.
   */
  async run(id?: string, ownerPhoneE164?: string): Promise<AlertRunResult[]> {
    const rows = id
      ? await this.db
          .select()
          .from(savedSearch)
          .where(
            ownerPhoneE164
              ? and(eq(savedSearch.id, asUuid(id)), eq(savedSearch.phoneE164, ownerPhoneE164))
              : eq(savedSearch.id, asUuid(id)),
          )
      : await this.db.select().from(savedSearch);
    if (id && rows.length === 0)
      throw new AlertError('Pesquisa guardada não encontrada.', 'not_found');

    const out: AlertRunResult[] = [];
    for (const r of rows) {
      out.push(await this.check(r));
      await this.db
        .update(savedSearch)
        .set({ lastRunAt: new Date() })
        .where(eq(savedSearch.id, r.id));
    }
    return out;
  }

  /**
   * The scheduled pass over every saved search (ARC-02). Each search is
   * claimed first, by moving `lastRunAt` on from the value this run read, so
   * two passes at the same moment (two API tasks, or the API and the jobs
   * task) cannot both send the same SMS.
   */
  async runScheduled(): Promise<{ searches: number; alerted: number }> {
    const rows = await this.db.select().from(savedSearch);
    let searches = 0;
    let alerted = 0;
    for (const r of rows) {
      const claimed = await this.db
        .update(savedSearch)
        .set({ lastRunAt: new Date() })
        .where(
          and(
            eq(savedSearch.id, r.id),
            r.lastRunAt
              ? sql`date_trunc('milliseconds', ${savedSearch.lastRunAt}) = ${r.lastRunAt.toISOString()}::timestamptz`
              : isNull(savedSearch.lastRunAt),
          ),
        )
        .returning({ id: savedSearch.id });
      if (claimed.length === 0) continue;
      searches += 1;
      // One search that fails must not stop the ones after it (AUD-61).
      try {
        if ((await this.check(r)).newCount > 0) alerted += 1;
      } catch (e) {
        this.log.error(`alert_failed search=${r.id} error=${e instanceof Error ? e.message : e}`);
      }
    }
    return { searches, alerted };
  }

  /** Looks for matches newer than the search's last run and delivers the alert. */
  private async check(r: typeof savedSearch.$inferSelect): Promise<AlertRunResult> {
    const filters = toFilters(r.query);
    const res = await this.catalog.listProducts('pt', {
      ...filters,
      // Newest first, whatever order the person was looking at: with "cheapest
      // first" a new listing past the first page was never announced (AUD-61).
      sort: 'newest',
      limit: 60,
    });
    const since = r.lastRunAt?.getTime() ?? null;
    const newCount =
      since === null
        ? res.total
        : res.items.filter((i) => i.postedAt !== null && Date.parse(i.postedAt) > since).length;

    let sms: string | null = null;
    let sent = false;
    let push = 0;
    let inApp = false;
    if (newCount > 0) {
      sms = `Nhonga: ${newCount} anuncio(s) para "${r.label}". Ver: https://nhonga.co.mz${r.href}`;
      // Fan the alert across SMS + push + in-app (push/in-app only reach the
      // phone if it belongs to a signed-in user with a registered device).
      const delivered = await this.delivery.notifyPhone(r.phoneE164, {
        title: `${newCount} novo(s) anúncio(s)`,
        body: `${r.label} — toque para ver`,
        href: r.href,
        smsText: sms,
        whatsapp: { count: newCount, label: r.label, href: r.href },
      });
      sent = delivered.whatsapp || delivered.sms || delivered.push > 0;
      push = delivered.push;
      inApp = delivered.inApp;
    }
    return {
      id: r.id,
      label: r.label,
      phone: r.phoneE164,
      total: res.total,
      newCount,
      sms,
      sent,
      push,
      inApp,
    };
  }
}

// Keep only the catalogue filter fields we understand; ignore anything else a
// caller might send.
function sanitizeFilters(q: Record<string, unknown>): Record<string, unknown> {
  const f = toFilters(q);
  return { ...f } as Record<string, unknown>;
}

function toFilters(q: Record<string, unknown>): ProductFilters {
  const f: Record<string, unknown> = {};
  const qq = q['q'];
  const cat = q['categorySlug'];
  const sort = q['sort'];
  if (typeof qq === 'string' && qq.trim()) f['q'] = qq.trim().slice(0, 100);
  if (typeof cat === 'string' && cat) f['categorySlug'] = cat;
  const min = Number(q['minPriceCents']);
  const max = Number(q['maxPriceCents']);
  if (Number.isFinite(min) && min >= 0) f['minPriceCents'] = Math.trunc(min);
  if (Number.isFinite(max) && max >= 0) f['maxPriceCents'] = Math.trunc(max);
  if (typeof sort === 'string' && (SORTS as readonly string[]).includes(sort)) {
    f['sort'] = sort as SortKey;
  }
  return f as ProductFilters;
}

/** A non-UUID id can never match; map it to the nil UUID instead of letting
 *  Postgres reject the cast with a 500. */
function asUuid(id: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ? id
    : '00000000-0000-0000-0000-000000000000';
}
