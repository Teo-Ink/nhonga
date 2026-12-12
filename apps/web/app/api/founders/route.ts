// BFF: "Loja fundadora" places left and the signed-in shop's state (GROW-09).
import { cookies } from 'next/headers';
import { SESSION_COOKIE, apiFetch, withApi } from '../../../lib/bff';

export const GET = withApi(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const res = await apiFetch('/subscriptions/founders', {
    headers: token ? { authorization: `Bearer ${token}` } : {},
    cache: 'no-store',
  });
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
});
