import type { Metadata } from 'next';
import { PurchaseList } from '../../components/purchases/PurchaseList';
import { getDictionary } from '../../lib/i18n/index';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDictionary();
  return { title: `${t.purchases.list_title} · Nhonga`, robots: { index: false, follow: false } };
}

// Purchases and sales made with the Compra Protegida (BUY-01).
export default async function PurchasesPage() {
  const { t } = await getDictionary();
  return (
    <section className="dash offers-page">
      <h1 className="dash__title">{t.purchases.list_title}</h1>
      <PurchaseList />
    </section>
  );
}
