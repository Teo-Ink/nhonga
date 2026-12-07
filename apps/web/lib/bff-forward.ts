// Forwards a request to the API with the session token and returns the API's
// answer as it is (status and body), for BFF routes that add nothing of their own.
import { cookies } from 'next/headers';
import { SESSION_COOKIE, apiFetch } from './bff';

export async function forwardWithSession(
  path: string,
  method: 'GET' | 'PATCH' | 'POST' | 'DELETE',
  req?: Request,
): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return Response.json({ message: 'Inicie sessão.' }, { status: 401 });
  const res = await apiFetch(path, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'accept-language': 'pt',
      ...(req ? { 'content-type': 'application/json' } : {}),
    },
    ...(req ? { body: await req.text() } : {}),
    cache: 'no-store',
  });
  // A 204 carries no body, and Response refuses one.
  if (res.status === 204) return new Response(null, { status: 204 });
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  });
}
