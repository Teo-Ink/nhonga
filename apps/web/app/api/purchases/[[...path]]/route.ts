// BFF of the Compra Protegida (BUY-01). Passes the calls listed in
// lib/purchases on to the API with the person's session; the API decides who
// may do what. Bodies go through as bytes, because some answers are photos.
import { cookies } from 'next/headers';
import { SESSION_COOKIE, apiFetch, withApi } from '../../../../lib/bff';
import { purchaseRoute } from '../../../../lib/purchases';

type Ctx = { params: Promise<{ path?: string[] }> };

async function handle(method: 'GET' | 'POST', req: Request, ctx: Ctx): Promise<Response> {
  const { path } = await ctx.params;
  const to = purchaseRoute(method, path ?? [], new URL(req.url).searchParams);
  if (!to) return Response.json({ message: 'Não encontrado.' }, { status: 404 });
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token && !to.open) return Response.json({ message: 'Inicie sessão.' }, { status: 401 });
  const res = await apiFetch(to.path, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'accept-language': 'pt',
      ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
    },
    ...(method === 'POST' ? { body: (await req.text()) || '{}', timeoutMs: 45_000 } : {}),
    cache: 'no-store',
  });
  return new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: {
      'content-type': res.headers.get('content-type') ?? 'application/json',
      'cache-control': 'private, no-store',
    },
  });
}

export const GET = withApi((req: Request, ctx: Ctx) => handle('GET', req, ctx));
export const POST = withApi((req: Request, ctx: Ctx) => handle('POST', req, ctx));
