import type { HostingProject, VisitBucket } from '@/contracts/web';
import type { Cents } from '@/contracts/common';

export type Plan = 'hobby' | 'pro';

const GB = 1_000_000_000;

export interface Meter {
  id: 'transfer' | 'requests' | 'invocations' | 'builds';
  name: string;
  unit: 'bytes' | 'count';
  /** What the plan contains per month. */
  included: Record<Plan, number>;
  /** On-demand price beyond that. Only Pro can go beyond. */
  per?: { units: number; cents: Cents; label: string };
}

/** As on vercel.com/pricing. */
export const METERS: Meter[] = [
  {
    id: 'transfer',
    name: 'Fast Data Transfer',
    unit: 'bytes',
    included: { hobby: 100 * GB, pro: 1000 * GB },
    per: { units: GB, cents: 15, label: '$0.15 per 1 GB' }
  },
  {
    id: 'requests',
    name: 'Edge Requests',
    unit: 'count',
    included: { hobby: 1_000_000, pro: 10_000_000 },
    per: { units: 1_000_000, cents: 200, label: '$2.00 per 1,000,000 Edge Requests' }
  },
  {
    id: 'invocations',
    name: 'Function Invocations',
    unit: 'count',
    included: { hobby: 1_000_000, pro: 1_000_000 },
    per: { units: 1_000_000, cents: 60, label: '$0.60 per 1,000,000 Function Invocations' }
  }
];

/** Part of the monthly fee that pays for on-demand usage. */
export const PRO_CREDIT: Cents = 2000;
export const PRO_PRICE: Cents = 2000;

export type Amounts = Record<Meter['id'], number>;

/**
 * A first visit loads the document and the assets it names; later pages find the assets in the browser's cache. Machines
 * ask for the document alone. What the site's own functions answer is counted by whoever signs up or opens their pages.
 */
export function weigh(
  project: HostingProject,
  traffic: Pick<VisitBucket, 'visitors' | 'pageviews' | 'bots' | 'signups'>
): Amounts {
  const live =
    project.deployments.find(({ id }) => id === project.productionId) ??
    project.deployments.find(({ output }) => output);
  const files = Math.max(1, live?.output?.files ?? 1);
  const perFile = (live?.output?.bytes ?? 0) / files;
  const first = Math.min(files, 24);
  const later = Math.min(files, 2);
  const again = Math.max(0, traffic.pageviews - traffic.visitors);
  const requests = Math.round(traffic.visitors * first + again * later + (traffic.bots ?? 0));
  const rendered = live?.output?.functions?.some((route) => !route.startsWith('/api')) ?? false;
  const calls = rendered ? traffic.pageviews + (traffic.bots ?? 0) : 0;
  return {
    requests,
    transfer: Math.round(requests * perFile),
    invocations: calls + (live?.output?.functions?.length ? traffic.signups : 0),
    builds: 0
  };
}

export const addUp = (parts: Amounts[]): Amounts =>
  parts.reduce(
    (sum, part) => ({
      transfer: sum.transfer + part.transfer,
      requests: sum.requests + part.requests,
      invocations: sum.invocations + part.invocations,
      builds: sum.builds + part.builds
    }),
    { transfer: 0, requests: 0, invocations: 0, builds: 0 }
  );

/** On-demand cost of a Pro period, before the monthly credit. */
export const onDemandCents = (used: Amounts): Cents =>
  METERS.reduce((sum, { id, included, per }) => {
    const over = Math.max(0, used[id] - included.pro);
    return sum + (per ? Math.ceil((over / per.units) * per.cents) : 0);
  }, 0);

/** What a finished Pro period costs beyond the fee. */
export const overageCents = (used: Amounts): Cents => Math.max(0, onDemandCents(used) - PRO_CREDIT);

/** The first included amount that is used up on the Hobby plan. */
export const exhausted = (used: Amounts): Meter | undefined =>
  METERS.find(({ id, included }) => used[id] >= included.hobby);

/** What a Pro team may spend beyond the fee before its owner has heard about it three times. */
const BUDGET: Cents = 20_000;

export interface UsageWarning {
  id: string;
  subject: string;
  text: string;
}

/** The furthest of the warnings that the usage of a period has earned. */
export function warningFor(plan: Plan, used: Amounts): UsageWarning | undefined {
  if (plan === 'hobby') {
    const meter = METERS.find(({ id, included }) => used[id] >= included.hobby * 0.75);
    if (!meter) return undefined;
    const included = `${(meter.unit === 'bytes' ? meter.included.hobby / GB : meter.included.hobby).toLocaleString('en-US')}${meter.unit === 'bytes' ? ' GB' : ''}`;
    return {
      id: `hobby:${meter.id}`,
      subject: `Your team has used 75% of the included free tier usage for ${meter.name}`,
      text: `Your Hobby team has used 75% of the ${included} of ${meter.name} included each month.

When it reaches 100%, your projects stop answering visitors until the next month. Upgrade to Pro to keep them online.`
    };
  }
  const demand = onDemandCents(used);
  const over = overageCents(used);
  const share = [1, 0.75, 0.5].find((part) => over >= BUDGET * part);
  const dollars = (cents: Cents): string =>
    (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  if (share)
    return {
      id: `pro:${share}`,
      subject: `Your team has used ${share * 100}% of its on-demand budget`,
      text: `On-demand usage in this billing cycle is ${dollars(over)} of your ${dollars(BUDGET)} budget, beyond the credit in your plan.

It is charged with your next invoice. Your projects stay online.`
    };
  if (demand < PRO_CREDIT) return undefined;
  return {
    id: 'pro:credit',
    subject: 'Your team has used all of its included credit',
    text: `Your team has used the ${dollars(PRO_CREDIT)} of usage that comes with Pro each month. Everything beyond it is on-demand usage and is charged with your next invoice.`
  };
}
