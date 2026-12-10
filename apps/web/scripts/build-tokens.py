#!/usr/bin/env python3
"""Generates app/tokens.css. Edit the palette HERE, then run:
    python3 scripts/build-tokens.py && node scripts/check-contrast.mjs
The dark set is emitted twice (explicit [data-theme] + prefers-color-scheme)
from one dict, so the two can never drift apart."""
import re, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'app' / 'tokens.css'

# Ramps. The brand is orange (BRAND-02, Dec 2026): primary-500 = #FF4200 is the pure
# brand colour, for marks, borders and large shapes. White text needs 4.5:1, which the pure
# colour does not give (3.5:1), so fills behind text use primary-600 and text uses primary-700.
# BRAND-03 (Dec 2026): the green of accio.com replaces the orange. The bright
# green (#0DCC6C) is too light for white text, so, as on accio.com, fills carry
# dark ink (#002816) and green text uses primary-700.
PRIMARY = {50:'#eafff3',100:'#c8f7dc',200:'#8eedb9',300:'#4de094',400:'#1fd97f',500:'#0dcc6c',600:'#0aa557',700:'#087a43',800:'#065c33',900:'#043d22',950:'#002816'}
ACCENT = {50:'#e8fdf8',100:'#c6f8ec',200:'#8ff0d8',300:'#4fe6c3',400:'#1be9b6',500:'#13d0aa',600:'#0fa98a',700:'#0b7d66',800:'#08594a',900:'#053d33'}
NEUTRAL = {0:'#ffffff',25:'#fbfbfb',50:'#f7f7f7',100:'#eeeeee',200:'#dddddd',300:'#c4c4c4',400:'#a3a3a3',500:'#838382',600:'#666666',700:'#454545',800:'#333333',900:'#1f1f1f',950:'#111111'}
# Success stays a darker teal-green, always with an icon or words.
GREEN = {50:'#e8fbf3',200:'#aae7d0',600:'#007a5e',700:'#015e48'}
RED = {50:'#fff2f1',100:'#ffe2e0',300:'#f28885',500:'#d02a3a',600:'#b51c2f',700:'#921926'}
AMBER = {50:'#fff5ea',300:'#fec076',500:'#e19000',600:'#c27e00',700:'#915c05'}
BLUE = {50:'#ecf7fe',100:'#d2ecfc',300:'#78b3d6',500:'#0975a2',700:'#035476'}

LIGHT = {
  # surfaces (60%: near-white greys)
  'bg':'var(--neutral-25)','bg-subtle':'var(--neutral-50)','surface':'var(--neutral-0)','surface-raised':'var(--neutral-0)','surface-sunken':'var(--neutral-100)',
  'border':'var(--neutral-200)','border-strong':'var(--neutral-300)',
  'border-input':'var(--neutral-500)',            # WCAG 1.4.11: field edges ≥ 3:1
  'text':'var(--neutral-900)','text-muted':'var(--neutral-600)',
  # brand (30%): one orange, three roles
  'brand':'var(--primary-700)',                # brand TEXT / icons / links
  'brand-500':'var(--primary-500)',            # the pure brand colour: marks, toggles, large shapes
  'brand-solid':'var(--primary-600)',          # brand FILL behind --on-brand (3:1 edge on white)
  'brand-solid-hover':'var(--primary-500)',
  'on-brand':'var(--primary-950)',
  'brand-subtle':'var(--primary-50)','brand-subtle-strong':'var(--primary-100)',
  'header-bg':'var(--primary-500)','header-text':'var(--primary-950)',
  'link':'var(--primary-700)',
  'text-on-primary':'var(--primary-950)',
  # action (10%): the second orange, only for the main call to action
  'cta':'var(--accent-400)','cta-hover':'var(--accent-500)','cta-text':'#0b1416','text-on-accent':'#0b1416',
  'rating':'var(--amber-600)','rating-text':'var(--amber-700)',
  # feedback — never colour alone: always paired with an icon or text
  'success':'var(--green-700)','success-bg':'var(--green-50)','success-border':'var(--green-200)',
  'warning':'var(--amber-700)','warning-bg':'var(--amber-50)','warning-border':'var(--amber-300)',
  'danger':'var(--red-600)','danger-bg':'var(--red-50)','danger-border':'var(--red-300)','danger-solid':'var(--red-600)','on-danger':'#ffffff',
  'info':'var(--blue-700)','info-bg':'var(--blue-50)','info-border':'var(--blue-300)',
  'focus-ring':'var(--primary-700)',
  'overlay':'rgba(17, 17, 17, 0.55)',
  # legacy names kept so existing components keep working
  'logo-green':'var(--brand-solid)','logo-green-hover':'var(--brand-solid-hover)',
}
DARK = {
  'bg':'#141414','bg-subtle':'#191919','surface':'#1e1e1e','surface-raised':'#262626','surface-sunken':'#171717',
  'border':'#363636','border-strong':'#4d4d4d','border-input':'#767676',
  'text':'#ededed','text-muted':'#b3b3b3',
  'brand':'#4de094','brand-500':'var(--primary-400)',
  'brand-solid':'var(--primary-500)','brand-solid-hover':'var(--primary-400)','on-brand':'var(--primary-950)',
  'brand-subtle':'#0d2a1c','brand-subtle-strong':'#123825',
  'header-bg':'var(--primary-900)','header-text':'#ffffff','link':'#4de094','text-on-primary':'var(--primary-950)',
  'cta':'var(--accent-400)','cta-hover':'var(--accent-300)','cta-text':'#0b1416','text-on-accent':'#0b1416',
  'rating':'#f0b135','rating-text':'#f0b135',
  'success':'#6bcf9d','success-bg':'#153223','success-border':'#22573b',
  'warning':'#f3ae58','warning-bg':'#3b260c','warning-border':'#6b4612',
  'danger':'#f28885','danger-bg':'#421b1b','danger-border':'#7a2a2a','danger-solid':'var(--red-600)','on-danger':'#ffffff',
  'info':'#76bbe2','info-bg':'#132c3a','info-border':'#22506a',
  'focus-ring':'#4de094','overlay':'rgba(0, 0, 0, 0.65)',
  'logo-green':'var(--brand-solid)','logo-green-hover':'var(--brand-solid-hover)',
}
DARK_SHADOWS = """  --shadow-xs: 0 1px 1px rgba(0, 0, 0, 0.35);
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.4);
  --shadow-md: 0 2px 8px rgba(0, 0, 0, 0.5);
  --shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.6);
  --shadow-hover: 0 2px 4px rgba(0, 0, 0, 0.4), 0 12px 28px rgba(0, 0, 0, 0.6);"""

# Legacy primitive names → new ramps (old components reference these).
LEGACY = {}
for k in PRIMARY: LEGACY[f'color-primary-{k}'] = f'var(--primary-{k})'
for old,new in {50:50,100:100,200:200,300:300,400:400,500:400,600:500,700:700}.items(): LEGACY[f'color-accent-{old}'] = f'var(--accent-{new})'
LEGACY.update({'color-amber-400':'var(--amber-500)','color-amber-500':'var(--amber-600)','color-amber-700':'var(--amber-700)'})
for k in NEUTRAL: LEGACY[f'color-neutral-{k}'] = f'var(--neutral-{k})'
LEGACY.update({'color-success-50':'var(--green-50)','color-success-500':'var(--green-600)','color-success-700':'var(--green-700)',
  'color-warning-50':'var(--amber-50)','color-warning-500':'var(--amber-700)','color-warning-700':'var(--amber-700)',
  'color-error-50':'var(--red-50)','color-error-500':'var(--red-600)','color-error-700':'var(--red-700)',
  'color-info-50':'var(--blue-50)','color-info-500':'var(--blue-500)'})

def block(d, indent='  '):
    return '\n'.join(f'{indent}--{k}: {v};' for k,v in d.items())

old = OUT.read_text()
start = old.index('  /* ── Typography')
end = old.index('}', old.index('--tap-min'))
rest = old[start:end].rstrip() + '\n'

ramps = ''
for name,r in [('primary',PRIMARY),('accent',ACCENT),('neutral',NEUTRAL),('green',GREEN),('red',RED),('amber',AMBER),('blue',BLUE)]:
    ramps += f'  /* {name} */\n' + '\n'.join(f'  --{name}-{k}: {v};' for k,v in r.items()) + '\n'

css = f"""/**
 * Nhonga design tokens. GENERATED by scripts/build-tokens.py — edit there.
 * Verified by scripts/check-contrast.mjs (WCAG 2.2 AA: 4.5:1 text, 3:1 UI).
 *
 * Palette (BRAND-03, December 2026, after accio.com):
 *  · Green is the brand: #0DCC6C (primary-500) for marks, fills and large
 *    shapes, always with dark ink (#002816) on it; primary-700 for green text,
 *    because the bright green gives white text far less than 4.5:1.
 *  · Mint (#1BE9B6) only for the one main action, also with dark ink.
 *  · Neutral greys for surfaces and text.
 *  · Success in a darker teal with an icon, red only for errors, blue for info.
 *  · High contrast by default for outdoor, in-sunlight use on budget phones.
 *
 * Use SEMANTIC tokens in components (--brand, --brand-solid, --danger, …),
 * never the ramps or hex directly. --brand is for text; --brand-solid is for
 * fills behind --on-brand. Dark mode is a deliberate set, not an inversion.
 */

:root {{
  /* ── Primitive ramps ───────────────────────────────────────── */
{ramps}
  /* ── Semantic: light ───────────────────────────────────────── */
{block(LIGHT)}

  /* ── Legacy aliases (prefer the semantic tokens above) ─────── */
{block(LEGACY)}

{rest}}}

/* ── Dark mode: explicit, deliberate ─────────────────────────── */
:root[data-theme='dark'] {{
{block(DARK)}
{DARK_SHADOWS}
}}

@media (prefers-color-scheme: dark) {{
  :root:not([data-theme='light']) {{
{block(DARK, '    ')}
{DARK_SHADOWS.replace('  --', '    --')}
  }}
}}
"""
OUT.write_text(css)
print('wrote', OUT, len(css.splitlines()), 'lines')

# Palette data for the /estilo style guide, so it can never show stale colours.
def ts_ramp(name, r):
    return f"  {{ name: '{name}', swatches: [" + ', '.join(f"{{ token: '--{name}-{k}', hex: '{v}' }}" for k,v in r.items()) + '] },'
SEM = ['bg','surface','surface-sunken','border','border-input','text','text-muted','brand','brand-solid','brand-subtle','header-bg','cta','rating','success','warning','danger','info','focus-ring']
ts = ('// GENERATED by scripts/build-tokens.py — do not edit.\n'
      'export interface Swatch { token: string; hex?: string }\n'
      'export const RAMPS: { name: string; swatches: Swatch[] }[] = [\n'
      + '\n'.join(ts_ramp(n, r) for n, r in [('primary',PRIMARY),('accent',ACCENT),('neutral',NEUTRAL),('green',GREEN),('red',RED),('amber',AMBER),('blue',BLUE)])
      + '\n];\n'
      'export const SEMANTIC: Swatch[] = [' + ', '.join(f"{{ token: '--{t}' }}" for t in SEM) + '];\n')
(ROOT / 'lib' / 'palette.ts').write_text(ts)
print('wrote lib/palette.ts')
