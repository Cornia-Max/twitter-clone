import type { Cents } from '@/contracts/common';

/** What x.com/i/premium_sign_up offers in the United States, on the web. */
export type Tier = 'basic' | 'premium' | 'plus';
export type OrgTier = 'org_basic' | 'org_full';
export type PlanId = Tier | OrgTier;
export type Interval = 'month' | 'year';

export interface Plan {
  id: PlanId;
  name: string;
  month: Cents;
  year: Cents;
  /** A review of the account decides about it. */
  badge?: 'blue' | 'gold';
  /** Questions to Grok and pictures from it, per two hours. */
  grok: number;
  imagine: number;
}

export const PLANS: Record<PlanId, Plan> = {
  basic: { id: 'basic', name: 'Basic', month: 300, year: 3200, grok: 15, imagine: 8 },
  premium: { id: 'premium', name: 'Premium', month: 800, year: 8400, badge: 'blue', grok: 50, imagine: 20 },
  plus: { id: 'plus', name: 'Premium+', month: 4000, year: 39_500, badge: 'blue', grok: 100, imagine: 50 },
  org_basic: {
    id: 'org_basic',
    name: 'Premium Business Basic',
    month: 20_000,
    year: 200_000,
    badge: 'gold',
    grok: 50,
    imagine: 20
  },
  org_full: {
    id: 'org_full',
    name: 'Premium Business Full Access',
    month: 100_000,
    year: 1_000_000,
    badge: 'gold',
    grok: 100,
    imagine: 50
  }
};
export const FREE_GROK = { grok: 10, imagine: 4 };
/** Each account an organisation vouches for beyond the first. */
export const AFFILIATE_MONTH: Cents = 5000;

export const isOrgPlan = (id: PlanId | undefined): id is OrgTier => id === 'org_basic' || id === 'org_full';
export const priceOf = (id: PlanId, interval: Interval): Cents => PLANS[id][interval];
/** "SAVE 12%" */
export const yearlySaving = (id: PlanId): number =>
  Math.round((1 - PLANS[id].year / (PLANS[id].month * 12)) * 100);

/** The comparison table of the sign-up page. `true` is a tick; text is shown as it is. */
export const FEATURES: {
  group: string;
  rows: { label: string; has: Partial<Record<Tier, true | string>> }[];
}[] = [
  {
    group: 'Enhanced Experience',
    rows: [
      { label: 'Reply boost', has: { basic: 'Smallest', premium: 'Larger', plus: 'Largest' } },
      { label: 'Edit post', has: { basic: true, premium: true, plus: true } },
      { label: 'Longer posts', has: { basic: true, premium: true, plus: true } },
      { label: 'Longer videos', has: { basic: true, premium: true, plus: true } },
      { label: 'Bookmark folders', has: { basic: true, premium: true, plus: true } }
    ]
  },
  {
    group: 'Grok AI',
    rows: [
      {
        label: 'Questions every 2 hours',
        has: { basic: '15', premium: '50', plus: '100' }
      },
      { label: 'Pictures every 2 hours', has: { basic: '8', premium: '20', plus: '50' } }
    ]
  },
  {
    group: 'Creator Hub',
    rows: [
      { label: 'Write Articles', has: { premium: true, plus: true } },
      { label: 'Get paid to post', has: { premium: true, plus: true } },
      { label: 'Creator Subscriptions', has: { premium: true, plus: true } },
      { label: 'Account and post analytics', has: { premium: true, plus: true } }
    ]
  },
  {
    group: 'Verification',
    rows: [
      { label: 'Checkmark', has: { premium: true, plus: true } },
      { label: 'Message people who only accept verified accounts', has: { premium: true, plus: true } }
    ]
  }
];
