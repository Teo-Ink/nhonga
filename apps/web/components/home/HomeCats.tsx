import type { Dictionary } from '../../lib/i18n/index';
import {
  IconBriefcase,
  IconCar,
  IconDevice,
  IconGrid,
  IconHome,
  IconPhone,
  IconShirt,
  IconTools,
} from '../icons';

// One row of category tiles for phones (UX-15 task 2): it replaces the hero and
// the photo cards there, so the first listing is on the first screen. Scrolls
// sideways; the last tile opens every category.
const CATS = [
  { slug: 'viaturas', Icon: IconCar },
  { slug: 'imoveis', Icon: IconHome },
  { slug: 'telemoveis', Icon: IconPhone },
  { slug: 'electronica', Icon: IconDevice },
  { slug: 'empregos', Icon: IconBriefcase },
  { slug: 'servicos', Icon: IconTools },
  { slug: 'moda', Icon: IconShirt },
] as const;

export function HomeCats({ t }: { t: Dictionary }) {
  const names = t.categories as Record<string, string>;
  return (
    <nav className="homecats" aria-label={t.home.categories}>
      {CATS.map(({ slug, Icon }) => (
        <a className="homecats__tile" key={slug} href={`/categoria/${slug}`}>
          <span className="homecats__ico" aria-hidden="true">
            <Icon width={26} height={26} />
          </span>
          <span className="homecats__label">{names[slug] ?? slug}</span>
        </a>
      ))}
      <a className="homecats__tile" href="/pesquisa">
        <span className="homecats__ico" aria-hidden="true">
          <IconGrid width={26} height={26} />
        </span>
        <span className="homecats__label">{t.home.cats_all}</span>
      </a>
    </nav>
  );
}
