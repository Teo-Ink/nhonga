import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ICON_SPRITE } from '../components/icon-sprite';
// @ts-expect-error a plain .mjs build script, no types
import { buildSprite, ICON_NAMES } from '../scripts/icon-sprite.mjs';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

// PERF-01: icons are references into public/icons.svg. These keep the three
// pieces in step: the list in the build script, the committed sprite, and the
// names components/icons.tsx asks for.
describe('icon sprite', () => {
  it('the committed sprite is what the script builds today', async () => {
    const { svg, module } = (await buildSprite()) as { svg: string; module: string };
    expect(read('../public/icons.svg')).toBe(svg);
    expect(read('../components/icon-sprite.ts')).toBe(module);
  });

  it('every icon the components ask for is in the sprite', () => {
    const sprite = read('../public/icons.svg');
    const asked = [...read('../components/icons.tsx').matchAll(/= icon\('([a-z0-9-]+)'/g)].map(
      (m) => m[1],
    );
    expect(asked.length).toBeGreaterThan(30);
    for (const name of asked) expect(sprite).toContain(`<symbol id="${name}" `);
    expect(new Set(asked)).toEqual(new Set(ICON_NAMES as string[]));
  });

  it('the address carries a version, so a cached sprite is never stale', () => {
    expect(ICON_SPRITE).toMatch(/^\/icons\.svg\?v=[0-9a-f]{8}$/);
  });
});
