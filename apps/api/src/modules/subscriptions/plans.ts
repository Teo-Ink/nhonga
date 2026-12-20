// Nhonga Pro plans (PRO-01): what each level costs and allows. Kept free of
// framework imports so the wallet, the catalogue and tests share one table.
// Prices are final prices to the seller, in cents of MT, VAT included.

export interface ProPlan {
  code: 'pro_basico' | 'pro_loja' | 'pro_stand';
  namePt: string;
  nameEn: string;
  /** Price for 30 days. */
  priceCents: number;
  /** Active listings allowed; null = unlimited. */
  listingLimit: number | null;
  /** Of which in Vehicles and Real estate; null = unlimited. */
  restrictedLimit: number | null;
  /** 7-day highlights included with each 30 days paid. */
  monthlyBoosts: number;
  /** Photos per listing. */
  photoLimit: number;
}

export interface PlanLimits {
  listingLimit: number | null;
  restrictedLimit: number | null;
  photoLimit: number;
}

/** What every seller gets without paying. Publishing is always free. */
export const FREE_LIMITS: PlanLimits = { listingLimit: 10, restrictedLimit: 2, photoLimit: 8 };

export const PRO_PLANS: readonly ProPlan[] = [
  {
    code: 'pro_basico',
    namePt: 'Pro Básico',
    nameEn: 'Pro Basic',
    priceCents: 50_000,
    listingLimit: 50,
    restrictedLimit: 5,
    monthlyBoosts: 2,
    photoLimit: 8,
  },
  {
    code: 'pro_loja',
    namePt: 'Pro Loja',
    nameEn: 'Pro Shop',
    priceCents: 150_000,
    listingLimit: null,
    restrictedLimit: 15,
    monthlyBoosts: 10,
    photoLimit: 12,
  },
  {
    code: 'pro_stand',
    namePt: 'Pro Stand',
    nameEn: 'Pro Dealer',
    priceCents: 350_000,
    listingLimit: null,
    restrictedLimit: null,
    monthlyBoosts: 25,
    photoLimit: 20,
  },
];

/** Root categories with their own limit: one seller must not flood them. */
export const RESTRICTED_ROOT_SLUGS: readonly string[] = ['viaturas', 'imoveis'];

/** Days a lapsed plan keeps its limits before listings above the free limit pause. */
export const GRACE_DAYS = 7;

/** Paid periods: 1 month, 3 months at 10% off, 12 months for the price of 10. */
export const PERIODS: readonly number[] = [1, 3, 12];

export function planByCode(code: string | null | undefined): ProPlan | undefined {
  // 'pro' was the single plan sold before PRO-01; it maps to Pro Loja.
  const c = code === 'pro' ? 'pro_loja' : code;
  return PRO_PLANS.find((p) => p.code === c);
}

/** Price of `months` of a plan, in cents; undefined for a period not on sale. */
export function periodPriceCents(plan: ProPlan, months: number): number | undefined {
  if (months === 1) return plan.priceCents;
  if (months === 3) return Math.round(plan.priceCents * 3 * 0.9);
  if (months === 12) return plan.priceCents * 10;
  return undefined;
}

/**
 * The limits that apply to a shop right now. A paid plan counts until
 * `proUntil` plus the grace period; a shop marked Pro before plans had codes
 * (pro_until set, no pro_plan) is treated as Pro Loja.
 */
export function limitsFor(
  proPlan: string | null | undefined,
  proUntil: Date | null | undefined,
  now: number = Date.now(),
): PlanLimits & { plan: ProPlan | null } {
  const until = proUntil?.getTime() ?? 0;
  if (until + GRACE_DAYS * 86_400_000 > now) {
    const plan = planByCode(proPlan ?? 'pro_loja');
    if (plan) {
      return {
        plan,
        listingLimit: plan.listingLimit,
        restrictedLimit: plan.restrictedLimit,
        photoLimit: plan.photoLimit,
      };
    }
  }
  return { plan: null, ...FREE_LIMITS };
}

/**
 * New listings a shop may create in 24 hours (GROW-07). Free shops keep the
 * base ceiling (LISTINGS_PER_DAY, 10) that stops spam; a paying shop can load
 * its catalogue in one day.
 */
export function dailyListingCap(planCode: ProPlan['code'] | null, base: number): number {
  if (planCode === 'pro_stand') return Math.max(base, 200);
  if (planCode === 'pro_loja') return Math.max(base, 100);
  if (planCode === 'pro_basico') return Math.max(base, 30);
  return base;
}

/**
 * Modo IA top 5 (AI-08). A seller without a paid plan appears there at most
 * this many times a month (each viewer counts once per month).
 */
export const FREE_AI_APPEARANCES = 30;

/** "Visibilidade IA": unlimited Modo IA appearances, for sellers without Pro. */
export const AI_VISIBILITY = {
  code: 'ia_visivel',
  namePt: 'Visibilidade IA',
  nameEn: 'AI Visibility',
  /** Price for 30 days, VAT included. */
  priceCents: 20_000,
  days: 30,
} as const;

/** Price of Visibilidade IA for 1, 3 or 12 months, with the same discounts. */
export function aiVisibilityPriceCents(months: number): number | undefined {
  if (months === 1) return AI_VISIBILITY.priceCents;
  if (months === 3) return Math.round(AI_VISIBILITY.priceCents * 3 * 0.9);
  if (months === 12) return AI_VISIBILITY.priceCents * 10;
  return undefined;
}
