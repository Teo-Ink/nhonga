import type { MetadataRoute } from 'next';
import { getSitemapEntries } from '../lib/api';
import { CATEGORY_SLUGS, siteOrigin } from '../lib/site';

export const dynamic = 'force-dynamic';

// Home, help pages, every category and every active listing with its shop
// (SEO-01). Google ignores priority and change frequency, and distrusts dates
// that are not true, so only listings carry a date. If the API is down this
// fails: a map without listings would say they are all gone.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [origin, listings] = await Promise.all([siteOrigin(), getSitemapEntries()]);
  const pages = [
    '/',
    ...CATEGORY_SLUGS.map((slug) => `/categoria/${slug}`),
    '/compra-e-vendas',
    '/vender/planos',
    '/anunciar',
    '/sobre',
    '/ajuda',
    '/seguranca',
    '/termos',
    '/privacidade',
    '/eliminar-conta',
    '/reclamacoes',
  ];
  const shops = new Set(listings.map((l) => l.shop));
  return [
    ...pages.map((p) => ({ url: `${origin}${p}` })),
    ...listings.map((l) => ({
      url: `${origin}/produto/${encodeURIComponent(l.slug)}`,
      lastModified: new Date(l.updatedAt),
    })),
    ...[...shops].map((slug) => ({ url: `${origin}/loja/${encodeURIComponent(slug)}` })),
  ];
}
