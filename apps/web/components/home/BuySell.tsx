import type { Dictionary } from '../../lib/i18n/index';
import { IconCheck } from '../icons';
import { SectionHead } from './SectionHead';

// "What Nhonga does for you" (UX-13): two columns, one for buyers and one for
// sellers, each with three plain benefits and one action.
export function BuySell({ t }: { t: Dictionary }) {
  const h = t.home;
  const cols = [
    {
      key: 'buy',
      tag: h.for_buying,
      title: h.buy_title,
      items: [h.buy_1, h.buy_2, h.buy_3],
      href: '/pesquisa',
      cta: h.buy_cta,
      cls: 'btn btn--ghost',
    },
    {
      key: 'sell',
      tag: h.for_selling,
      title: h.sell_title,
      items: [h.sell_1, h.sell_2, h.sell_3],
      href: '/vender/novo',
      cta: h.post_free,
      cls: 'btn btn--cta',
    },
  ];
  return (
    <section className="section" aria-labelledby="buysell-title">
      <SectionHead id="buysell-title" title={h.buysell_title} subtitle={h.buysell_sub} />
      <div className="buysell">
        {cols.map((c) => (
          <div className={`buysell__col buysell__col--${c.key}`} key={c.key}>
            <span className="buysell__tag">{c.tag}</span>
            <h3 className="buysell__title">{c.title}</h3>
            <ul className="buysell__list">
              {c.items.map((it) => (
                <li key={it}>
                  <IconCheck width={18} height={18} aria-hidden />
                  <span>{it}</span>
                </li>
              ))}
            </ul>
            <a className={c.cls} href={c.href}>
              {c.cta}
            </a>
          </div>
        ))}
      </div>
    </section>
  );
}
