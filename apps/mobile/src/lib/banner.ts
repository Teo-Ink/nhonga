// The home banner's slides and the rule for moving between them. The first two
// are the website's; the third points at the assistant, because the app has
// no screen for booking adverts.

export interface BannerSlide {
  key: 'sell' | 'pro' | 'ask';
  title: string;
  text: string;
  cta: string;
  /** Where the button goes, inside the app. */
  href: '/publicar' | '/planos' | '/assistente';
}

export const SLIDES: readonly BannerSlide[] = [
  {
    key: 'sell',
    title: 'Tem algo para vender?',
    text: 'Publique grátis e chegue a compradores na sua província.',
    cta: 'Anunciar grátis',
    href: '/publicar',
  },
  {
    key: 'pro',
    title: 'Venda mais com o Nhonga Pro',
    text: 'Mais anúncios e destaques incluídos, desde 500 MT por mês.',
    cta: 'Ver planos',
    href: '/planos',
  },
  {
    key: 'ask',
    title: 'Diga o que procura',
    text: 'O assistente encontra anúncios por si: "um Toyota até 300 mil em Tete".',
    cta: 'Perguntar ao assistente',
    href: '/assistente',
  },
];

/** The slides to show: without the Pro plans one where the app sells nothing (iOS). */
export function slidesFor(sellsDigital: boolean): readonly BannerSlide[] {
  return sellsDigital ? SLIDES : SLIDES.filter((s) => s.href !== '/planos');
}

export const EVERY_MS = 5000;

/** The slide after `index`, wrapping to the first. */
export function nextIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return (index + 1) % count;
}

/**
 * Whether the banner should move by itself: only with more than one slide,
 * when the person has not stopped it, and when the phone does not ask for
 * less motion. Unknown (null) counts as "do not move yet".
 */
export function shouldMove(count: number, stopped: boolean, reduceMotion: boolean | null): boolean {
  return count > 1 && !stopped && reduceMotion === false;
}

/**
 * Columns of listing cards for a screen width. One on phones, so each listing
 * takes the whole width with a large photo; three to six on tablets.
 */
export function gridColumns(width: number): number {
  if (width >= 1200) return 6;
  if (width >= 820) return 4;
  if (width >= 560) return 3;
  return 1;
}
