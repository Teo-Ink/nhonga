import type { Dictionary } from '../../lib/i18n/index';
import { SectionHead } from './SectionHead';
import { Slider } from './Slider';

// "Popular categories" slider: a horizontal row of tall cards, each a real,
// related photo with the category name on a panel at the bottom (UX-13). Images
// are CC-licensed (Openverse/Flickr), reflecting each category.
const CATS: { slug: string; img: string }[] = [
  { slug: 'viaturas', img: 'https://live.staticflickr.com/5143/5683808753_0e49002a81_b.jpg' },
  { slug: 'imoveis', img: 'https://live.staticflickr.com/3902/14996764996_39a7914b96_b.jpg' },
  { slug: 'empregos', img: 'https://live.staticflickr.com/7351/14090438714_33bec862fe_b.jpg' },
  { slug: 'servicos', img: 'https://live.staticflickr.com/65535/49917512766_29320e5ecd_b.jpg' },
  { slug: 'eventos', img: 'https://live.staticflickr.com/6024/5936990979_d791b0b530_b.jpg' },
  { slug: 'telemoveis', img: 'https://live.staticflickr.com/3200/2736563610_d172046032_b.jpg' },
  { slug: 'moda', img: 'https://live.staticflickr.com/3049/2457665975_d3f93aa17f_b.jpg' },
  { slug: 'casa', img: 'https://live.staticflickr.com/4361/35963279133_2463c3c9ba_b.jpg' },
];

export function PopularCategories({ t }: { t: Dictionary }) {
  return (
    <section className="section" aria-labelledby="popcats">
      <SectionHead
        id="popcats"
        title={t.home.popular_cats}
        subtitle={t.home.popular_cats_sub}
        linkHref="/pesquisa"
        linkLabel={t.home.explore_all_cats}
      />
      <Slider prevLabel={t.home.carousel_prev} nextLabel={t.home.carousel_next}>
        {CATS.map(({ slug, img }) => {
          const label = (t.categories as Record<string, string>)[slug] ?? slug;
          return (
            <a className="popcard" key={slug} href={`/categoria/${slug}`}>
              <span
                className="popcard__img"
                aria-hidden="true"
                style={{ backgroundImage: `url("${img}")` }}
              />
              <span className="popcard__head">{label}</span>
            </a>
          );
        })}
      </Slider>
    </section>
  );
}
