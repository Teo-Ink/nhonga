import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { applyLang, getLang, t } from './i18n.ts';
import { EN } from './i18n-en.ts';
import { CONDITIONS, SELL_CATEGORIES, STEP_NAMES } from './listing-form.ts';
import { MESSAGE_RISK_TEXT } from './message-risk.ts';
import { SLIDES } from './banner.ts';

const SRC = new URL('..', import.meta.url).pathname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) && n !== 'i18n.ts' ? [p] : [];
  });
}

/** Every text the screens pass to t() as a literal. */
function literalKeys(): string[] {
  const keys = new Set<string>();
  const re = /\bt\(\s*'((?:\\.|[^'\\])*)'/g;
  for (const f of files(SRC)) {
    for (const m of readFileSync(f, 'utf8').matchAll(re)) keys.add(m[1]!.replace(/\\'/g, "'"));
  }
  return [...keys];
}

test('every text on screen has its English', () => {
  const dynamic = [
    ...SELL_CATEGORIES.map((c) => c.label),
    ...CONDITIONS,
    ...STEP_NAMES,
    ...Object.values(MESSAGE_RISK_TEXT),
    ...SLIDES.flatMap((s) => [s.title, s.text, s.cta]),
    'Grátis',
    'A combinar',
  ];
  const keys = [...literalKeys(), ...dynamic];
  assert.ok(keys.length > 300, 'the scan finds the texts');
  const missing = keys.filter((k) => !(k in EN));
  assert.deepEqual(missing, []);
});

test('English keeps the {words} of the Portuguese', () => {
  const words = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [pt, en] of Object.entries(EN)) assert.deepEqual(words(en), words(pt), pt);
});

test('t() answers in the chosen language and fills in the words', () => {
  assert.equal(getLang(), 'pt');
  assert.equal(t('Passo {step} de {total}', { step: 2, total: 4 }), 'Passo 2 de 4');
  applyLang('en');
  assert.equal(t('Passo {step} de {total}', { step: 2, total: 4 }), 'Step 2 of 4');
  assert.equal(t('Texto sem tradução'), 'Texto sem tradução');
  applyLang('pt');
});
