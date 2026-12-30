import { IS_DEMO } from '../lib/demo';
import { IconMapPin } from './icons';
import { Logo } from './Logo';
import { DataSaverToggle } from './pwa/DataSaverToggle';
import { LocaleControls } from './LocaleControls';
import type { Dictionary } from '../lib/i18n/index';

// Site footer, Wallapop-structured in Nhonga's own orange and black: a brand
// block (wordmark + tagline + payment methods) beside the link columns, then a
// slim legal bar with a back-to-top link. Server component, no client JS.
const FOOTER_CATEGORIES = ['telemoveis', 'beleza', 'moda', 'viaturas', 'imoveis'] as const;

export function Footer({ t, locale = 'pt' }: { t: Dictionary; locale?: 'pt' | 'en' }) {
  const f = t.footer;
  const [rightsBefore = '', rightsAfter = ''] = f.rights.split('{year}');
  const columns = [
    {
      title: f.col_shop,
      links: [
        { label: f.link_all, href: '/pesquisa' },
        { label: f.link_deals, href: '/pesquisa?sort=price_asc' },
        ...FOOTER_CATEGORIES.map((c) => ({ label: t.categories[c], href: `/categoria/${c}` })),
      ],
    },
    {
      title: f.col_sell,
      links: [
        { label: f.link_start_selling, href: '/vender/novo' },
        { label: f.link_dashboard, href: '/vender' },
        { label: f.link_new_listing, href: '/vender/novo' },
      ],
    },
    {
      title: f.col_help,
      links: [
        { label: f.link_about, href: '/sobre' },
        { label: f.link_help, href: '/ajuda' },
        { label: f.link_safety, href: '/seguranca' },
        { label: f.link_messages, href: '/mensagens' },
        { label: f.link_terms, href: '/termos' },
        { label: f.link_privacy, href: '/privacidade' },
        { label: f.link_complaints, href: '/reclamacoes' },
        ...(IS_DEMO ? [{ label: f.link_design, href: '/estilo' }] : []),
      ],
    },
    {
      title: f.col_account,
      links: [
        { label: f.link_account, href: '/conta' },
        { label: f.link_signin, href: '/entrar' },
      ],
    },
  ];

  const wallets = f.payments
    .replace(/^[^:]*:\s*/, '')
    .split('·')
    .map((w) => w.trim());

  return (
    <footer className="wlftr">
      <div className="wlftr__inner">
        <div className="wlftr__brandcol">
          <Logo variant="invertido" className="wlftr__brand" />
          <p className="wlftr__tagline">{f.tagline}</p>
          <ul className="wlftr__pay" aria-label={f.payments}>
            {wallets.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>

        <div className="wlftr__cols">
          {columns.map((col) => (
            <nav className="wlftr__col" key={col.title} aria-label={col.title}>
              <p className="wlftr__col-title">{col.title}</p>
              <ul>
                {col.links.map((l) => (
                  <li key={l.label}>
                    <a href={l.href}>{l.label}</a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>

      <div className="wlftr__bar">
        <span className="wlftr__country">
          <IconMapPin width={14} height={14} aria-hidden /> Moçambique
        </span>
        <span className="wlftr__rights">
          {rightsBefore}
          {/* Its own element so the visual snapshots can leave it out: the
              pictures would otherwise all change on 1 January. */}
          <span className="wlftr__year">{new Date().getFullYear()}</span>
          {rightsAfter}
          {IS_DEMO ? ` · ${f.demo_suffix}` : ''}
        </span>
        <DataSaverToggle label={t.pwa.save_data} />
        {/* Language and theme live here on phones, where the header has room
            only for search and place (UX-15). */}
        <span className="wlftr__prefs">
          <LocaleControls locale={locale} />
        </span>
        <a className="wlftr__top" href="#top">
          {f.back_to_top} ↑
        </a>
      </div>
    </footer>
  );
}
