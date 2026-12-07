import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EMPTY_DRAFT,
  MAX_PHOTOS,
  MAX_UPLOAD_CHARS,
  buildListing,
  firstInvalidStep,
  groupThousands,
  hasCondition,
  isEmptyDraft,
  keepPlace,
  needsPhotos,
  parseDraft,
  parseDraftStep,
  parsePhotos,
  parsePrice,
  photosFit,
  publishProblem,
  shrinkTo,
  stepProblem,
  stepValid,
  withAttr,
  type ListingDraft,
} from './listing-form';

const DISTRICT = '3f0c9a54-6d1e-4f2b-9a77-0f6f3a1c2b11';
const filled: ListingDraft = {
  ...EMPTY_DRAFT,
  title: 'Mesa de escritório',
  category: 'casa',
  description: '  Madeira maciça.  ',
  price: '2.500',
  province: 'MPM',
  districtId: DISTRICT,
};

test('prices are grouped as they are written here and read back as meticais', () => {
  assert.equal(groupThousands('8500'), '8.500');
  assert.equal(groupThousands('1250000'), '1.250.000');
  assert.equal(groupThousands('12a3'), '123');
  assert.equal(groupThousands(''), '');
  assert.equal(parsePrice('8.500'), 8500);
  assert.equal(parsePrice('1 250 000'), 1250000);
  assert.equal(parsePrice('99,5'), 99.5);
  assert.ok(Number.isNaN(parsePrice('')));
});

test('each step says what it needs', () => {
  assert.equal(stepValid(1, EMPTY_DRAFT, false), true);
  assert.equal(stepValid(2, EMPTY_DRAFT, false), false);
  assert.equal(stepValid(2, { ...EMPTY_DRAFT, title: 'ab', category: 'casa' }, false), false);
  assert.equal(stepValid(2, filled, false), true);
  assert.equal(stepValid(3, { ...filled, price: '' }, false), false);
  assert.equal(stepValid(3, { ...filled, price: '0' }, false), false);
  assert.equal(stepValid(3, { ...filled, districtId: '' }, false), false);
  assert.equal(stepValid(3, { ...filled, price: '', priceMode: 'free' }, false), true);
  assert.equal(stepValid(3, { ...filled, price: '', priceMode: 'agree' }, false), true);
  assert.equal(stepValid(4, filled, false), true);
  assert.equal(stepValid(4, filled, true), false);
  assert.equal(stepValid(4, { ...filled, shopName: 'Lo' }, true), true);
});

test('the first step with something missing is found, and named in words', () => {
  assert.equal(firstInvalidStep(EMPTY_DRAFT, false), 2);
  assert.equal(firstInvalidStep({ ...filled, districtId: '' }, false), 3);
  assert.equal(firstInvalidStep(filled, true), 4);
  assert.equal(firstInvalidStep(filled, false), null);
  assert.equal(stepProblem(2, filled, false), '');
  assert.match(stepProblem(2, EMPTY_DRAFT, false), /título/);
  assert.match(stepProblem(3, EMPTY_DRAFT, false), /distrito/);
  assert.match(stepProblem(4, filled, true), /loja/);
});

test('jobs and services need no photo; only goods have a condition', () => {
  assert.equal(needsPhotos('empregos'), false);
  assert.equal(needsPhotos('servicos'), false);
  assert.equal(needsPhotos('viaturas'), true);
  assert.equal(hasCondition('viaturas'), true);
  assert.equal(hasCondition('imoveis'), false);
  assert.equal(hasCondition('empregos'), false);
  assert.equal(hasCondition(''), false);
});

test('the listing sent is the shape the website sends', () => {
  const out = buildListing(
    { ...filled, negotiable: true, condition: 'Usado', attrs: { Marca: ' Ikea ', Cor: '  ' } },
    ['data:image/jpeg;base64,AAAA'],
    false,
  );
  assert.deepEqual(out, {
    title: 'Mesa de escritório',
    category: 'casa',
    description: 'Madeira maciça.',
    priceCents: 250000,
    stock: 1,
    photos: ['data:image/jpeg;base64,AAAA'],
    districtId: DISTRICT,
    attributes: { Marca: 'Ikea', Estado: 'Usado', Negociável: 'Sim' },
  });
});

test('a price to agree or a free item is sent as zero with the reason', () => {
  const agree = buildListing({ ...filled, priceMode: 'agree', negotiable: true }, [], false);
  assert.equal(agree.priceCents, 0);
  assert.deepEqual(agree.attributes, { Preço: 'A combinar' });
  const free = buildListing({ ...filled, priceMode: 'free', price: '900' }, [], false);
  assert.equal(free.priceCents, 0);
  assert.deepEqual(free.attributes, { Preço: 'Grátis' });
});

test('the shop name goes only on a first listing; a condition only where it applies', () => {
  const first = buildListing({ ...filled, shopName: '  Loja da Ana ' }, [], true);
  assert.equal(first.shopName, 'Loja da Ana');
  const later = buildListing({ ...filled, shopName: 'Loja da Ana' }, [], false);
  assert.equal('shopName' in later, false);
  const job = buildListing({ ...filled, category: 'empregos', condition: 'Novo' }, [], false);
  assert.equal('Estado' in job.attributes, false);
});

test('cents are whole numbers', () => {
  assert.equal(buildListing({ ...filled, price: '19,99' }, [], false).priceCents, 1999);
  assert.equal(buildListing({ ...filled, price: '0,07' }, [], false).priceCents, 7);
});

test('photos must fit in one request together', () => {
  assert.equal(photosFit([]), true);
  assert.equal(photosFit(['x'.repeat(MAX_UPLOAD_CHARS)]), true);
  assert.equal(photosFit(['x'.repeat(MAX_UPLOAD_CHARS), 'y']), false);
});

test('a large photo is shrunk along its longest side only', () => {
  assert.deepEqual(shrinkTo(4000, 3000), { width: 1600 });
  assert.deepEqual(shrinkTo(3000, 4000), { height: 1600 });
  assert.equal(shrinkTo(1600, 1200), null);
  assert.equal(shrinkTo(800, 600), null);
  assert.equal(shrinkTo(0, 0), null);
});

test('category fields are set and cleared without touching the others', () => {
  const a = withAttr({}, 'Marca', 'Toyota');
  assert.deepEqual(a, { Marca: 'Toyota' });
  assert.deepEqual(withAttr(a, 'Ano', '2016'), { Marca: 'Toyota', Ano: '2016' });
  assert.deepEqual(withAttr(a, 'Marca', '  '), {});
  assert.deepEqual(a, { Marca: 'Toyota' });
});

test('a draft comes back as it was saved', () => {
  const d: ListingDraft = { ...filled, negotiable: true, condition: 'Novo', attrs: { Marca: 'X' } };
  assert.deepEqual(parseDraft(JSON.stringify(d)), d);
  assert.equal(isEmptyDraft(EMPTY_DRAFT), true);
  assert.equal(isEmptyDraft(d), false);
});

test('a damaged or foreign draft cannot break the form', () => {
  assert.equal(parseDraft(null), null);
  assert.equal(parseDraft('{'), null);
  assert.equal(parseDraft('[]'), null);
  assert.equal(parseDraft('null'), null);
  const odd = parseDraft(
    JSON.stringify({
      title: 'x'.repeat(500),
      category: 'armas',
      price: '12abc345',
      priceMode: 'auction',
      negotiable: 'yes',
      condition: 'Partido',
      attrs: { ok: 'v', n: 3, ['k'.repeat(41)]: 'v' },
      photos: ['data:image/jpeg;base64,AAAA'],
    }),
  );
  assert.ok(odd);
  assert.equal(odd.title.length, 140);
  assert.equal(odd.category, '');
  assert.equal(odd.price, '12.345');
  assert.equal(odd.priceMode, 'price');
  assert.equal(odd.negotiable, false);
  assert.equal(odd.condition, '');
  assert.deepEqual(odd.attrs, { ok: 'v' });
  assert.equal('photos' in odd, false);
});

test('each way publishing can fail has its own sentence', () => {
  assert.equal(publishProblem(0, undefined, undefined).kind, 'offline');
  assert.equal(publishProblem(401, undefined, 'x').kind, 'signin');
  assert.equal(publishProblem(413, undefined, undefined).kind, 'photos');
  const daily = publishProblem(429, 'daily_limit', 'Chegou ao limite de 10 anúncios por dia.');
  assert.equal(daily.kind, 'daily');
  assert.match(daily.text, /10 anúncios/);
  assert.equal(publishProblem(403, 'phone_required', undefined).kind, 'phone');
  const plan = publishProblem(403, 'listing_limit', 'Tem 5 anúncios activos, o limite.');
  assert.equal(plan.kind, 'plan');
  assert.match(plan.text, /5 anúncios/);
  assert.equal(publishProblem(400, undefined, 'Escolha um distrito da lista.').kind, 'invalid');
  assert.equal(publishProblem(500, undefined, undefined).kind, 'offline');
  // A long or missing server sentence falls back to ours.
  assert.match(publishProblem(403, 'x', 'y'.repeat(400)).text, /plano/);
});

test('the saved step is read back, and anything odd starts at the first', () => {
  assert.equal(parseDraftStep(JSON.stringify({ ...filled, step: 3 })), 3);
  assert.equal(parseDraftStep(JSON.stringify(filled)), 1);
  assert.equal(parseDraftStep(JSON.stringify({ step: 9 })), 1);
  assert.equal(parseDraftStep(JSON.stringify({ step: '2' })), 1);
  assert.equal(parseDraftStep('{'), 1);
  assert.equal(parseDraftStep(null), 1);
});

test('saved photos are only kept when they are what this form wrote', () => {
  const a = 'data:image/jpeg;base64,AAAA';
  const b = 'data:image/jpeg;base64,BBBB';
  assert.deepEqual(parsePhotos(JSON.stringify([a, b])), [a, b]);
  assert.deepEqual(parsePhotos(JSON.stringify([a, 'https://example.com/x.jpg', 7, b])), [a, b]);
  assert.deepEqual(parsePhotos(JSON.stringify({ 0: a })), []);
  assert.deepEqual(parsePhotos('['), []);
  assert.deepEqual(parsePhotos(null), []);
  assert.equal(parsePhotos(JSON.stringify(Array(MAX_PHOTOS + 3).fill(a))).length, MAX_PHOTOS);
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(MAX_UPLOAD_CHARS - 100);
  assert.deepEqual(parsePhotos(JSON.stringify([big, big])), [big]);
});

test('changing the category keeps the neighbourhood and drops the rest', () => {
  assert.deepEqual(keepPlace({ Marca: 'Toyota', Bairro: 'Polana' }), { Bairro: 'Polana' });
  assert.deepEqual(keepPlace({ Marca: 'Toyota' }), {});
  const out = buildListing({ ...filled, attrs: { Bairro: ' Polana ' } }, [], false);
  assert.deepEqual(out.attributes, { Bairro: 'Polana' });
});
