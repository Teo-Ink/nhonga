#!/usr/bin/env node
// Launch-day smoke test (GTM action A10). Runs the checks of
// docs/runbooks/primeiro-apply-producao.md section 5, and the go-to-market
// audit's, against a running site in under a minute. Read-only: it signs in
// as nobody, buys nothing and counts no impressions (it asks for ads with
// count=0, as a robot would).
//
//   node scripts/smoke.mjs                     # production
//   node scripts/smoke.mjs staging             # staging
//   node scripts/smoke.mjs http://localhost:3101 http://localhost:3100
//
// Exit code 1 when a check FAILS. A WARN is something to look at that does not
// stop the launch on its own (for example the legal pages still in draft).

const SITES = {
  production: ['https://nhonga.co.mz', 'https://api.nhonga.co.mz/v1'],
  staging: ['https://staging.nhonga.co.mz', 'https://api-staging.nhonga.co.mz/v1'],
};
const [first = 'production', second] = process.argv.slice(2);
const [web, api] = SITES[first] ?? [first, second ?? ''];
if (!api) {
  console.error('Give the web and the API address, or "production" / "staging".');
  process.exit(2);
}
const isHttps = web.startsWith('https://');
// Staging runs in demonstration mode on purpose (simulated payments, the demo
// advertiser panel), so the checks that only production must pass are
// reported there for information, not as failures.
const isStaging = first === 'staging' || /\/\/staging\./.test(web);
const prodOnly = (name, detail) => (isStaging ? info(name, detail) : fail(name, detail));

const results = [];
const pass = (name, detail = '') => results.push({ level: 'PASS', name, detail });
const fail = (name, detail = '') => results.push({ level: 'FAIL', name, detail });
const warn = (name, detail = '') => results.push({ level: 'WARN', name, detail });
const info = (name, detail = '') => results.push({ level: 'INFO', name, detail });

async function get(url, init = {}) {
  const res = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    ...init,
    headers: { 'user-agent': 'NhongaSmoke/1.0 (+uptime check)', ...(init.headers ?? {}) },
  });
  const text = await res.text().catch(() => '');
  return { res, text };
}

async function check(name, fn) {
  try {
    await fn();
  } catch (e) {
    fail(name, e instanceof Error ? e.message : String(e));
  }
}

await check('Home page answers 200 and is the site, not the holding page', async () => {
  const { res, text } = await get(`${web}/`);
  if (res.status !== 200) return fail('Home page', `HTTP ${res.status}`);
  if (/brevemente/i.test(text) && text.length < 2000) {
    return fail('Home page', 'still the "Brevemente" holding page: production is paused');
  }
  pass('Home page', `${Math.round(text.length / 1024)} KB`);
});

if (isHttps) {
  await check('http redirects to https', async () => {
    const { res } = await get(web.replace('https://', 'http://') + '/');
    const to = res.headers.get('location') ?? '';
    if (res.status === 301 || res.status === 308) {
      if (to.startsWith('https://')) return pass('http → https', `${res.status}`);
    }
    fail('http → https', `HTTP ${res.status} ${to}`);
  });
}

await check('Security headers', async () => {
  const { res } = await get(`${web}/entrar`);
  const csp = res.headers.get('content-security-policy') ?? '';
  const hsts = res.headers.get('strict-transport-security') ?? '';
  if (!/'nonce-[^']+'/.test(csp)) fail('Content-Security-Policy with a nonce', csp || 'missing');
  else pass('Content-Security-Policy with a nonce');
  if (isHttps) {
    if (/max-age=\d{7,}/.test(hsts)) pass('Strict-Transport-Security', hsts);
    else fail('Strict-Transport-Security', hsts || 'missing');
  }
});

await check('API ready', async () => {
  const { res, text } = await get(`${api}/health/ready`);
  if (res.status === 200) pass('API /health/ready', text.slice(0, 80));
  else fail('API /health/ready', `HTTP ${res.status} ${text.slice(0, 120)}`);
});

await check('Payments mode', async () => {
  const { res, text } = await get(`${api}/checkout/methods`);
  if (res.status !== 200) return fail('API /checkout/methods', `HTTP ${res.status}`);
  const mode = JSON.parse(text).mode;
  if (mode === 'live') pass('Payments are live (PawaPay)');
  else warn('Payments are not live', `mode: ${mode} (PawaPay token missing?)`);
});

await check('Sign-in channels', async () => {
  const { res, text } = await get(`${web}/api/auth/channels`);
  if (res.status !== 200) return warn('Sign-in channels', `HTTP ${res.status}`);
  pass('Sign-in channels', text.slice(0, 80));
});

await check('Social sign-in providers', async () => {
  const { res, text } = await get(`${web}/api/auth/social/providers`);
  if (res.status !== 200) return warn('Google / Facebook sign-in', `HTTP ${res.status}`);
  const list = JSON.parse(text).providers ?? [];
  if (list.includes('google') && list.includes('facebook')) pass('Google and Facebook sign-in');
  else warn('Google / Facebook sign-in', `only: ${list.join(', ') || 'none'}`);
});

await check('Ads are served and robots are not counted', async () => {
  const { res, text } = await get(`${api}/ads?placement=homecard&count=0`);
  if (res.status !== 200) return fail('Ads API', `HTTP ${res.status}`);
  const { ad } = JSON.parse(text);
  pass('Ads API (not counted)', ad ? `homecard: ${ad.advertiser}` : 'homecard: house promo');
  const bad = await get(`${api}/ads/report/not-a-real-token`);
  if (bad.res.status === 404) pass('Unknown report link is 404');
  else fail('Unknown report link is 404', `HTTP ${bad.res.status}`);
});

await check('Advertising page is the real one', async () => {
  const { res, text } = await get(`${web}/anunciar`);
  if (res.status !== 200) return fail('/anunciar', `HTTP ${res.status}`);
  if (/nada é cobrado/i.test(text)) {
    prodOnly('/anunciar', 'shows the demo payment form (right on staging, wrong in production)');
  } else pass('/anunciar shows "Pedir uma proposta"');
  const painel = await get(`${web}/anunciar/painel`);
  if (painel.res.status === 404) pass('/anunciar/painel (demo) is hidden');
  else prodOnly('/anunciar/painel (demo) is hidden', `HTTP ${painel.res.status} (demo mode)`);
});

await check('Legal pages', async () => {
  for (const path of ['/termos', '/privacidade']) {
    const { res, text } = await get(`${web}${path}`);
    if (res.status !== 200) {
      fail(path, `HTTP ${res.status}`);
      continue;
    }
    const left = text.match(/\[(número|morada|nome|prazo[^\]]*|confirmar[^\]]*|definir[^\]]*)\]/g);
    if (left) warn(`${path} still has blanks`, [...new Set(left)].join(' '));
    else pass(`${path} complete`);
  }
});

await check('Search engines', async () => {
  const robots = await get(`${web}/robots.txt`);
  const sitemap = await get(`${web}/sitemap.xml`);
  if (robots.res.status !== 200) return fail('robots.txt', `HTTP ${robots.res.status}`);
  const closed = /Disallow:\s*\/\s*$/m.test(robots.text);
  if (closed) warn('Site closed to search engines', 'site_indexable = false (open it at launch)');
  else pass('robots.txt open');
  if (sitemap.res.status === 200) pass('sitemap.xml');
  else warn('sitemap.xml', `HTTP ${sitemap.res.status}`);
});

const icon = { PASS: 'ok  ', INFO: 'info', WARN: 'warn', FAIL: 'FAIL' };
console.log(`\nNhonga smoke test: ${web}  ·  ${api}\n`);
for (const r of results)
  console.log(`${icon[r.level]}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
const failed = results.filter((r) => r.level === 'FAIL').length;
const warned = results.filter((r) => r.level === 'WARN').length;
const noted = results.filter((r) => r.level === 'INFO').length;
console.log(
  `\n${results.length - failed - warned - noted} passed, ${warned} to look at, ${failed} failed` +
    (noted ? `, ${noted} for information (staging demo mode).` : '.'),
);
process.exit(failed > 0 ? 1 : 0);
