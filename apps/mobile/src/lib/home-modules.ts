import type { ProductListItem } from './api';

/**
 * For each category, the photo of the first listing in `items` that is in it
 * and has one. `items` is the feed already loaded, newest first, so this is
 * the newest photo per category, at no extra request.
 */
export function pickCovers(
  items: ProductListItem[],
  slugs: string[],
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const s of slugs) out[s] = null;
  for (const it of items) {
    const slug = it.category?.slug;
    if (!slug || !(slug in out) || out[slug] || !it.image?.url) continue;
    out[slug] = it.image.url;
  }
  return out;
}
