import type { Metadata } from 'next';
import { getDictionary } from '../../lib/i18n/index';
import { AiTop } from '../../components/deals/AiTop';

// Modo IA results (AI-08): the best five listings for a sentence, with the
// option to ask the sellers for a lower price. Not for search engines: every
// page here is one person's request.
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDictionary();
  return { title: t.deals.page_title, robots: { index: false, follow: false } };
}

export default async function AiModePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.q) ? sp.q[0] : sp.q;
  const sentence = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
  const { t } = await getDictionary();
  const d = t.deals;
  return (
    <section className="aitop-page">
      <h1 className="aitop-page__title">{d.heading}</h1>
      {sentence ? (
        <>
          <p className="aitop-page__asked">
            <span>{d.you_asked}</span> «{sentence}»
          </p>
          <AiTop sentence={sentence} />
        </>
      ) : (
        <p className="aitop__status">{d.none}</p>
      )}
    </section>
  );
}
