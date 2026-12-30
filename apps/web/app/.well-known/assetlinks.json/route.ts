import { assetLinks } from '../../../lib/app-open';

// Android reads this to let links to the site open the app (SITE-03).
export const dynamic = 'force-static';

export function GET(): Response {
  const body = assetLinks();
  if (!body) return new Response(null, { status: 404 });
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
