import { IS_DEMO } from '../../../lib/demo';
import { IconCheck, IconChevronLeft } from '../../../components/icons';
import { getDictionary } from '../../../lib/i18n/index';
import { getProPlans, type ProPlan } from '../../../lib/api';
import { formatPrice } from '../../../lib/format';
import { ProSubscribe } from '../../../components/vender/ProSubscribe';
import { FounderOffer } from '../../../components/vender/FounderOffer';

export const metadata = {
  title: 'Planos para lojas e destaques: preços | Nhonga',
  description: 'Compare o plano grátis com o Nhonga Pro e veja quanto custa destacar um anúncio.',
  alternates: { canonical: '/vender/planos' },
};

// Visibilidade IA for 30 days (mirrors AI_VISIBILITY in the API).
const AI_PRICE = 20_000;

// Monetization page (PRO-01): listing is free, and sellers pay to promote a
// listing (per-ad highlights) or subscribe to a Nhonga Pro plan. Plans and
// prices come from the API; a plan is paid from the wallet balance.
export default async function PlansPage() {
  const { t } = await getDictionary();
  const p = t.plans;

  const boosts = [
    {
      name: p.free_name,
      price: p.free_price,
      unit: p.per_ad,
      desc: p.free_desc,
      benefits: [p.free_b1, p.free_b2, p.free_b3],
      popular: false,
      cta: p.start_free,
      href: '/vender/novo',
    },
    {
      name: p.destaque_name,
      price: p.destaque_price,
      unit: p.per_ad,
      desc: p.destaque_desc,
      benefits: [p.destaque_b1, p.destaque_b2, p.destaque_b3],
      popular: true,
      cta: p.choose,
      href: '/vender/promover',
    },
    {
      name: p.turbo_name,
      price: p.turbo_price,
      unit: p.per_ad,
      desc: p.turbo_desc,
      benefits: [p.turbo_b1, p.turbo_b2, p.turbo_b3],
      popular: false,
      cta: p.choose,
      href: '/vender/promover',
    },
  ];

  const plans: ProPlan[] = await getProPlans().catch(() => []);
  const n = (text: string, value: number) => text.replace('{n}', String(value));
  const benefits = (plan: {
    listingLimit: number | null;
    restrictedLimit: number | null;
    monthlyBoosts: number;
    photoLimit: number;
  }) => [
    plan.listingLimit === null ? p.b_listings_unlimited : n(p.b_listings, plan.listingLimit),
    plan.restrictedLimit === null
      ? p.b_restricted_unlimited
      : n(p.b_restricted, plan.restrictedLimit),
    ...(plan.monthlyBoosts > 0 ? [n(p.b_boosts, plan.monthlyBoosts)] : []),
    n(p.b_photos, plan.photoLimit),
  ];
  const desc: Record<string, string> = {
    pro_basico: p.pro_basico_desc,
    pro_loja: p.pro_loja_desc,
    pro_stand: p.pro_stand_desc,
  };
  // What every seller gets without paying (mirrors FREE_LIMITS in the API).
  const free = { listingLimit: 10, restrictedLimit: 2, monthlyBoosts: 0, photoLimit: 8 };
  const how = [p.how_1, p.how_2, p.how_3];

  return (
    <section className="plans">
      <a className="pdp__back" href="/vender">
        <IconChevronLeft /> {p.back_sell}
      </a>

      <header className="plans__head">
        <h1 className="section__title">{p.title}</h1>
        <p className="account__muted">{p.subtitle}</p>
        {IS_DEMO ? (
          <p className="demo-banner" role="note">
            {p.demo_note}
          </p>
        ) : null}
      </header>

      <FounderOffer />

      {/* Per-ad boosts */}
      <div className="plans__section-head">
        <h2 className="card__title">{p.boosts_title}</h2>
        <p className="account__muted">{p.boosts_sub}</p>
      </div>
      <div className="plans__grid">
        {boosts.map((tier) => (
          <article
            key={tier.name}
            className={`plancard ${tier.popular ? 'plancard--featured' : ''}`}
          >
            {tier.popular ? <span className="plancard__ribbon">{p.popular}</span> : null}
            <h3 className="plancard__name">{tier.name}</h3>
            <p className="plancard__price">
              <strong>{tier.price}</strong> <span>{tier.unit}</span>
            </p>
            <p className="plancard__desc">{tier.desc}</p>
            <ul className="plancard__benefits">
              {tier.benefits.map((b) => (
                <li key={b}>
                  <IconCheck width={16} height={16} aria-hidden /> {b}
                </li>
              ))}
            </ul>
            <a
              className={`btn ${tier.popular ? 'btn--cta' : 'btn--ghost'} plancard__cta`}
              href={tier.href}
            >
              {tier.cta}
            </a>
          </article>
        ))}
      </div>

      {/* Pro / business subscription */}
      <div className="plans__section-head">
        <h2 className="card__title">{p.pro_title}</h2>
        <p className="account__muted">{p.pro_sub}</p>
      </div>
      <div className="plans__grid plans__grid--four">
        <article className="plancard">
          <h3 className="plancard__name">{p.pro_free_name}</h3>
          <p className="plancard__price">
            <strong>{p.free_price}</strong> <span>{p.per_month}</span>
          </p>
          <p className="plancard__desc">{p.pro_free_desc}</p>
          <ul className="plancard__benefits">
            {[...benefits(free), p.b_ai_free].map((b) => (
              <li key={b}>
                <IconCheck width={16} height={16} aria-hidden /> {b}
              </li>
            ))}
          </ul>
          <a className="btn btn--ghost plancard__cta" href="/vender/novo">
            {p.start_free}
          </a>
        </article>
        {plans.map((plan) => {
          const featured = plan.code === 'pro_loja';
          return (
            <article
              key={plan.code}
              className={`plancard ${featured ? 'plancard--featured' : ''}`}
              data-plan={plan.code}
            >
              {featured ? <span className="plancard__ribbon">{p.popular}</span> : null}
              <h3 className="plancard__name">{plan.name}</h3>
              <p className="plancard__price">
                <strong>{formatPrice(plan.priceCents)}</strong> <span>{p.per_month}</span>
              </p>
              <p className="plancard__desc">{desc[plan.code] ?? ''}</p>
              <ul className="plancard__benefits">
                {[...benefits(plan), p.b_ai_unlimited, p.b_badge].map((b) => (
                  <li key={b}>
                    <IconCheck width={16} height={16} aria-hidden /> {b}
                  </li>
                ))}
              </ul>
              <ProSubscribe
                planCode={plan.code}
                planName={plan.name}
                prices={{ 1: plan.priceCents, 3: plan.price3Cents, 12: plan.price12Cents }}
                featured={featured}
                t={{
                  subscribe: p.subscribe,
                  subscribing: p.subscribing,
                  period_label: p.period_label,
                  period_1: p.period_1,
                  period_3: p.period_3,
                  period_12: p.period_12,
                  sub_ok: p.sub_ok,
                  sub_login: p.sub_login,
                  sub_topup: p.sub_topup,
                  sub_error: p.sub_error,
                  start_now: p.start_now,
                  start_now_required: p.start_now_required,
                }}
              />
            </article>
          );
        })}
      </div>
      {/* Visibilidade IA (AI-08): unlimited Modo IA appearances without Pro. */}
      <div className="plans__grid plans__grid--one" id="visibilidade-ia">
        <article className="plancard" data-plan="ia_visivel">
          <h3 className="plancard__name">{p.ai_name}</h3>
          <p className="plancard__price">
            <strong>{formatPrice(AI_PRICE)}</strong> <span>{p.per_month}</span>
          </p>
          <p className="plancard__desc">{p.ai_desc}</p>
          <ul className="plancard__benefits">
            {[p.ai_b1, p.ai_b2, p.ai_b3].map((b) => (
              <li key={b}>
                <IconCheck width={16} height={16} aria-hidden /> {b}
              </li>
            ))}
          </ul>
          <ProSubscribe
            planCode="ia_visivel"
            planName={p.ai_name}
            endpoint="/api/wallet/ai-visibility"
            untilField="aiUnlimitedUntil"
            prices={{ 1: AI_PRICE, 3: Math.round(AI_PRICE * 3 * 0.9), 12: AI_PRICE * 10 }}
            featured={false}
            t={{
              subscribe: p.ai_subscribe,
              subscribing: p.subscribing,
              period_label: p.period_label,
              period_1: p.period_1,
              period_3: p.period_3,
              period_12: p.period_12,
              sub_ok: p.ai_ok,
              sub_login: p.sub_login,
              sub_topup: p.sub_topup,
              sub_error: p.sub_error,
              start_now: p.start_now,
              start_now_required: p.start_now_required,
            }}
          />
        </article>
      </div>
      <p className="account__muted plans__note">{p.vat_note}</p>
      <p className="account__muted plans__note">{p.paid_from_balance}</p>

      {/* How it works */}
      <div className="plans__how">
        <h2 className="card__title">{p.how_title}</h2>
        <ol className="plans__steps">
          {how.map((step, idx) => (
            <li key={step}>
              <span className="plans__stepno" aria-hidden="true">
                {idx + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
