import { NextResponse } from 'next/server';
import { apiFetch, readJson, withApi } from '../../../../../lib/bff';
import { isRobotUserAgent } from '../../../../../lib/robots-ua';
import { siteOrigin } from '../../../../../lib/site';

// Promo click tracker: records the click on the API, then redirects to the
// advertiser's URL. Only redirects to the campaign's stored http(s) URL (set by
// admin/booking), never a caller-supplied one — so this is not an open redirect.
// Path is /api/spot (not /api/ads) so ad blockers don't block the click.
async function handleGET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params;
  try {
    // A robot following the link is sent on but not counted (GTM-09).
    const robot = isRobotUserAgent(_req.headers.get('user-agent'));
    const res = await apiFetch(`/ads/${encodeURIComponent(id)}/click${robot ? '?count=0' : ''}`, {
      method: 'POST',
      cache: 'no-store',
    });
    if (res.ok) {
      const { clickUrl } = (await readJson(res)) as { clickUrl?: string };
      if (clickUrl && /^https?:\/\//i.test(clickUrl)) {
        return NextResponse.redirect(clickUrl, 302);
      }
    }
  } catch {
    /* fall through */
  }
  // Not from the request's own address: behind the load balancer that is an
  // internal one (AUD-69).
  return NextResponse.redirect(`${await siteOrigin()}/`, 302);
}

export const GET = withApi(handleGET);
