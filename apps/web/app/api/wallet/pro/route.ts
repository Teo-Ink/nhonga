// BFF: subscribe to or renew a Nhonga Pro plan for the signed-in seller, paid
// from the shop's wallet balance. An empty body means one month of Pro Loja.
import { cookies } from 'next/headers';
import { SESSION_COOKIE, apiFetch, idempotency, withApi } from '../../../../lib/bff';

async function handlePOST(req: Request): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return Response.json({ detail: 'Inicie sessão.' }, { status: 401 });
  const raw = (await req.json().catch(() => ({}))) as {
    planCode?: unknown;
    months?: unknown;
    immediateStart?: unknown;
  };
  const body: { planCode?: string; months?: number; immediateStart?: boolean } = {};
  if (typeof raw.planCode === 'string') body.planCode = raw.planCode;
  if (typeof raw.months === 'number') body.months = raw.months;
  // LEGAL-01: the buyer's "start now" request must reach the API, which
  // refuses the plan without it.
  if (raw.immediateStart === true) body.immediateStart = true;
  const res = await apiFetch(`/wallet/pro`, {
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
  const text = await res.text();
  return new Response(text, {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  });
}

export const POST = withApi(handlePOST);
