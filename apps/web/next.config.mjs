import { fileURLToPath } from 'node:url';
import { imageHostsFromEnv, securityHeaders } from './lib/security-headers.mjs';

// Mirrors lib/demo.ts: on in `next dev`, off in production builds unless
// NEXT_PUBLIC_DEMO_MODE=1.
const demoFlag = process.env.NEXT_PUBLIC_DEMO_MODE;
const isDemo =
  demoFlag === '1' ||
  demoFlag === 'true' ||
  (demoFlag === undefined && process.env.NODE_ENV !== 'production');

// Remote hosts the image optimizer may fetch from. Listing photos are served by
// Nhonga itself (/api/media), so production needs none unless IMAGE_HOSTS lists
// e.g. the CDN domain. A wildcard would let anyone use our server to fetch and
// resize arbitrary images.
const imageHosts = imageHostsFromEnv(process.env);

// The container image (apps/web/Dockerfile) sets NEXT_OUTPUT=standalone to get a
// self-contained server bundle. Tracing starts at the monorepo root so the
// workspace package (@nhonga/shared) is included. Local builds are unchanged.
const standalone = process.env.NEXT_OUTPUT === 'standalone';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Don't advertise the framework (SEC-03).
  poweredByHeader: false,
  // AUD-15: keep the title and description in <head> for every visitor. By
  // default Next streams them into <body> for browsers, where link previews
  // and SEO checkers that do not run scripts miss the description.
  htmlLimitedBots: /.*/,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders({ dev: process.env.NODE_ENV !== 'production', imageHosts }),
      },
      // The icon sprite is requested as /icons.svg?v=<hash of its content>
      // (components/icon-sprite.ts), so a browser may keep it for good.
      {
        source: '/icons.svg',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
  ...(standalone
    ? {
        output: 'standalone',
        outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
      }
    : {}),
  images: {
    // Widths the image optimiser offers (PERF-01). The defaults go up to
    // 3840 px and every image lists all of them in its srcset: a listing card
    // that is never wider than 300 px carried eleven addresses, 1.6 KB each
    // time. These cover a 3x phone at full width (1200) and a desktop (1920).
    deviceSizes: [640, 828, 1080, 1200, 1920],
    remotePatterns: imageHosts.map((hostname) => ({ protocol: 'https', hostname })),
    // The /ph fallback placeholder is a local route carrying a query string
    // (?c=&t=). Declaring it satisfies next/image's localPatterns requirement
    // (advisory now, required in Next 16). Omitting `search` allows any query.
    localPatterns: [{ pathname: '/ph' }, { pathname: '/api/media/**' }],
    // The demo product images are self-generated SVG placeholders served from
    // /ph. We generate the SVG ourselves, so allowing it is safe here.
    dangerouslyAllowSVG: true,
    contentDispositionType: 'attachment',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
  // @nhonga/shared ships ESM from dist; let Next transpile the workspace package.
  transpilePackages: ['@nhonga/shared'],
  async redirects() {
    return [
      // Selling starts by publishing an ad (OLX-style); the shop is created
      // with the first listing. The old multi-step onboarding saved nothing.
      { source: '/vender/comecar', destination: '/vender/novo', permanent: false },
      // Jobs left Nhonga on 28 Dec 2026 (owner's decision, CAT-01); old links
      // land on the search.
      { source: '/categoria/empregos', destination: '/pesquisa', permanent: false },
      // Outside demo mode, promotions and "Loja Pro" are bought from the wallet
      // on the seller dashboard; these older pages used simulated payments.
      ...(isDemo
        ? []
        : [
            { source: '/vender/promover', destination: '/vender', permanent: false },
            { source: '/vender/verificar', destination: '/vender', permanent: false },
          ]),
    ];
  },
};
export default nextConfig;
