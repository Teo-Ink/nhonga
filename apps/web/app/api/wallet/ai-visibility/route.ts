// BFF: buy Visibilidade IA (AI-08) from the shop's wallet balance.
import { cookies } from 'next/headers';
import { SESSION_COOKIE, apiFetch, idempotency, withApi } from '../../../../lib/bff';

async function handlePOST(req: Request): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return Response.json({ detail: 'Inicie sessão.' }, { status: 401 });
  const raw = (await req.json().catch(() => ({}))) as {
    months?: unknown;
    immediateStart?: unknown;
  };
  const body: { months?: number; immediateStart?: boolean } = {};
  if (typeof raw.months === 'number') body.months = raw.months;
  if (raw.immediateStart === true) body.immediateStart = true;
  const res = await apiFetch(`/wallet/ai-visibility`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: {
      'content-type': 'application/json',
      ...idempotency(req),
      authorization: `Bearer ${token}`,
      'accept-language': 'pt',
    },
    cache: 'no-store',
  });
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  });
}

export const POST = withApi(handlePOST);
