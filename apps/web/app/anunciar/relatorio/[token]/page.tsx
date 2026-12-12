import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getAdReport } from '../../../../lib/api';
import { COMPANY } from '../../../../lib/company';
import { getDictionary } from '../../../../lib/i18n/index';

export const dynamic = 'force-dynamic';

// GTM-07: the advertiser's own report. The link is private (a random token)
// and is only given to the advertiser; the page is never indexed.
export const metadata: Metadata = {
  title: 'Relatório da campanha — Nhonga',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const PLACEMENT: Record<string, string> = {
  topstrip: 'Faixa de topo da página inicial',
  homecard: 'Cartão da página inicial',
  leaderboard: 'Banner de topo',
  inline: 'Destaque na lista',
  mpu: 'Espaço lateral',
};
const STATE: Record<string, string> = {
  scheduled: 'Agendada',
  live: 'No ar',
  ended: 'Terminada',
};

const day = (iso: string): string =>
  new Date(iso).toLocaleString('pt-MZ', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Africa/Maputo',
  });
const n = (v: number): string => v.toLocaleString('pt-MZ');

export default async function CampaignReport({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await getAdReport(token);
  if (!r) notFound();
  const { t } = await getDictionary();
  const category = r.categorySlug
    ? ((t.categories as Record<string, string>)[r.categorySlug] ?? r.categorySlug)
    : 'Todas as categorias';
  const rate =
    r.impressions > 0 ? `${((r.clicks / r.impressions) * 100).toFixed(1).replace('.', ',')}%` : '—';

  return (
    <section className="section spotpage" aria-labelledby="report-title">
      <h1 className="section__title" id="report-title">
        {r.advertiserName} no Nhonga
      </h1>
      <p className="spotpage__lead">
        {PLACEMENT[r.placement] ?? r.placement} · {category} · {STATE[r.state] ?? r.state}
      </p>
      {r.headline ? <p>«{r.headline}»</p> : null}

      <ul className="spotpage__why" aria-label="Resultados">
        <li className="spotwhy">
          <span className="spotwhy__body">
            <strong>{n(r.impressions)}</strong>
            <span>vezes que o anúncio foi mostrado</span>
          </span>
        </li>
        <li className="spotwhy">
          <span className="spotwhy__body">
            <strong>{n(r.clicks)}</strong>
            <span>cliques para o seu site</span>
          </span>
        </li>
        <li className="spotwhy">
          <span className="spotwhy__body">
            <strong>{rate}</strong>
            <span>dos que o viram clicaram</span>
          </span>
        </li>
      </ul>

      <p>
        De {day(r.startsAt)} a {day(r.endsAt)} (hora de Maputo).
      </p>
      <p className="profile__hint">
        Contamos as vezes que pessoas abriram uma página com o anúncio. Visitas de motores de
        pesquisa, pré-visualizações de links e monitores automáticos não contam. Os números
        actualizam-se a cada visita; volte a esta página quando quiser.
      </p>
      <p className="profile__hint">
        Dúvidas sobre a campanha: {COMPANY.email} · {COMPANY.phone}
      </p>
    </section>
  );
}
