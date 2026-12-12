import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DB } from '../../db/database.module.js';
import { product } from '../../db/schema/catalog.js';
import { listingReport } from '../../db/schema/reports.js';
import type { Db } from '../../db/types.js';

export interface ListingAlert {
  kind: 'reported' | 'cheap' | 'shared_number';
  slug: string;
  title: string;
  shop: string;
  shopSlug: string;
  priceCents: number;
  /** What made it suspicious, in words for the team. */
  why: string;
  at: Date;
}

/** A price this far under the category's middle price looks like bait. */
export const CHEAP_RATIO = 0.25;
/** Categories with fewer priced listings have no reliable middle price. */
export const CHEAP_MIN_SAMPLE = 8;

/**
 * Listings the team should look at (GROW-03): reported by buyers, priced far
 * under similar listings, or from a shop that shares its contact number with
 * another shop. The team suspends a listing or dismisses the alert.
 */
@Injectable()
export class ModerationService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async alerts(): Promise<ListingAlert[]> {
    const reported = (await this.db.execute(sql`
      select p.slug, p.title_pt as title, v.display_name as shop, v.slug as shop_slug,
             p.display_price_cents as price, count(*)::int as n, max(r.created_at) as at,
             string_agg(distinct r.reason, ', ') as reasons
      from listing_report r
      join product p on p.id = r.product_id
      join vendor v on v.id = p.vendor_id
      where r.status = 'open' and p.status = 'active'
      group by p.id, v.id
      order by count(*) desc, max(r.created_at) desc
      limit 50
    `)) as unknown as Array<{
      slug: string;
      title: string;
      shop: string;
      shop_slug: string;
      price: number;
      n: number;
      at: Date;
      reasons: string;
    }>;

    const cheap = (await this.db.execute(sql`
      with priced as (
        select p.id, p.category_id, p.display_price_cents as price
        from product p where p.status = 'active' and p.display_price_cents > 0
      ),
      mid as (
        select category_id,
               percentile_cont(0.5) within group (order by price) as med,
               count(*)::int as n
        from priced group by category_id
      )
      select p.slug, p.title_pt as title, v.display_name as shop, v.slug as shop_slug,
             p.display_price_cents as price, m.med, p.created_at as at
      from product p
      join mid m on m.category_id = p.category_id
      join vendor v on v.id = p.vendor_id
      where p.status = 'active' and p.display_price_cents > 0
        and m.n >= ${CHEAP_MIN_SAMPLE}
        and p.display_price_cents < m.med * ${CHEAP_RATIO}
        and p.created_at > now() - interval '30 days'
        and not exists (select 1 from listing_report r
                        where r.product_id = p.id and r.status = 'dismissed')
      order by p.display_price_cents / m.med
      limit 50
    `)) as unknown as Array<{
      slug: string;
      title: string;
      shop: string;
      shop_slug: string;
      price: number;
      med: number;
      at: Date;
    }>;

    const shared = (await this.db.execute(sql`
      with nums as (
        select id, whatsapp as num from vendor where whatsapp is not null and status <> 'closed'
        union
        select id, contact_phone from vendor where contact_phone is not null and status <> 'closed'
      ),
      dup as (
        select num from nums group by num having count(distinct id) > 1
      )
      select distinct on (v.id) p.slug, p.title_pt as title, v.display_name as shop,
             v.slug as shop_slug, p.display_price_cents as price, p.created_at as at,
             (select count(distinct n2.id)::int from nums n2 where n2.num = d.num) as shops
      from dup d
      join nums n on n.num = d.num
      join vendor v on v.id = n.id
      join product p on p.vendor_id = v.id and p.status = 'active'
      where not exists (select 1 from listing_report r
                        where r.product_id = p.id and r.status = 'dismissed')
      order by v.id, p.created_at desc
      limit 50
    `)) as unknown as Array<{
      slug: string;
      title: string;
      shop: string;
      shop_slug: string;
      price: number;
      at: Date;
      shops: number;
    }>;

    const mt = (cents: number) => `${Math.round(Number(cents) / 100).toLocaleString('pt-PT')} MT`;
    return [
      ...reported.map((r) => ({
        kind: 'reported' as const,
        slug: r.slug,
        title: r.title,
        shop: r.shop,
        shopSlug: r.shop_slug,
        priceCents: Number(r.price),
        why: `${r.n} ${r.n === 1 ? 'denúncia' : 'denúncias'}: ${r.reasons}`,
        at: new Date(r.at),
      })),
      ...cheap.map((r) => ({
        kind: 'cheap' as const,
        slug: r.slug,
        title: r.title,
        shop: r.shop,
        shopSlug: r.shop_slug,
        priceCents: Number(r.price),
        why: `Preço muito abaixo do normal nesta categoria (meio: ${mt(r.med)}).`,
        at: new Date(r.at),
      })),
      ...shared.map((r) => ({
        kind: 'shared_number' as const,
        slug: r.slug,
        title: r.title,
        shop: r.shop,
        shopSlug: r.shop_slug,
        priceCents: Number(r.price),
        why: `O número de contacto desta loja é usado por ${r.shops} lojas.`,
        at: new Date(r.at),
      })),
    ];
  }

  /** Takes a listing off the site; the seller cannot put it back. */
  async suspend(slug: string): Promise<{ slug: string; status: 'suspended' }> {
    const p = (
      await this.db
        .select({ id: product.id, status: product.status })
        .from(product)
        .where(eq(product.slug, slug))
        .limit(1)
    )[0];
    if (!p) throw new NotFoundException({ message: 'Anúncio não encontrado.' });
    if (p.status !== 'active' && p.status !== 'suspended') {
      throw new ConflictException({ message: 'Este anúncio já não está publicado.' });
    }
    await this.db
      .update(product)
      .set({ status: 'suspended', updatedAt: new Date() })
      .where(eq(product.id, p.id));
    await this.db
      .update(listingReport)
      .set({ status: 'reviewed' })
      .where(and(eq(listingReport.productId, p.id), eq(listingReport.status, 'open')));
    return { slug, status: 'suspended' };
  }

  /** The team looked and found nothing wrong: the alert goes away. */
  async dismiss(slug: string): Promise<{ slug: string }> {
    const p = (
      await this.db.select({ id: product.id }).from(product).where(eq(product.slug, slug)).limit(1)
    )[0];
    if (!p) throw new NotFoundException({ message: 'Anúncio não encontrado.' });
    const open = await this.db
      .update(listingReport)
      .set({ status: 'dismissed' })
      .where(and(eq(listingReport.productId, p.id), eq(listingReport.status, 'open')))
      .returning({ id: listingReport.id });
    // A price alert has no report to close: leave a dismissed one as the mark.
    if (open.length === 0) {
      await this.db.insert(listingReport).values({
        id: crypto.randomUUID(),
        productId: p.id,
        productSlug: slug,
        reason: 'other',
        note: 'Alerta revisto pela equipa',
        status: 'dismissed',
      });
    }
    return { slug };
  }
}
