// "Poupar dados" for photos (GROW-04).
//
// With the switch on (a cookie set by the footer switch) or the browser's own
// Data Saver (the Save-Data request header), every photo the image optimiser
// serves is made smaller and lighter: at most 384 px wide and quality 45. A
// listing card photo drops from roughly 60-120 KB to 10-20 KB. Nothing in the
// pages changes: the middleware rewrites the optimiser's address.

export const SAVER_COOKIE = 'nhonga_sd';
const MAX_WIDTH = 384;
const MAX_QUALITY = 45;
// next/image only accepts widths it offers (imageSizes + deviceSizes).
const ALLOWED = [16, 32, 48, 64, 96, 128, 256, 384];

export function saverWanted(cookie: string | undefined, saveDataHeader: string | null): boolean {
  return cookie === '1' || (saveDataHeader ?? '').trim().toLowerCase() === 'on';
}

/**
 * The lighter query for an /_next/image request, or null when it is already
 * light enough (or not a request this can change).
 */
export function lighterImageQuery(search: URLSearchParams): URLSearchParams | null {
  const url = search.get('url');
  const w = Number(search.get('w'));
  const q = Number(search.get('q') || 75);
  if (!url || !Number.isFinite(w) || w <= 0) return null;
  const width = w > MAX_WIDTH ? MAX_WIDTH : (ALLOWED.find((a) => a >= w) ?? MAX_WIDTH);
  const quality = Math.min(Number.isFinite(q) ? q : 75, MAX_QUALITY);
  if (width === w && quality === q) return null;
  const out = new URLSearchParams(search);
  out.set('w', String(width));
  out.set('q', String(quality));
  return out;
}
