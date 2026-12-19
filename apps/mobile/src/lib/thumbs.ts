// Which address a listing photo is loaded from (GROW-04).
//
// Seller photos (/api/media/<id>) are stored up to 1600 px. A grid card shows
// them at about 180 px, so cards always ask the website's image optimiser for
// a 640 px copy; with "Poupar dados" on, cards get 256 px and the full view
// 828 px, both at quality 40. A card that takes the whole width of a phone
// (one listing per row) asks for 828 px, or 640 px at quality 40 with "Poupar
// dados" on. Other photos are loaded as they are.

export type PhotoUse = 'card' | 'wide' | 'full';

const SIZES = {
  card: { normal: { w: 640, q: 75 }, saver: { w: 256, q: 40 } },
  wide: { normal: { w: 828, q: 75 }, saver: { w: 640, q: 40 } },
  full: { normal: null, saver: { w: 828, q: 40 } },
} as const;

export function thumbPath(
  webBase: string,
  url: string | null | undefined,
  use: PhotoUse,
  saver: boolean,
): string | null {
  if (!url || !/^\/api\/media\/[0-9a-f-]{36}$/i.test(url)) return null;
  const size = SIZES[use][saver ? 'saver' : 'normal'];
  if (!size) return null;
  return `${webBase.replace(/\/+$/, '')}/_next/image?url=${encodeURIComponent(url)}&w=${size.w}&q=${size.q}`;
}
