// Builds public/icons.svg: one <symbol> per UI icon, taken from Lucide.
//
// Why a sprite (PERF-01): every icon used to be written out in full wherever
// it appeared, once in the HTML and again in the hydration data. The home page
// carried 139 of them, 52 KB of its markup. An icon is now a short reference
// (<use href="/icons.svg#heart">) to a file the browser fetches once and keeps.
//
//   node scripts/icon-sprite.mjs          writes the sprite and its version
//   node scripts/icon-sprite.mjs --check  exits 1 if the files are out of date
//
// Add an icon: add its Lucide file name here and export it in
// components/icons.tsx, then run this script. lib/icon-sprite.test.ts fails
// when the committed sprite and this list disagree.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ICON_NAMES = [
  'bell',
  'briefcase',
  'camera',
  'car',
  'check',
  'chevron-down',
  'chevron-left',
  'coffee',
  'eye',
  'gift',
  'globe',
  'heart',
  'house',
  'key-round',
  'layout-grid',
  'leaf',
  'map-pin',
  'menu',
  'message-circle',
  'mic',
  'monitor',
  'package',
  'plus',
  'search',
  'share-2',
  'shield-check',
  'shirt',
  'shopping-bag',
  'shopping-cart',
  'smartphone',
  'sparkles',
  'star',
  'sun',
  'ticket',
  'truck',
  'undo-2',
  'user',
  'wallet',
  'wrench',
];

const here = dirname(fileURLToPath(import.meta.url));
const SPRITE_FILE = join(here, '../public/icons.svg');
const VERSION_FILE = join(here, '../components/icon-sprite.ts');

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export async function buildSprite() {
  const require = createRequire(import.meta.url);
  // .../lucide-react/dist/cjs/lucide-react.js -> .../lucide-react/dist/esm/icons
  const icons = join(dirname(require.resolve('lucide-react')), '../esm/icons');
  const symbols = [];
  for (const name of ICON_NAMES) {
    const mod = await import(pathToFileURL(join(icons, `${name}.mjs`)).href);
    const shapes = mod.__iconData.node
      .map(([tag, attrs]) => {
        const a = Object.entries(attrs)
          .filter(([k]) => k !== 'key')
          .map(([k, v]) => ` ${k}="${esc(v)}"`)
          .join('');
        return `<${tag}${a}/>`;
      })
      .join('');
    symbols.push(`<symbol id="${name}" viewBox="0 0 24 24">${shapes}</symbol>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">${symbols.join('')}</svg>\n`;
  const version = createHash('sha256').update(svg).digest('hex').slice(0, 8);
  const module = [
    '// Written by scripts/icon-sprite.mjs. Do not edit by hand.',
    '// The version changes with the sprite, so a cached copy is never stale.',
    `export const ICON_SPRITE = '/icons.svg?v=${version}';`,
    '',
  ].join('\n');
  return { svg, module };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { svg, module } = await buildSprite();
  if (process.argv.includes('--check')) {
    const ok =
      readFileSync(SPRITE_FILE, 'utf8') === svg && readFileSync(VERSION_FILE, 'utf8') === module;
    if (!ok) {
      console.error('icons.svg is out of date: run node scripts/icon-sprite.mjs');
      process.exit(1);
    }
  } else {
    writeFileSync(SPRITE_FILE, svg);
    writeFileSync(VERSION_FILE, module);
    console.log(`icons.svg: ${ICON_NAMES.length} icons, ${svg.length} bytes`);
  }
}
