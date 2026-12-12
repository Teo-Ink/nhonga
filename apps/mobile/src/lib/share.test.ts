import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listingUrl, shareCardUrl, shareMessage, whatsappShareUrl } from './share.ts';

test('links point at the website, not at the app', () => {
  assert.equal(
    listingUrl('https://nhonga.co.mz/', 'hilux-2018'),
    'https://nhonga.co.mz/produto/hilux-2018',
  );
  assert.equal(
    shareCardUrl('https://nhonga.co.mz', 'hilux-2018'),
    'https://nhonga.co.mz/api/share/hilux-2018.png',
  );
});

test('the WhatsApp text carries the title, the price and the link', () => {
  const text = shareMessage('Casa T3', '6.500.000 MT', 'https://nhonga.co.mz/produto/casa');
  assert.match(text, /Casa T3/);
  assert.match(text, /6\.500\.000 MT/);
  assert.ok(whatsappShareUrl(text).startsWith('https://wa.me/?text=Veja%20este'));
});
