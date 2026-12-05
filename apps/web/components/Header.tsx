import { IconHeart, IconGrid } from './icons';
import { Logo } from './Logo';
import { LocaleControls } from './LocaleControls';
import { AccountMenu } from './auth/AccountMenu';
import { SellButton } from './auth/SellButton';
import { NotificationBell } from './notifications/NotificationBell';
import { MessagesLink } from './messaging/MessagesLink';
import { HeaderSearch } from './search/HeaderSearch';
import type { Province } from '../lib/api';
import type { Dictionary, Locale } from '../lib/i18n/index';

// Gumtree-style pillars: the verticals stand alone, everyday goods live under a
// single "Compra e Vendas" (For Sale) section at /compra-e-vendas.
// The row under the search (DESIGN-04): the category menu on the left and the
// pages about Nhonga itself on the right. The category shortcuts that used to
// be here repeated the tabs and the category list of the home page.
const ABOUT = [
  { href: '/vender/planos', key: 'nav_pro' as const },
  { href: '/anunciar', key: 'nav_ads' as const },
  { href: '/seguranca', key: 'nav_safety' as const },
  { href: '/ajuda', key: 'nav_help' as const },
];

// Clean, modern marketplace header (Wallapop-structured UX, Nhonga's own brand):
// a rounded pill search front and centre, compact action icons, a prominent
// accent-colour "Vender" button, and a text category nav below. The mobile experience
// is carried by the bottom tab bar, so this collapses gracefully on phones.
export function Header({
  t,
  locale,
  provinces = [],
}: {
  t: Dictionary;
  locale: Locale;
  provinces?: Province[];
}) {
  return (
    <header className="wlhdr">
      <div className="wlhdr__bar">
        <a href="/" className="wlhdr__brand" aria-label={t.common.brand}>
          <Logo variant="auto" label={t.common.brand} />
          {/* Phones show the symbol only, so the search field gets the row. */}
          <img className="wlhdr__mark" src="/brand/simbolo-cor.svg" alt="" aria-hidden="true" />
        </a>

        <HeaderSearch
          placeholder={t.common.search_placeholder}
          categories={Object.entries(t.categories).map(([slug, label]) => ({ slug, label }))}
          tools={{
            voice: t.common.search_voice,
            image: t.common.search_image,
            listening: t.common.search_listening,
            thinking: t.common.search_thinking,
            unsupported: t.common.search_voice_unsupported,
            error: t.common.search_ai_error,
            unconfigured: t.common.search_ai_unconfigured,
          }}
          provinces={provinces}
          location={{
            all: t.search.all_country,
            whole_region: t.search.whole_region,
            choose_district: t.search.choose_district,
            back: t.search.back,
          }}
        />

        <div className="wlhdr__actions">
          <LocaleControls locale={locale} />
          <span className="wlhdr__sep" aria-hidden="true" />
          <a className="wlact wlact--hide-sm" href="/favoritos" aria-label={t.common.favorites}>
            <IconHeart width={26} height={26} />
          </a>
          <MessagesLink label={t.common.messages} />
          <NotificationBell label={t.common.notifications} />
          <AccountMenu t={t.account} label={t.common.account} signInLabel={t.common.sign_in} />
          <SellButton label={t.common.sell} />
        </div>
      </div>

      <nav className="wlnav" aria-label={t.home.categories}>
        <a className="wlnav__all" href="/pesquisa">
          <IconGrid width={20} height={20} aria-hidden />
          {t.common.nav_all}
        </a>
        <span className="wlnav__spacer" aria-hidden="true" />
        {ABOUT.map((p) => (
          <a className="wlnav__link" key={p.key} href={p.href}>
            {t.common[p.key]}
          </a>
        ))}
      </nav>
    </header>
  );
}
