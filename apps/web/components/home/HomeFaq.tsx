import type { Dictionary } from '../../lib/i18n/index';
import { SectionHead } from './SectionHead';

// Frequently asked questions on the home page (UX-13). Same answers as the
// help page; native <details>, so it works without JavaScript.
export function HomeFaq({ t }: { t: Dictionary }) {
  const h = t.help;
  const items = [
    [h.q_sell, h.a_sell],
    [h.q_protection, h.a_protection],
    [h.q_delivery, h.a_delivery],
    [h.q_returns, h.a_returns],
    [h.q_privacy, h.a_privacy],
  ] as const;
  return (
    <section className="section" aria-labelledby="homefaq-title">
      <SectionHead
        id="homefaq-title"
        title={h.faq_title}
        linkHref="/ajuda"
        linkLabel={t.home.faq_more}
      />
      <div className="homefaq">
        {items.map(([q, a]) => (
          <details className="homefaq__item" key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
