import { Injectable } from '@nestjs/common';
import { FREE_LIMITS, PRO_PLANS, periodPriceCents, planByCode } from './plans.js';

export interface SubPlanDto {
  code: string;
  name: string;
  priceCents: number;
  durationDays: number;
  /** Active listings allowed; null = unlimited. */
  listingLimit: number | null;
  /** Of which in Vehicles and Real estate; null = unlimited. */
  restrictedLimit: number | null;
  monthlyBoosts: number;
  photoLimit: number;
  /** Price in cents for 3 and 12 months. */
  price3Cents: number;
  price12Cents: number;
}
// "Loja Pro" subscription plans. Kept in code (not a table) — a single monthly
// tier that grants the verified selo + Pro benefits. Prices in cents of MT.
// One row per plan and paid period; `pro` is the name the single old plan had.
const PLANS = PRO_PLANS.map((p) => ({
  code: p.code as string,
  namePt: p.namePt,
  nameEn: p.nameEn,
  priceCents: p.priceCents,
  durationDays: 30,
  listingLimit: p.listingLimit,
  restrictedLimit: p.restrictedLimit,
  monthlyBoosts: p.monthlyBoosts,
  photoLimit: p.photoLimit,
}));

@Injectable()
export class SubscriptionsService {
  listPlans(lang: 'pt' | 'en'): SubPlanDto[] {
    return PLANS.map((p) => ({
      code: p.code,
      name: lang === 'en' ? p.nameEn : p.namePt,
      priceCents: p.priceCents,
      durationDays: p.durationDays,
      listingLimit: p.listingLimit,
      restrictedLimit: p.restrictedLimit,
      monthlyBoosts: p.monthlyBoosts,
      photoLimit: p.photoLimit,
      price3Cents: periodPriceCents(planByCode(p.code)!, 3)!,
      price12Cents: periodPriceCents(planByCode(p.code)!, 12)!,
    }));
  }

  /** What a seller gets without paying. */
  freeLimits(): typeof FREE_LIMITS {
    return FREE_LIMITS;
  }
}
