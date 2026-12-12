import { t } from './i18n';
// Saved searches ("Avisar-me") from the app, in the website's own shape, so a
// search saved on the phone also opens on the site and the other way round.
// href = the site's search page; query = the filters the API matches against
// (apps/web/components/SaveSearch.tsx buildQuery).

export interface SearchState {
  q: string;
  category: string;
  /** Display name of the category, for the label. */
  categoryLabel?: string;
  minCents?: number;
  maxCents?: number;
  sort?: string;
}

export interface SavedSearchInput {
  label: string;
  href: string;
  query: Record<string, unknown>;
}

/** What to save for the search on screen, or null when there is nothing to save. */
export function savedSearchFor(s: SearchState): SavedSearchInput | null {
  const q = s.q.trim();
  if (q === '' && s.category === '') return null;
  const params = new URLSearchParams();
  const query: Record<string, unknown> = {};
  if (q) {
    params.set('q', q);
    query['q'] = q;
  }
  if (s.category) {
    params.set('category', s.category);
    query['categorySlug'] = s.category;
  }
  if (s.minCents !== undefined) {
    params.set('minPrice', String(s.minCents));
    query['minPriceCents'] = s.minCents;
  }
  if (s.maxCents !== undefined) {
    params.set('maxPrice', String(s.maxCents));
    query['maxPriceCents'] = s.maxCents;
  }
  if (s.sort && s.sort !== 'relevance') {
    params.set('sort', s.sort);
    query['sort'] = s.sort;
  }
  const what = q ? `«${q}»` : '';
  const where = s.categoryLabel ?? s.category;
  const label = (what && where ? t('{what} em {where}', { what, where }) : what || where).slice(
    0,
    80,
  );
  return { label, href: `/pesquisa?${params.toString()}`, query };
}

/** The text and category of a saved search, to open it on the home screen. */
export function searchFromHref(href: string): { q: string; category: string } {
  const [path = '', qs = ''] = href.split('?');
  const p = new URLSearchParams(qs);
  const fromPath = path.startsWith('/categoria/') ? (path.split('/')[2] ?? '') : '';
  return { q: p.get('q') ?? '', category: p.get('category') ?? fromPath };
}
