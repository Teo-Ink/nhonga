// k6: visitors browsing staging (PERF-03). Never against production: the
// address is fixed in the workflow, and this script refuses anything that is
// not the staging site.
//
// It runs on several machines at once (docs/audit/ci/load-test.yml.proposta),
// each one a different address, like real visitors. Each machine stays under
// the limits that protect the site per address (firewall: 3000 requests in
// 5 minutes; API: 1200 calls a minute), so no protection is changed for the
// test. If a machine is limited anyway, the run counts it ("limited").
//
// RATE_1 and RATE_2 are pages per MINUTE for this machine. With 7 machines,
// 43 and 171 give 5 and 20 pages a second in total.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Counter, Rate } from 'k6/metrics';

const BASE = __ENV.BASE || '';
const SMOKE = __ENV.SMOKE === '1';
const RATE_1 = Number(__ENV.RATE_1 || 43);
const RATE_2 = Number(__ENV.RATE_2 || 171);
const RUNNER = __ENV.RUNNER || '0';

const TERMS = ['toyota', 'apartamento', 'samsung', 'capulana', 'canalizador', 'arroz', 'casa'];
const CATEGORIES = ['viaturas', 'imoveis', 'telemoveis', 'empregos', 'servicos', 'moda'];

const limited = new Counter('limited');
const serverErrors = new Rate('server_errors');

// A full run: 1 minute up to the first level, 5 minutes there, 2 minutes up to
// the second, 10 minutes there, 30 seconds down. A smoke run only proves that
// the script and the workflow work: half a minute at a few pages a minute.
const stages = SMOKE
  ? [
      { duration: '10s', target: 12 },
      { duration: '20s', target: 12 },
    ]
  : [
      { duration: '1m', target: RATE_1 },
      { duration: '5m', target: RATE_1 },
      { duration: '2m', target: RATE_2 },
      { duration: '10m', target: RATE_2 },
      { duration: '30s', target: 0 },
    ];

export const options = {
  scenarios: {
    browse: {
      executor: 'ramping-arrival-rate',
      startRate: 0,
      timeUnit: '1m',
      preAllocatedVUs: 20,
      maxVUs: 80,
      stages,
    },
  },
  userAgent: 'nhonga-load-test/1 (PERF-03; authorised by the owner; staging only)',
  thresholds: {
    // Stop the run: more than 5% of pages failing, looked at after one minute.
    server_errors: [{ threshold: 'rate<0.05', abortOnFail: true, delayAbortEval: '1m' }],
    // Reported, not enforced here: the goals of the audit's plan.
    http_req_duration: ['p(95)<1500'],
    http_req_failed: ['rate<0.01'],
    // One line per kind of page in the summary.
    'http_req_duration{page:home}': ['p(95)<60000'],
    'http_req_duration{page:category}': ['p(95)<60000'],
    'http_req_duration{page:listing}': ['p(95)<60000'],
    'http_req_duration{page:search}': ['p(95)<60000'],
    // And one per level of traffic (the ramps between them are left out).
    'http_req_duration{step:1}': ['p(95)<60000'],
    'http_req_duration{step:2}': ['p(95)<60000'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

const pick = (a) => a[Math.floor(Math.random() * a.length)];

/** Which level of traffic a request belongs to, from the time since the start. */
function step() {
  if (SMOKE) return 'smoke';
  const min = exec.instance.currentTestRunDuration / 60000;
  if (min >= 1 && min < 6) return '1';
  if (min >= 8 && min < 18) return '2';
  return 'ramp';
}

export function setup() {
  if (!/^https:\/\/staging\.nhonga\.co\.mz$/.test(BASE)) {
    throw new Error(`BASE must be the staging site, got "${BASE}"`);
  }
  // Real listings to open, taken from the feed once.
  const res = http.get(`${BASE}/api/listings`, { tags: { page: 'setup' } });
  let slugs = [];
  try {
    const body = res.json();
    const items = Array.isArray(body) ? body : body.items || body.products || [];
    slugs = items.map((i) => i && i.slug).filter((s) => typeof s === 'string');
  } catch (_) {
    /* no feed: listings are left out of the mix */
  }
  return { slugs };
}

export default function (data) {
  const r = Math.random();
  let url;
  let page;
  if (r < 0.3) {
    url = `${BASE}/`;
    page = 'home';
  } else if (r < 0.5) {
    url = `${BASE}/categoria/${pick(CATEGORIES)}`;
    page = 'category';
  } else if (r < 0.7 && data.slugs.length > 0) {
    url = `${BASE}/produto/${pick(data.slugs)}`;
    page = 'listing';
  } else {
    url = `${BASE}/pesquisa?q=${pick(TERMS)}`;
    page = 'search';
  }
  const res = http.get(url, { tags: { page, step: step() } });
  if (res.status === 429 || res.status === 403) limited.add(1, { page });
  serverErrors.add(res.status === 0 || res.status >= 500);
  check(res, { 'page answered 200': (x) => x.status === 200 });
}

export function handleSummary(data) {
  const m = data.metrics;
  const v = (name, key) => (m[name] && m[name].values ? m[name].values[key] : null);
  const out = {
    runner: RUNNER,
    smoke: SMOKE,
    requests: v('http_reqs', 'count'),
    requestsPerSecond: v('http_reqs', 'rate'),
    failedRate: v('http_req_failed', 'rate'),
    serverErrorRate: v('server_errors', 'rate'),
    limited: v('limited', 'count') || 0,
    dropped: v('dropped_iterations', 'count') || 0,
    durationMs: {
      all: m.http_req_duration ? m.http_req_duration.values : null,
      step1: m['http_req_duration{step:1}'] ? m['http_req_duration{step:1}'].values : null,
      step2: m['http_req_duration{step:2}'] ? m['http_req_duration{step:2}'].values : null,
      home: m['http_req_duration{page:home}'] ? m['http_req_duration{page:home}'].values : null,
      category: m['http_req_duration{page:category}']
        ? m['http_req_duration{page:category}'].values
        : null,
      listing: m['http_req_duration{page:listing}']
        ? m['http_req_duration{page:listing}'].values
        : null,
      search: m['http_req_duration{page:search}']
        ? m['http_req_duration{page:search}'].values
        : null,
    },
  };
  const line = (name, d) =>
    d
      ? `${name.padEnd(9)} med ${Math.round(d.med)} ms  p95 ${Math.round(d['p(95)'])} ms  p99 ${Math.round(d['p(99)'])} ms  max ${Math.round(d.max)} ms`
      : `${name.padEnd(9)} (none)`;
  const text = [
    `runner ${RUNNER}: ${out.requests} requests, ${(out.requestsPerSecond || 0).toFixed(2)} per second`,
    `failed ${((out.failedRate || 0) * 100).toFixed(2)}%  5xx ${((out.serverErrorRate || 0) * 100).toFixed(2)}%  limited ${out.limited}  dropped ${out.dropped}`,
    line('all', out.durationMs.all),
    line('step 1', out.durationMs.step1),
    line('step 2', out.durationMs.step2),
    line('home', out.durationMs.home),
    line('category', out.durationMs.category),
    line('listing', out.durationMs.listing),
    line('search', out.durationMs.search),
    '',
  ].join('\n');
  return { stdout: text, [`/out/summary-${RUNNER}.json`]: JSON.stringify(out, null, 2) };
}
