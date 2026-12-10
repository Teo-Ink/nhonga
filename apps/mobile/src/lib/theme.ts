// Nhonga brand palette (matches the web design tokens).
// Colours (BRAND-03, after accio.com; same roles as the website's tokens).
// `primary` gives 5:1 with white, so it serves both as a fill behind white
// text and as green text on white. `primaryBright` (#0DCC6C) is the bright
// brand green: for marks and large shapes, never behind small white text.
export const brand = {
  primary: '#087A43',
  primaryDark: '#065C33',
  primaryDeep: '#043D22',
  primaryBright: '#0DCC6C',
  primaryTint: '#EAFFF3',
  primaryTintStrong: '#C8F7DC',
  accent: '#1BE9B6',
  ink: '#1F1F1F',
  white: '#ffffff',
  bg: '#f4f4f4',
  page: '#f4f4f4',
  soft: '#eafff3',
  surface: '#ffffff',
  surfaceSunken: '#eeeeee',
  border: '#dddddd',
  text: '#1f1f1f',
  muted: '#666666',
  danger: '#c0362c',
} as const;

// Corners (UX-12): one small radius for buttons, fields, cards and tags, like
// the classifieds sites people already know. `pill` is only for things that
// are meant to be round: avatars and dots.
// DESIGN-03: rounder corners everywhere.
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };

// Soft, layered elevation that reads as real depth. Uses the modern cross-platform
// `boxShadow` style (RN 0.76+ New Architecture) — the legacy shadow*/elevation
// props are deprecated. Mirrors the web's warm-tinted shadow tokens.
export const shadow = {
  sm: { boxShadow: '0px 1px 3px rgba(17, 17, 17, 0.08)' },
  md: { boxShadow: '0px 2px 4px rgba(17, 17, 17, 0.06), 0px 10px 20px rgba(17, 17, 17, 0.12)' },
} as const;

// Shared type ramp so screens stay consistent.
export const font = {
  title: { fontSize: 20, fontWeight: '700' as const, letterSpacing: -0.2 },
  price: { fontSize: 15, fontWeight: '800' as const, letterSpacing: -0.2 },
  body: { fontSize: 15, fontWeight: '400' as const },
  label: { fontSize: 13, fontWeight: '600' as const },
  caption: { fontSize: 11, fontWeight: '500' as const },
};
