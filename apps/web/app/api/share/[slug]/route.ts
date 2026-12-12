// BFF: a listing's share picture (GROW-01) — the og:image WhatsApp and
// Facebook show, and the image a seller posts to their WhatsApp Status.
// The address ends in .png so apps treat it as a picture.
import { apiFetch, withApi } from '../../../../lib/bff';

async function handleGET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  const clean = slug.replace(/\.png$/i, '');
  if (!/^[a-z0-9-]{1,120}$/.test(clean)) return new Response('Not found', { status: 404 });
  const res = await apiFetch(`/banners/share/${clean}.png`, { cache: 'no-store' });
  if (!res.ok) return new Response('Not found', { status: res.status === 404 ? 404 : 502 });
  return new Response(await res.arrayBuffer(), {
    status: 200,
    headers: {
      'content-type': 'image/png',
      'cache-control': 'public, max-age=3600',
      'content-disposition': `inline; filename="nhonga-${clean}.png"`,
    },
  });
}

export const GET = withApi(handleGET);
