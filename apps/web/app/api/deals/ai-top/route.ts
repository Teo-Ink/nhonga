// BFF: the Modo IA top 5 (AI-08). Public; the session, when there is one, is
// passed on so a signed-in viewer is counted once per seller per month.
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, apiFetch, readJson, withApi } from '../../../../lib/bff';

export const maxDuration = 30;

async function handlePOST(req: Request): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const lang = req.headers.get('accept-language')?.toLowerCase().startsWith('en') ? 'en' : 'pt';
  const res = await apiFetch(`/deals/ai-top`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'accept-language': lang,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: await req.text(),
    cache: 'no-store',
  });
  const data = await readJson(res).catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export const POST = withApi(handlePOST);
