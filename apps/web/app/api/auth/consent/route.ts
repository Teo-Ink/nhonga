import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, apiFetch, withApi } from '../../../../lib/bff';

// Records that the signed-in person agreed to their data being handled outside
// Mozambique (LEGAL-01). The sign-in with a code sends it with the code; this
// route is for accounts opened with Google or Facebook.
async function handlePOST(): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ message: 'Sessão em falta.' }, { status: 401 });
  const res = await apiFetch(`/auth/me/consent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ transfer: true }),
    cache: 'no-store',
  });
  return NextResponse.json({ ok: res.ok }, { status: res.ok ? 200 : res.status });
}

export const POST = withApi(handlePOST);
