import type { Metadata } from 'next';
import { PurchasePage } from '../../../components/purchases/PurchasePage';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Compra Protegida · Nhonga',
  robots: { index: false, follow: false },
};

export default async function OnePurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <section className="dash offers-page">
      <PurchasePage id={encodeURIComponent(id)} />
    </section>
  );
}
