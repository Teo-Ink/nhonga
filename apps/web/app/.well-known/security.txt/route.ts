import { COMPANY } from '../../../lib/company';
import { siteOrigin } from '../../../lib/site';
import { securityTxt } from '../../../lib/seo';

export const dynamic = 'force-dynamic';

// SEC-28 (RFC 9116): where someone who finds a weakness can tell us.
export async function GET(): Promise<Response> {
  return new Response(securityTxt(await siteOrigin(), COMPANY.email, new Date()), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=86400',
    },
  });
}
