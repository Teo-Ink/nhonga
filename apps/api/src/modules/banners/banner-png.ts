import { fileURLToPath } from 'node:url';

// Rasterises a banner SVG to PNG with resvg (BAN-01).
//
// The API image (node:*-slim) has no system fonts, so resvg drew every shape
// but no text: banners came out as photos with empty yellow pills. The fonts
// now travel with the app (assets/fonts, Liberation Sans, SIL OFL 1.1) and
// system fonts are not loaded, so the PNG is the same on every machine.
// "Arial, Helvetica, sans-serif" in the SVG resolves to Liberation Sans,
// which has Arial's metrics, so the layout computed for Arial still fits.

// src/modules/banners → apps/api/assets; dist/modules/banners → /app/assets.
const FONT_DIR = fileURLToPath(new URL('../../../assets/fonts/', import.meta.url));

export const BANNER_FONT_FILES = [
  `${FONT_DIR}LiberationSans-Regular.ttf`,
  `${FONT_DIR}LiberationSans-Bold.ttf`,
];

const WEBP_URI = /data:image\/webp;base64,([A-Za-z0-9+/=]+)/g;

/**
 * resvg does not draw WebP: an embedded WebP photo is skipped without an error,
 * and the banner came out as a grey gradient with the text on it (BAN-02).
 * Every photo a seller uploads is stored as WebP, so each one is turned into
 * JPEG here, just for the PNG. The SVG itself keeps the WebP (browsers draw it).
 */
export async function webpToJpegInSvg(svg: string): Promise<string> {
  const found = [...svg.matchAll(WEBP_URI)];
  if (found.length === 0) return svg;
  const { default: sharp } = await import('sharp');
  let out = svg;
  for (const m of found) {
    try {
      const jpeg = await sharp(Buffer.from(m[1]!, 'base64')).jpeg({ quality: 86 }).toBuffer();
      out = out.replace(m[0], `data:image/jpeg;base64,${jpeg.toString('base64')}`);
    } catch {
      // An unreadable photo stays as it was; the banner still renders its text.
    }
  }
  return out;
}

export async function rasterizeBanner(svgIn: string, width = 1200): Promise<Buffer> {
  const { Resvg } = await import('@resvg/resvg-js');
  const svg = await webpToJpegInSvg(svgIn);
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: {
      loadSystemFonts: false,
      fontFiles: BANNER_FONT_FILES,
      defaultFontFamily: 'Liberation Sans',
      sansSerifFamily: 'Liberation Sans',
    },
  })
    .render()
    .asPng();
  return Buffer.from(png);
}
