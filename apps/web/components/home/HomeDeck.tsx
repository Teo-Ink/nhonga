import type { ServedAd } from '../../lib/api';
import type { Dictionary } from '../../lib/i18n/index';
import { DeckBanner, type BannerSlide } from './DeckBanner';
import {
  IconBag,
  IconBriefcase,
  IconCar,
  IconChevronDown,
  IconCup,
  IconDevice,
  IconHome,
  IconPhone,
  IconShirt,
  IconSparkle,
  IconTicket,
  IconTools,
} from '../icons';

// DESIGN-03: a row of cards under the search: every category, three "most
// searched" picks with a photo, and a banner whose slides take turns.
const CATS = [
  { slug: 'viaturas', Icon: IconCar },
  { slug: 'imoveis', Icon: IconHome },
  { slug: 'telemoveis', Icon: IconPhone },
  { slug: 'electronica', Icon: IconDevice },
  { slug: 'empregos', Icon: IconBriefcase },
  { slug: 'servicos', Icon: IconTools },
  { slug: 'moda', Icon: IconShirt },
  { slug: 'casa', Icon: IconBag },
  { slug: 'beleza', Icon: IconSparkle },
  { slug: 'alimentacao', Icon: IconCup },
  { slug: 'eventos', Icon: IconTicket },
] as const;

export interface DeckPick {
  slug: string;
  image: string;
}

export function HomeDeck({
  t,
  picks,
  ad,
  where,
}: {
  t: Dictionary;
  picks: DeckPick[];
  /** The live 'homecard' campaign, fetched once by the page (one impression). */
  ad: ServedAd | null;
  /** 'top': under the search, wide screens only. 'feed': after the first
   *  listings, phones only, so the feed still starts on the first screen. */
  where: 'top' | 'feed';
}) {
  const names = t.categories as Record<string, string>;

  // The banner's slides. A booked 'homecard' campaign (ADS-02) always comes
  // first, so it is what a visitor sees on arrival; Nhonga's own prompts
  // follow. With no campaign, the third slide offers the space itself.
  const own: BannerSlide[] = [
    {
      key: 'sell',
      tone: 'sell',
      href: '/vender/novo',
      title: 'Tem algo para vender?',
      text: 'Publique grátis e chegue a compradores na sua província.',
      cta: 'Anunciar grátis',
    },
    {
      key: 'pro',
      tone: 'pro',
      href: '/vender/planos',
      title: 'Venda mais com o Nhonga Pro',
      text: 'Mais anúncios e destaques incluídos, desde 500 MT por mês.',
      cta: 'Ver planos',
    },
  ];
  const slides: BannerSlide[] = ad
    ? [
        {
          key: `ad-${ad.id}`,
          tone: 'ad',
          href: `/api/spot/${ad.id}/click`,
          ...(ad.headline ? { kicker: ad.advertiser } : {}),
          title: ad.headline || ad.advertiser,
          cta: t.ads.card_cta,
          image: ad.imageUrl,
          label: t.ads.label,
          external: true,
        },
        ...own,
      ]
    : [
        ...own,
        {
          key: 'brand',
          tone: 'brand',
          href: '/anunciar',
          title: 'A sua marca neste espaço',
          text: 'Mostre o seu negócio a quem compra e vende em Moçambique.',
          cta: 'Quero anunciar',
        },
      ];

  return (
    <section className={`deck deck--${where}`} aria-label={t.home.categories}>
      <nav className="deck__card deck__cats" aria-label={t.home.categories}>
        <p className="deck__catshead">Categorias para si</p>
        <ul>
          {CATS.map(({ slug, Icon }) => (
            <li key={slug}>
              <a href={`/categoria/${slug}`}>
                <Icon width={20} height={20} aria-hidden />
                <span>{names[slug] ?? slug}</span>
                <IconChevronDown className="deck__chev" width={16} height={16} aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {picks.map((p) => (
        <a className="deck__card deck__pick" key={p.slug} href={`/categoria/${p.slug}`}>
          <span className="deck__kicker">Mais procurados</span>
          <strong className="deck__picktitle">{names[p.slug] ?? p.slug}</strong>
          <img className="deck__pickimg" src={p.image} alt="" loading="lazy" />
        </a>
      ))}
      <DeckBanner slides={slides} />
    </section>
  );
}
