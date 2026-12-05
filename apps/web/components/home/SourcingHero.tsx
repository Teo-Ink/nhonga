import type { Dictionary } from '../../lib/i18n/index';
import type { District, Province } from '../../lib/api';
import { TopStrip } from './TopStrip';
import { AiModeTab } from './AiModeTab';
import { SearchBox } from '../search/SearchBox';
import { IconCheck, IconShield, IconWallet } from '../icons';

// DESIGN-03 (marketplace-style landing, Nhonga's own brand and words): a
// soft band with scope tabs, one large bordered search, and a row of three
// promises. Replaces the video hero while the experiment is on.
const TABS = ['viaturas', 'imoveis', 'empregos', 'servicos'] as const;

export function SourcingHero({
  t,
  provinces = [],
  districts = [],
}: {
  t: Dictionary;
  provinces?: Province[];
  districts?: District[];
}) {
  const names = t.categories as Record<string, string>;
  return (
    <>
      <TopStrip t={t} />
      <section className="srchero" aria-label={t.home.search_title}>
        <h1 className="sr-only">{t.home.search_title}</h1>
        <nav className="srchero__tabs" aria-label={t.home.categories}>
          <AiModeTab label="Modo IA" />
          <span className="srchero__sep" aria-hidden="true" />
          <a className="srchero__tab" aria-current="page" href="/">
            Anúncios
          </a>
          {TABS.map((slug) => (
            <a className="srchero__tab" key={slug} href={`/categoria/${slug}`}>
              {names[slug] ?? slug}
            </a>
          ))}
        </nav>
        <div className="srchero__box">
          <SearchBox
            placeholder={t.home.search_ph}
            categories={Object.entries(t.categories).map(([slug, label]) => ({ slug, label }))}
            variant="hero"
            toolLabels
            submitLabel={t.home.search_btn}
            provinces={provinces}
            districts={districts}
            location={{
              all: t.search.all_country,
              whole_region: t.search.whole_region,
              choose_district: t.search.choose_district,
              back: t.search.back,
            }}
            tools={{
              voice: t.common.search_voice,
              image: t.common.search_image,
              listening: t.common.search_listening,
              thinking: t.common.search_thinking,
              unsupported: t.common.search_voice_unsupported,
              error: t.common.search_ai_error,
              unconfigured: t.common.search_ai_unconfigured,
            }}
          />
        </div>
        <ul className="srchero__trust">
          <li>
            <IconShield width={28} height={28} aria-hidden />
            <span>
              <strong>Vendedores verificados</strong>
              Lojas com documento conferido pelo Nhonga.
            </span>
          </li>
          <li>
            <IconCheck width={28} height={28} aria-hidden />
            <span>
              <strong>Veja antes de pagar</strong>
              Combine o encontro e pague só depois de ver.
            </span>
          </li>
          <li>
            <IconWallet width={28} height={28} aria-hidden />
            <span>
              <strong>Publicar é grátis</strong>
              Anuncie em minutos, sem comissões.
            </span>
          </li>
        </ul>
      </section>
    </>
  );
}
