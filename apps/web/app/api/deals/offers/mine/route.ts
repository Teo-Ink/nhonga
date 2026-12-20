// BFF: the signed-in buyer's latest offer on one listing (AI-08). Signed out
// means no offer, not an error: the listing page asks for every visitor.
import { cookies } from 'next/headers';
import { SESSION_COOKIE, apiFetch, withApi } from '../../../../../lib/bff';

async function handleGET(req: Request): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const product = new URL(req.url).searchParams.get('product') ?? '';
  if (!token || !product) return Response.json({ offer: null });
  const res = await apiFetch(`/deals/offers/mine?product=${encodeURIComponent(product)}`, {
    headers: { authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) return Response.json({ offer: null });
  return new Response(await res.text(), { headers: { 'content-type': 'application/json' } });
}

export const GET = withApi(handleGET);
