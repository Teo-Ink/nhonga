import { wrapLines } from './banner-render.js';

// The picture a listing shows when it is shared on WhatsApp or Facebook
// (GROW-01): the photo on the left, the price large on the right, the title,
// the place and the Nhonga mark, so the preview sells the listing on its own.
// 1200 × 630 is the size WhatsApp, Facebook and X all draw as a large card.

export const SHARE_W = 1200;
export const SHARE_H = 630;

export interface ShareCardInput {
  title: string;
  /** Already formatted, e.g. "1.450.000,00 MT". */
  price: string;
  location: string | null;
  verified: boolean;
  /** data: URI of the first photo, or null for a listing without one. */
  photoDataUri: string | null;
}

const INK = '#002816';
const GREEN = '#0dcc6c';
const DEEP = '#065c33';
const MINT = '#eafff3';

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Price text sized so long prices still fit the panel. */
export function priceSize(price: string): number {
  if (price.length <= 12) return 64;
  if (price.length <= 16) return 54;
  return 44;
}

export function renderShareCard(input: ShareCardInput): string {
  const photoW = 630;
  const x = photoW + 56;
  const panelW = SHARE_W - photoW;
  const lines = wrapLines(input.title, 24, 3);
  const pSize = priceSize(input.price);

  const photo = input.photoDataUri
    ? `<image href="${input.photoDataUri}" x="0" y="0" width="${photoW}" height="${SHARE_H}" preserveAspectRatio="xMidYMid slice"/>`
    : `<rect width="${photoW}" height="${SHARE_H}" fill="${MINT}"/>` +
      `<text x="${photoW / 2}" y="${SHARE_H / 2 + 20}" text-anchor="middle" font-family="Liberation Sans" font-weight="700" font-size="56" fill="${DEEP}">Nhonga</text>`;

  const titleSvg = lines
    .map(
      (l, i) =>
        `<text x="${x}" y="${206 + i * 50}" font-family="Liberation Sans" font-weight="700" font-size="40" fill="${INK}">${esc(l)}</text>`,
    )
    .join('');
  const afterTitle = 206 + (lines.length - 1) * 50;
  const priceY = afterTitle + 34 + pSize;

  const place = input.location
    ? `<g transform="translate(${x} ${priceY + 30})">` +
      `<path d="M12 2a8 8 0 0 0-8 8c0 6 8 14 8 14s8-8 8-14a8 8 0 0 0-8-8zm0 11a3 3 0 1 1 0-6 3 3 0 0 1 0 6z" fill="${DEEP}"/>` +
      `<text x="32" y="20" font-family="Liberation Sans" font-size="30" fill="#3f5a4c">${esc(input.location.slice(0, 32))}</text></g>`
    : '';

  const verified = input.verified
    ? `<g transform="translate(${x} 470)"><rect width="268" height="46" rx="23" fill="${MINT}"/>` +
      `<circle cx="24" cy="23" r="13" fill="${GREEN}"/><path d="M18 23l4 4 8-8" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<text x="46" y="31" font-family="Liberation Sans" font-weight="700" font-size="22" fill="${DEEP}">Vendedor verificado</text></g>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SHARE_W}" height="${SHARE_H}" viewBox="0 0 ${SHARE_W} ${SHARE_H}">
<rect width="${SHARE_W}" height="${SHARE_H}" fill="#ffffff"/>
${photo}
<rect x="${photoW}" y="0" width="${panelW}" height="12" fill="${GREEN}"/>
<g transform="translate(${x} 74)">
<text x="0" y="40" font-family="Liberation Sans" font-weight="700" font-size="44" fill="${INK}">Nh<tspan fill="${INK}" opacity="0">o</tspan>nga</text>
<circle cx="73" cy="26" r="11" fill="${DEEP}"/>
</g>
${titleSvg}
<text x="${x}" y="${priceY}" font-family="Liberation Sans" font-weight="700" font-size="${pSize}" fill="${INK}">${esc(input.price)}</text>
${place}
${verified}
<rect x="${photoW}" y="${SHARE_H - 76}" width="${panelW}" height="76" fill="${INK}"/>
<text x="${x}" y="${SHARE_H - 28}" font-family="Liberation Sans" font-weight="700" font-size="28" fill="${GREEN}">Veja em nhonga.co.mz</text>
</svg>`;
}

/** "1.450.000,00 MT" → "1.450.000 MT": cents are noise on a classifieds price. */
export function shortPrice(formatted: string): string {
  return formatted.replace(/,00(?=\s*MT$)/, '');
}
