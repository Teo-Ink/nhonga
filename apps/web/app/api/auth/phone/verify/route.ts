// Confirm a phone number on an account that has none (AUTH-10), step "verify".
// Every account needs one (sign-in standard, 20 Dec 2026). When the number
// already had a Nhonga account, the Google/Facebook sign-in is linked to it and
// the API returns a session for that account: the cookie is swapped here.
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, apiFetch, readJson, withApi } from '../../../../../lib/bff';
import { sessionCookie } from '../../../../../lib/session-cookie';

async function handlePOST(req: Request): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ message: 'Inicie sessão.' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const res = await apiFetch('/auth/phone/verify', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'accept-language': 'pt',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const data = (await readJson<Record<string, unknown>>(res)) ?? {};
  if (!res.ok) {
    return NextResponse.json(
      { message: data['detail'] ?? data['message'] ?? 'Não foi possível confirmar o número.' },
      { status: res.status },
    );
  }
  const { session, ...user } = data as { session?: { sessionToken?: unknown } };
  const out = NextResponse.json(user);
  if (session && typeof session.sessionToken === 'string') {
    out.cookies.set(sessionCookie(session.sessionToken));
  }
  return out;
}

export const POST = withApi(handlePOST);
