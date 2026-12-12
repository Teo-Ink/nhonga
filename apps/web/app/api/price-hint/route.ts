// BFF: what similar listings ask, for the publish form (GROW-06).
import { apiFetch, withApi } from '../../../lib/bff';

export const GET = withApi(async (req: Request) => {
  const u = new URL(req.url);
  const qs = new URLSearchParams({
    category: (u.searchParams.get('category') ?? '').slice(0, 64),
    title: (u.searchParams.get('title') ?? '').slice(0, 140),
  });
  const res = await apiFetch(`/catalog/price-hint?${qs}`, { cache: 'no-store' });
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' },
  });
});
