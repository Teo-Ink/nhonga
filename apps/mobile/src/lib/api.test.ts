// The app's API client, tested without a device: requests are captured by a
// fake fetch and the secure store is an in-memory stub (see test/).
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import * as store from 'expo-secure-store';
import {
  clearToken,
  deleteAccount,
  formatMZN,
  getToken,
  getWallet,
  listProducts,
  me,
  recordEvent,
  removeFavorite,
  requestOtp,
  revealContact,
  sendCrashReport,
  setToken,
  startTopup,
  imageUri,
  getCheckout,
  checkoutMethods,
  verifyOtp,
} from './api.ts';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}
let calls: Call[] = [];
let respond: (call: Call) => { status?: number; json?: unknown } = () => ({ json: {} });

globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
  const call: Call = {
    url: String(input),
    method: init.method ?? 'GET',
    headers: Object.fromEntries(
      Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    ),
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  };
  calls.push(call);
  const r = respond(call);
  return new Response(JSON.stringify(r.json ?? {}), {
    status: r.status ?? 200,
    headers: { 'content-type': 'application/json' },
  });
}) as typeof fetch;

const stub = store as unknown as { reset(): void; state: { failing: boolean } };

beforeEach(async () => {
  calls = [];
  respond = () => ({ json: {} });
  stub.reset();
  await clearToken();
});

describe('catalogue requests', () => {
  it('calls the versioned API and sends only the filters that were set', async () => {
    await listProducts({
      q: '  toyota ',
      category: 'viaturas',
      sort: 'price_asc',
      minPriceCents: 0,
    });
    const url = new URL(calls[0]!.url);
    assert.equal(url.pathname, '/v1/catalog/products');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      limit: '48',
      q: 'toyota',
      category: 'viaturas',
      sort: 'price_asc',
      minPrice: '0',
    });
    assert.equal(calls[0]!.headers['accept-language'], 'pt');
  });

  it('leaves the default sort and empty search out of the URL', async () => {
    await listProducts({ q: '   ', sort: 'relevance', limit: 12 });
    assert.equal(new URL(calls[0]!.url).search, '?limit=12');
  });

  it('browses without a session token even when signed in', async () => {
    await setToken('tok-1');
    await listProducts();
    assert.equal(calls[0]!.headers['authorization'], undefined);
  });
});

describe('session', () => {
  it('keeps the token in the secure store and sends it on private calls', async () => {
    await setToken('tok-1');
    assert.equal(await getToken(), 'tok-1');
    await getWallet();
    assert.equal(calls[0]!.url.endsWith('/v1/wallet'), true);
    assert.equal(calls[0]!.headers['authorization'], 'Bearer tok-1');
  });

  it('sends no authorization header when signed out', async () => {
    await me();
    assert.equal(calls[0]!.headers['authorization'], undefined);
  });

  // AUD-74: the API answers with the account itself, not inside `user`.
  it('knows who is signed in when the app opens again', async () => {
    respond = () => ({ json: { id: 'u1', displayName: 'Ana', phoneE164: '+258841234567' } });
    assert.equal((await me()).user?.displayName, 'Ana');
    respond = () => ({ json: {} });
    assert.equal((await me()).user, null);
  });

  it('forgets the token on sign-out', async () => {
    await setToken('tok-1');
    await clearToken();
    assert.equal(await getToken(), null);
  });

  it('still works where secure storage is unavailable (memory fallback)', async () => {
    stub.state.failing = true;
    await setToken('tok-web');
    assert.equal(await getToken(), 'tok-web');
    await clearToken();
    assert.equal(await getToken(), null);
  });

  it('signs in with the code and never sends a phone to verify', async () => {
    respond = (c) =>
      c.url.endsWith('/request')
        ? { json: { challengeId: 'ch-1' } }
        : { json: { sessionToken: 's', user: { id: 'u' } } };
    const { challengeId } = await requestOtp('+258841234567');
    await verifyOtp(challengeId, '123456');
    assert.deepEqual(calls[0]!.body, { phone: '+258841234567' });
    assert.deepEqual(calls[1]!.body, { challengeId: 'ch-1', code: '123456' });
  });

  it('deletes the account with the session and reports a failure in Portuguese', async () => {
    await setToken('tok-1');
    await deleteAccount();
    assert.equal(calls[0]!.method, 'DELETE');
    assert.equal(calls[0]!.headers['authorization'], 'Bearer tok-1');
    respond = () => ({ status: 500 });
    await assert.rejects(deleteAccount(), /Não foi possível eliminar a conta/);
  });
});

describe('money', () => {
  it('starts a top-up on the real payment route, with the wallet and the idempotency key', async () => {
    await setToken('tok-1');
    respond = () => ({
      status: 201,
      json: {
        id: 'p1',
        status: 'pending',
        amountCents: 50_000,
        checkoutUrl: 'https://pay.example/p1',
      },
    });
    const c = await startTopup(50_000, 'emola', 'key-abc');
    assert.equal(calls[0]!.method, 'POST');
    assert.equal(calls[0]!.url.endsWith('/v1/checkout/topup'), true);
    assert.equal(calls[0]!.headers['idempotency-key'], 'key-abc');
    assert.equal(calls[0]!.headers['authorization'], 'Bearer tok-1');
    assert.deepEqual(calls[0]!.body, { amountCents: 50_000, method: 'emola', returnTo: 'app' });
    assert.equal(c.checkoutUrl, 'https://pay.example/p1');
  });

  it('asks how a payment stands with the session, and for the wallets without one', async () => {
    await setToken('tok-1');
    respond = () => ({ status: 200, json: { id: 'p 1', status: 'paid' } });
    await getCheckout('p 1');
    assert.equal(calls[0]!.url.endsWith('/v1/checkout/p%201'), true);
    assert.equal(calls[0]!.headers['authorization'], 'Bearer tok-1');
    respond = () => ({ status: 200, json: { mode: 'live', methods: ['mpesa', 'emola'] } });
    const m = await checkoutMethods();
    assert.equal(calls[1]!.url.endsWith('/v1/checkout/methods'), true);
    assert.deepEqual(m.methods, ['mpesa', 'emola']);
  });

  it("shows the API's own message when a payment is refused", async () => {
    respond = () => ({ status: 400, json: { detail: 'Saldo insuficiente.' } });
    await assert.rejects(startTopup(100, 'mpesa', 'k'), /Saldo insuficiente\./);
  });

  it('falls back to a generic error when the API gives no message', async () => {
    respond = () => ({ status: 503 });
    await assert.rejects(startTopup(100, 'mpesa', 'k'), /POST \/checkout\/topup → 503/);
  });

  it('formats meticais the Mozambican way', () => {
    assert.equal(formatMZN(0), '0,00 MT');
    assert.equal(formatMZN(15_000), '150,00 MT');
    assert.equal(formatMZN(123_456_789), '1.234.567,89 MT');
    assert.equal(formatMZN(-250), '-2,50 MT');
    assert.equal(formatMZN(99.6), '1,00 MT');
  });
});

describe('seller contact (PRIV-01)', () => {
  it('asks for the number by listing and returns it', async () => {
    respond = () => ({ json: { whatsapp: '258841234567', phone: null } });
    const n = await revealContact({ productSlug: 'toyota-runx' });
    assert.deepEqual(n, { whatsapp: '258841234567', phone: null });
    assert.equal(calls[0]!.url.endsWith('/v1/catalog/contacts'), true);
    assert.deepEqual(calls[0]!.body, { productSlug: 'toyota-runx' });
  });

  it('returns null, not an exception, when the limit is reached', async () => {
    respond = () => ({ status: 429, json: { detail: 'Demasiados pedidos.' } });
    assert.equal(await revealContact({ vendorSlug: 'mama-rosa' }), null);
  });
});

describe('best-effort calls', () => {
  it('never throws from an engagement event, even offline', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
    assert.doesNotThrow(() => recordEvent('toyota-runx', 'share'));
    await new Promise((r) => setTimeout(r, 5));
    globalThis.fetch = real;
  });

  it('posts crash reports to the API and swallows failures', async () => {
    sendCrashReport({ source: 'mobile', message: 'TypeError: x', platform: 'android 14' });
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(calls[0]!.url.endsWith('/v1/client-errors'), true);
    assert.deepEqual(calls[0]!.body, {
      source: 'mobile',
      message: 'TypeError: x',
      platform: 'android 14',
    });
    assert.equal(calls[0]!.headers['authorization'], undefined);
    const real = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
    assert.doesNotThrow(() => sendCrashReport({ source: 'mobile', message: 'x' }));
    await new Promise((r) => setTimeout(r, 5));
    globalThis.fetch = real;
  });

  it('encodes ids in the URL', async () => {
    await setToken('tok-1');
    await removeFavorite('a/b c');
    assert.equal(calls[0]!.url.endsWith('/v1/favorites/a%2Fb%20c'), true);
    assert.equal(calls[0]!.method, 'DELETE');
  });
});

describe('priceLabel', () => {
  it('shows the amount when there is one', async () => {
    const { priceLabel, formatMZN } = await import('./api.ts');
    assert.equal(priceLabel(850_000, { Preço: 'A combinar' }), formatMZN(850_000));
  });
  it('shows "A combinar" or "Grátis" instead of zero', async () => {
    const { priceLabel, formatMZN } = await import('./api.ts');
    assert.equal(priceLabel(0, { Preço: 'A combinar' }), 'A combinar');
    assert.equal(priceLabel(0, { Preço: 'Grátis' }), 'Grátis');
    assert.equal(priceLabel(0, { Preço: 'outra coisa' }), formatMZN(0));
    assert.equal(priceLabel(0, null), formatMZN(0));
  });
});

describe('changing a listing', () => {
  it('tells the seller why the server refused (AUD-44)', async () => {
    const { removeListing, setListingStatus } = await import('./api.ts');
    await setToken('tok-1');
    respond = () => ({ status: 200, json: { ok: true, status: 'sold' } });
    assert.equal(await setListingStatus('p1', 'sold'), null);
    respond = () => ({
      status: 403,
      json: { code: 'suspended', detail: 'Este anúncio foi retirado.' },
    });
    assert.equal(await setListingStatus('p1', 'active'), 'Este anúncio foi retirado.');
    assert.equal(await removeListing('p1'), 'Este anúncio foi retirado.');
  });
});

describe('createListing', () => {
  const listing = {
    title: 'Mesa',
    category: 'casa',
    description: '',
    priceCents: 250_000,
    stock: 1,
    photos: ['data:image/jpeg;base64,AAAA'],
    districtId: '3f0c9a54-6d1e-4f2b-9a77-0f6f3a1c2b11',
    attributes: { Estado: 'Usado' },
  };

  it('says when the listing is held for review (AI-09)', async () => {
    const { createListing } = await import('./api.ts');
    await setToken('tok-1');
    respond = () => ({ status: 201, json: { id: 'p2', slug: 'mesa-2', status: 'pending_review' } });
    assert.deepEqual(await createListing(listing), {
      ok: true,
      id: 'p2',
      slug: 'mesa-2',
      review: true,
    });
  });

  it('sends the listing with the session and returns the id and slug', async () => {
    const { createListing } = await import('./api.ts');
    await setToken('tok-1');
    respond = () => ({ status: 201, json: { id: 'p1', slug: 'mesa-1' } });
    const r = await createListing(listing);
    assert.deepEqual(r, { ok: true, id: 'p1', slug: 'mesa-1', review: false });
    assert.equal(calls[0]!.url.endsWith('/v1/catalog/products'), true);
    assert.equal(calls[0]!.method, 'POST');
    assert.equal(calls[0]!.headers['authorization'], 'Bearer tok-1');
    assert.deepEqual(calls[0]!.body, listing);
  });

  it('does not call the server without a session', async () => {
    const { createListing } = await import('./api.ts');
    const r = await createListing(listing);
    assert.deepEqual(r, { ok: false, status: 401 });
    assert.equal(calls.length, 0);
  });

  it('returns the status, the code and the sentence when the server refuses', async () => {
    const { createListing } = await import('./api.ts');
    await setToken('tok-1');
    respond = () => ({
      status: 429,
      json: {
        status: 429,
        code: 'daily_limit',
        detail: 'Chegou ao limite de 10 anúncios por dia.',
      },
    });
    assert.deepEqual(await createListing(listing), {
      ok: false,
      status: 429,
      code: 'daily_limit',
      message: 'Chegou ao limite de 10 anúncios por dia.',
    });
  });

  it('reports no connection as status 0 instead of throwing', async () => {
    const { createListing } = await import('./api.ts');
    await setToken('tok-1');
    const real = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
    try {
      assert.deepEqual(await createListing(listing), { ok: false, status: 0 });
    } finally {
      globalThis.fetch = real;
    }
  });

  it('treats a success without an id as a failure', async () => {
    const { createListing } = await import('./api.ts');
    await setToken('tok-1');
    respond = () => ({ status: 201, json: {} });
    assert.deepEqual(await createListing(listing), { ok: false, status: 500 });
  });
});

describe('listing form lookups', () => {
  it("asks for the districts, a category's fields and the seller's shop", async () => {
    const { categoryFields, listDistricts, myShop } = await import('./api.ts');
    await setToken('tok-1');
    await listDistricts();
    await categoryFields('casa e cozinha');
    await myShop();
    assert.equal(calls[0]!.url.endsWith('/v1/catalog/districts'), true);
    assert.equal(calls[0]!.headers['authorization'], undefined);
    assert.equal(
      calls[1]!.url.endsWith('/v1/catalog/categories/casa%20e%20cozinha/attributes?form=1'),
      true,
    );
    assert.equal(calls[2]!.url.endsWith('/v1/catalog/mine/shop'), true);
    assert.equal(calls[2]!.headers['authorization'], 'Bearer tok-1');
  });
});

describe('imageUri', () => {
  it("turns the website's media paths into the API's, and keeps full addresses", () => {
    assert.match(imageUri('/api/media/abc') ?? '', /\/v1\/media\/abc$/);
    assert.match(imageUri('/api/banners/x.svg') ?? '', /\/v1\/banners\/x\.svg$/);
    assert.equal(imageUri('https://cdn.example/p.jpg'), 'https://cdn.example/p.jpg');
    assert.equal(imageUri('file:///tmp/p.jpg'), 'file:///tmp/p.jpg');
    assert.equal(imageUri('/ph?c=viaturas'), null);
    assert.equal(imageUri(null), null);
    assert.equal(imageUri(''), null);
  });
});
