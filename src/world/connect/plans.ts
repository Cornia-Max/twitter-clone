import { usd } from '@/world/money';
import type { Cents } from '@/contracts/common';

/** What a site sells, as its own code reads it: `lib/plans.json`. Payment services are set up from the same file. */
export interface PlanPrice {
  /** 'pro_monthly' */
  key: string;
  amountCents: Cents;
  interval: 'month' | 'year' | 'week' | 'once';
}
export interface Plan {
  key: string;
  name: string;
  description: string;
  prices: PlanPrice[];
}

export const PLANS_FILE = '/lib/plans.json';

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';

export function readPlans(text: string | undefined): Plan[] {
  if (!text) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const list = isRecord(parsed) && Array.isArray(parsed.plans) ? (parsed.plans as unknown[]) : [];
  return list.filter(isRecord).map((plan) => ({
    key: String(plan.key ?? plan.name ?? ''),
    name: String(plan.name ?? ''),
    description: String(plan.description ?? ''),
    prices: (Array.isArray(plan.prices) ? (plan.prices as unknown[]) : [])
      .filter(isRecord)
      .map(({ key, amount, interval }) => ({
        key: String(key),
        amountCents: Math.round(Number(amount)),
        interval: (['month', 'year', 'week'] as const).find((one) => one === interval) ?? ('once' as const)
      }))
      .filter(({ amountCents }) => amountCents > 0)
  }));
}

/** 'STRIPE_PRICE_PRO_MONTHLY' */
export const priceVariable = (key: string): string =>
  `STRIPE_PRICE_${key.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;

/** '$19 a month' */
export const priceWords = ({ amountCents, interval }: Pick<PlanPrice, 'amountCents' | 'interval'>): string =>
  `${usd(amountCents).replace(/\.00$/, '')}${interval === 'once' ? '' : ` a ${interval}`}`;

/** 'Pro at $19 a month or $190 a year' */
export const plansWords = (plans: Plan[]): string =>
  plans
    .filter(({ prices }) => prices.length)
    .map(({ name, prices }) => `${name} at ${prices.map(priceWords).join(' or ')}`)
    .join(', ');
