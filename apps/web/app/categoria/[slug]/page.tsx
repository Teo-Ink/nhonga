import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SearchResults, type ActiveChip } from '../../../components/SearchResults';
import {
  getCategoryAttributes,
  pageNumber,
  searchProducts,
  type AttributeFilter,
  type CategoryAttribute,
} from '../../../lib/api';
import { getDictionary } from '../../../lib/i18n/index';
import { breadcrumbLd, categorySeo, isCategorySlug, jsonLd, SHARE_IMAGE } from '../../../lib/seo';
import { siteOrigin } from '../../../lib/site';

export const dynamic = 'force-dynamic';

// Title, description and share card for a category page (WEB-02).
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { slug } = await params;
  // An address that is not a category is a real 404 (SEO-01).
  if (!isCategorySlug(slug)) notFound();
  const raw = (await searchParams).page;
  const page = pageNumber(Array.isArray(raw) ? raw[0] : raw) ?? 1;
  const seo = categorySeo(slug);
  const title = `${seo.title}${page > 1 ? ` (página ${page})` : ''} | Nhonga`;
  const description = seo.description;
  // Each page is its own canonical; filters and sorting point to the plain one.
  const url = `/categoria/${slug}${page > 1 ? `?page=${page}` : ''}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'website', images: SHARE_IMAGE },
    twitter: { card: 'summary', title, description },
  };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  if (!isCategorySlug(slug)) notFound();
  const sp = await searchParams;
  const { t, locale } = await getDictionary();
  const one = (v: string | string[] | undefined): string | undefined =>
    Array.isArray(v) ? v[0] : v;
  const sort = one(sp.sort);
  const minPrice = one(sp.minPrice);
  const maxPrice = one(sp.maxPrice);
  const inStock = one(sp.inStock) === 'true';
  const page = pageNumber(one(sp.page));
  if (page === null) notFound();

  // Per-category typed fields (verticals). Empty for plain retail categories.
  let attrDefs: CategoryAttribute[] = [];
  try {
    attrDefs = await getCategoryAttributes(slug);
  } catch {
    /* no attributes for this category */
  }

  // Read the active attribute filters off the URL: exact for text/enum,
  // `<key>_min` / `<key>_max` for numbers.
  const attributes: Record<string, AttributeFilter> = {};
  for (const a of attrDefs) {
    if (a.dataType === 'number') {
      const lo = one(sp[`${a.key}_min`]);
      const hi = one(sp[`${a.key}_max`]);
      const range: { min?: number; max?: number } = {};
      if (lo && Number.isFinite(Number(lo))) range.min = Number(lo);
      if (hi && Number.isFinite(Number(hi))) range.max = Number(hi);
      if (range.min !== undefined || range.max !== undefined) attributes[a.key] = range;
    } else {
      const v = one(sp[a.key]);
      if (v && v.trim() !== '') attributes[a.key] = v;
    }
  }

  // No catch: when the API is down the error page answers, not "no results".
  const { items, total } = await searchProducts({
    category: slug,
    ...(sort ? { sort } : {}),
    ...(minPrice ? { minPrice: Number(minPrice) } : {}),
    ...(maxPrice ? { maxPrice: Number(maxPrice) } : {}),
    ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
    inStock,
    page,
  });
  if (page > 1 && items.length === 0) notFound();

  const base = `/categoria/${slug}`;
  // Rebuild the query from all current params, minus the ones a chip removes —
  // so removing one filter keeps every other filter intact.
  const hrefWithout = (drop: string[]): string => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      if (k === 'page' || drop.includes(k)) continue;
      const val = one(v);
      if (val !== undefined && val !== '') p.set(k, val);
    }
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const mt = (c: string): string => String(Math.round(Number(c) / 100));

  const chips: ActiveChip[] = [];
  if (minPrice || maxPrice) {
    chips.push({
      label: `${minPrice ? mt(minPrice) : '0'}–${maxPrice ? mt(maxPrice) : '∞'} MT`,
      removeHref: hrefWithout(['minPrice', 'maxPrice']),
    });
  }
  for (const a of attrDefs) {
    const f = attributes[a.key];
    if (f === undefined) continue;
    if (typeof f === 'string') {
      chips.push({ label: `${a.label}: ${f}`, removeHref: hrefWithout([a.key]) });
    } else {
      const range = `${f.min ?? ''}–${f.max ?? '∞'}`;
      chips.push({
        label: `${a.label}: ${range}`,
        removeHref: hrefWithout([`${a.key}_min`, `${a.key}_max`]),
      });
    }
  }
  if (inStock) chips.push({ label: t.search.in_stock_only, removeHref: hrefWithout(['inStock']) });

  const label = t.categories[slug];
  const withPage = hrefWithout([]);
  const trail = breadcrumbLd(await siteOrigin(), [
    { name: 'Nhonga', path: '/' },
    { name: label, path: base },
  ]);
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLd({ '@context': 'https://schema.org', ...(trail as object) }),
        }}
      />
      <SearchResults
        t={t}
        page={page}
        pageBase={withPage}
        title={categorySeo(slug, locale).h1}
        items={items}
        total={total}
        chips={chips}
        clearHref={base}
        lockedCategory={slug}
        attributes={attrDefs}
        crumbs={[{ label: t.common.brand, href: '/' }, { label }]}
      />
    </>
  );
}
