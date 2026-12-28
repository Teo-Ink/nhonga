import type { Metadata } from 'next';
import { ReceivePage } from '../../../components/purchases/ReceivePage';

export const dynamic = 'force-dynamic';
// The link is the permission: it must not travel on with a click elsewhere.
export const metadata: Metadata = {
  title: 'Receber encomenda · Nhonga',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ReceiveParcelPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <section className="dash offers-page">
      <ReceivePage token={encodeURIComponent(token)} />
    </section>
  );
}
