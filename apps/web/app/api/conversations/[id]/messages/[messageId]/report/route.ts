// BFF: report a message the other side sent (AUD-14).
import { cookies } from 'next/headers';
import { SESSION_COOKIE, apiFetch, withApi } from '../../../../../../../lib/bff';

async function handlePOST(
  req: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> },
): Promise<Response> {
  const { id, messageId } = await params;
  const body = await req.text();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const res = await apiFetch(
    `/conversations/${encodeURIComponent(id)}/messages/${encodeURIComponent(messageId)}/report`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body,
      cache: 'no-store',
    },
  );
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  });
}

export const POST = withApi(handlePOST);
