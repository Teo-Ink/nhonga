import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SecureStore from 'expo-secure-store';
import { getLang } from './i18n.ts';

// The store reads the phone once, when it is first loaded. Each case loads its
// own copy, as a fresh start of the app would.
const store = SecureStore as unknown as typeof SecureStore & {
  state: { failing: boolean };
  reset(): void;
};
type Store = typeof import('./i18n-store.ts');
let n = 0;
async function start(): Promise<Store> {
  const mod = (await import(
    new URL(`./i18n-store.ts?start=${++n}`, import.meta.url).href
  )) as Store;
  await new Promise((r) => setImmediate(r));
  return mod;
}

test('first opening: nothing saved, so the app has to ask', async () => {
  store.reset();
  const app = await start();
  assert.equal(app.langChoice(), 'needed');
});

test('choosing a language answers the question and is kept for the next start', async () => {
  store.reset();
  const app = await start();
  app.setLang('en');
  assert.equal(app.langChoice(), 'done');
  assert.equal(getLang(), 'en');
  await new Promise((r) => setImmediate(r));
  assert.equal(await SecureStore.getItemAsync('nhonga.lang'), 'en');

  const next = await start();
  assert.equal(next.langChoice(), 'done');
  assert.equal(getLang(), 'en');
  next.setLang('pt');
});

test('a saved value that is not a language is asked again', async () => {
  store.reset();
  await SecureStore.setItemAsync('nhonga.lang', 'fr');
  const app = await start();
  assert.equal(app.langChoice(), 'needed');
});

test('a phone that cannot be read does not block the app', async () => {
  store.reset();
  store.state.failing = true;
  const app = await start();
  assert.equal(app.langChoice(), 'done');
  app.setLang('pt');
  assert.equal(app.langChoice(), 'done');
  store.reset();
});
