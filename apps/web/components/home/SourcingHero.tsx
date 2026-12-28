import type { Dictionary } from '../../lib/i18n/index';
import type { District, Province } from '../../lib/api';
import { TopStrip } from './TopStrip';
import { HeroSearch } from './HeroSearch';
import { IconCheck, IconShield, IconWallet } from '../icons';

// DESIGN-03 (marketplace-style landing, Nhonga's own brand and words): a
// soft band with scope tabs, one large bordered search, and a row of three
// promises. Replaces the video hero while the experiment is on.
const TABS = ['viaturas', 'imoveis', 'telemoveis', 'servicos'] as const;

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
        <HeroSearch
          labels={{
            tabs: t.home.categories,
            ai: t.home.ai_mode,
            all: t.home.ai_all,
            ai_placeholder: t.home.ai_placeholder,
            ai_hint: t.home.ai_hint,
            ai_examples_label: t.home.ai_examples_label,
            ai_examples: [t.home.ai_example_1, t.home.ai_example_2, t.home.ai_example_3],
          }}
          tabs={TABS.map((slug) => ({ href: `/categoria/${slug}`, label: names[slug] ?? slug }))}
          box={{
            placeholder: t.home.search_ph,
            categories: Object.entries(t.categories).map(([slug, label]) => ({ slug, label })),
            variant: 'hero',
            toolLabels: true,
            submitLabel: t.home.search_btn,
            provinces,
            districts,
            location: {
              all: t.search.all_country,
              whole_region: t.search.whole_region,
              choose_district: t.search.choose_district,
              back: t.search.back,
            },
            tools: {
              voice: t.common.search_voice,
              image: t.common.search_image,
              listening: t.common.search_listening,
              thinking: t.common.search_thinking,
              unsupported: t.common.search_voice_unsupported,
              error: t.common.search_ai_error,
              unconfigured: t.common.search_ai_unconfigured,
            },
          }}
        />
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
