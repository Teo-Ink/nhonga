import type { ServedAd } from '../../lib/api';
import type { Dictionary } from '../../lib/i18n/index';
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

// DESIGN-03: three cards side by side under the
// search: every category, two "most searched" picks with a photo, and a
// selling prompt.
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
      {ad ? (
        // The 'homecard' ad slot (ADS-02): the advertiser's picture fills the
        // card, with the name, the line and a button over it.
        <a
          className="deck__card deck__ad"
          href={`/api/spot/${ad.id}/click`}
          target="_blank"
          rel="noopener noreferrer sponsored"
          style={{ backgroundImage: `url("${ad.imageUrl.replace(/["\\]/g, encodeURIComponent)}")` }}
        >
          <span className="deck__adlabel">{t.ads.label}</span>
          <span className="deck__adtext">
            <span className="deck__adname">{ad.advertiser}</span>
            {ad.headline ? <strong className="deck__adhead">{ad.headline}</strong> : null}
          </span>
          <span className="btn deck__promobtn">{t.ads.card_cta}</span>
        </a>
      ) : (
        <aside className="deck__card deck__promo">
          <h2 className="deck__promotitle">Tem algo para vender?</h2>
          <p className="deck__promotext">
            Publique grátis e chegue a compradores na sua província.
          </p>
          <a className="btn deck__promobtn" href="/vender/novo">
            Anunciar grátis
          </a>
          <a className="deck__promolink" href="/anunciar">
            Anuncie a sua marca neste espaço
          </a>
        </aside>
      )}
    </section>
  );
}
