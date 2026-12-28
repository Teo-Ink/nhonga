import type { MetadataRoute } from 'next';
import { isIndexable, siteOrigin } from '../lib/site';

// Rendered per request so one image serves staging (blocked) and production.
export const dynamic = 'force-dynamic';

export default async function robots(): Promise<MetadataRoute.Robots> {
  if (!isIndexable()) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }
  const origin = await siteOrigin();
  return {
    rules: [
      {
        userAgent: '*',
        // The share pictures and the plans page are public (SEO-01).
        allow: ['/', '/api/share/', '/vender/planos'],
        disallow: [
          '/api/',
          '/conta',
          '/mensagens',
          '/pagamento',
          '/vender',
          '/favoritos',
          '/compras',
          '/receber',
          '/equipa',
        ],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
