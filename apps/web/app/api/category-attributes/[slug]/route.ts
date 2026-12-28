// BFF: the fields a category asks for (UX-16), for the posting form. Static
// per category, so it is cached for an hour.
import { apiFetch, withApi } from '../../../../lib/bff';

async function handleGET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!/^[a-z0-9-]{1,64}$/.test(slug)) return Response.json([], { status: 400 });
  const res = await apiFetch(`/catalog/categories/${slug}/attributes?form=1`, {
    headers: { 'accept-language': 'pt' },
    next: { revalidate: 3600 },
  });
  const text = await res.text();
  return new Response(text, {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  });
}

export const GET = withApi(handleGET);
