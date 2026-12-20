import type { Metadata } from 'next';
import { getDictionary } from '../../../lib/i18n/index';
import { AiStatusCard, IncomingOffers } from '../../../components/deals/IncomingOffers';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDictionary();
  return { title: `${t.deals.incoming_title} · Nhonga`, robots: { index: false, follow: false } };
}

// The seller's price offers and Modo IA appearances (AI-08).
export default async function OffersPage() {
  const { t } = await getDictionary();
  const d = t.deals;
  return (
    <section className="dash offers-page">
      <h1 className="dash__title">{d.incoming_title}</h1>
      <p className="account__muted">{d.incoming_intro}</p>
      <AiStatusCard />
      <IncomingOffers />
    </section>
  );
}
