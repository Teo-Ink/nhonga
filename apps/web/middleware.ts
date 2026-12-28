import { NextResponse, type NextRequest } from 'next/server';
import {
  contentSecurityPolicy,
  imageHostsFromEnv,
  isCrossSiteWrite,
} from './lib/security-headers.mjs';
import { wwwRedirect } from './lib/www-redirect';
import { SAVER_COOKIE, lighterImageQuery, saverWanted } from './lib/data-saver';

// Per-request Content-Security-Policy with a nonce (SEC-10 / P2-07), and HSTS
// when the request reached us over HTTPS (SEC-03; the ALB sets
// x-forwarded-proto, so turning HTTPS on needs no code change).
//
// Next.js reads the nonce from the request's CSP header and puts it on its own
// scripts; the layout puts it on the theme boot script (x-nonce).
const HSTS_VALUE = 'max-age=31536000; includeSubDomains';
const imageHosts = imageHostsFromEnv({
  IMAGE_HOSTS: process.env.IMAGE_HOSTS,
  NEXT_PUBLIC_DEMO_MODE: process.env.NEXT_PUBLIC_DEMO_MODE,
  NODE_ENV: process.env.NODE_ENV,
});
const dev = process.env.NODE_ENV !== 'production';

export function middleware(req: NextRequest) {
  const canonical = wwwRedirect(
    req.headers.get('x-forwarded-host') ?? req.headers.get('host'),
    process.env.SITE_URL,
    `${req.nextUrl.pathname}${req.nextUrl.search}`,
  );
  // 308: permanent, like 301, and a form post keeps its body.
  if (canonical) return NextResponse.redirect(canonical, 308);

  // "Poupar dados" (GROW-04): lighter photos from the image optimiser.
  if (req.nextUrl.pathname === '/_next/image') {
    if (!saverWanted(req.cookies.get(SAVER_COOKIE)?.value, req.headers.get('save-data'))) {
      return NextResponse.next();
    }
    const lighter = lighterImageQuery(req.nextUrl.searchParams);
    if (!lighter) return NextResponse.next();
    const url = req.nextUrl.clone();
    url.search = lighter.toString();
    const res = NextResponse.rewrite(url);
    res.headers.set('Vary', 'Cookie, Save-Data');
    return res;
  }

  // A write to our API from another site's page is refused (PRE-03).
  if (
    isCrossSiteWrite({
      method: req.method,
      path: req.nextUrl.pathname,
      origin: req.headers.get('origin'),
      host: req.headers.get('x-forwarded-host') ?? req.headers.get('host'),
    })
  ) {
    return NextResponse.json(
      { status: 403, title: 'Forbidden', detail: 'Pedido recusado.' },
      { status: 403 },
    );
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy({ dev, imageHosts, nonce });

  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);

  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  if (req.headers.get('x-forwarded-proto') === 'https') {
    res.headers.set('Strict-Transport-Security', HSTS_VALUE);
  }
  return res;
}

export const config = {
  // Pages and route handlers; static files and prefetches need no nonce.
  matcher: [
    // Photos, only to make them lighter in "Poupar dados" (GROW-04).
    '/_next/image',
    {
      source: '/((?!_next/static|_next/image|favicon.ico|icons/|fonts/).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
