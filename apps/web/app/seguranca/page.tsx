import type { Metadata } from 'next';
import { IconShield, IconCheck, IconMapPin } from '../../components/icons';
import { getProtection } from '../../lib/api';
import { formatPrice } from '../../lib/format';
import { fill, getDictionary } from '../../lib/i18n/index';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDictionary();
  return {
    title: `${t.safety.title} — ${t.common.brand}`,
    description: t.safety.subtitle,
    alternates: { canonical: '/seguranca' },
  };
}

// Safety centre (B): honest guidance — meet in public, check before paying, never
// share credentials, how to report. Where the Compra Protegida is on (BUY-01), it
// also says what paying through Nhonga guarantees, with the limits in force.
export default async function SafetyPage() {
  const [{ t }, protection] = await Promise.all([getDictionary(), getProtection()]);
  const s = t.safety;
  const names = t.categories as Record<string, string>;

  return (
    <section className="section spotpage" aria-labelledby="safety-title">
      <span className="invite__badge" aria-hidden="true" style={{ marginTop: 0 }}>
        <IconShield width={36} height={36} />
      </span>
      <h1 className="section__title" id="safety-title">
        {s.title}
      </h1>
      <p className="spotpage__lead">{s.subtitle}</p>

      {protection ? (
        <div className="safetycard safetycard--pay">
          <h2 className="safetycard__title">
            <IconShield width={18} height={18} /> {s.pay_title}
          </h2>
          <p>{s.pay_lead}</p>
          <ul className="safetylist">
            <li>{s.pay_held}</li>
            <li>
              {fill(s.pay_check, { days: protection.checkDays, far: protection.checkDaysOther })}
            </li>
            <li>{s.pay_confirm}</li>
            <li>{s.pay_refund}</li>
            {protection.categories.includes('moda') ? <li>{s.pay_size}</li> : null}
            <li>{s.pay_seller}</li>
          </ul>
          <p className="safetycard__note">
            {fill(s.pay_limits, {
              categories: new Intl.ListFormat(t.listing.locale, { type: 'conjunction' }).format(
                protection.categories.map((c) => names[c] ?? c),
              ),
              max: formatPrice(protection.maxPriceCents),
            })}
          </p>
          {protection.simulated ? (
            <p className="demo-banner" role="note">
              {t.purchases.simulated}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="safetygrid">
        <div className="safetycard">
          <h2 className="safetycard__title">
            <IconMapPin width={18} height={18} /> {s.buyers_title}
          </h2>
          <ul className="safetylist">
            <li>{s.b1}</li>
            <li>{s.b2}</li>
            <li>{protection ? s.b3_protected : s.b3}</li>
            <li>{s.b4}</li>
          </ul>
        </div>
        <div className="safetycard">
          <h2 className="safetycard__title">
            <IconCheck width={18} height={18} /> {s.sellers_title}
          </h2>
          <ul className="safetylist">
            <li>{s.s1}</li>
            <li>{s.s2}</li>
            <li>{s.s3}</li>
          </ul>
        </div>
      </div>

      <div className="safetywarn">
        <strong>{s.never_title}</strong>
        <p>{s.never_body}</p>
      </div>

      <div className="spotboost">
        <div>
          <strong>{s.report_title}</strong>
          <p>{s.report_body}</p>
        </div>
        <a className="btn btn--ghost" href="/ajuda">
          {s.report_cta}
        </a>
      </div>
    </section>
  );
}
