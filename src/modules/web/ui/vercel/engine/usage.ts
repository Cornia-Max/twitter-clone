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

/** A first visit loads the document and the assets it names; later pages find the assets in the browser's cache. */
export function weigh(
  project: HostingProject,
  traffic: Pick<VisitBucket, 'visitors' | 'pageviews'>
): Amounts {
  const live =
    project.deployments.find(({ id }) => id === project.productionId) ??
    project.deployments.find(({ output }) => output);
  const files = Math.max(1, live?.output?.files ?? 1);
  const perFile = (live?.output?.bytes ?? 0) / files;
  const first = Math.min(files, 24);
  const later = Math.min(files, 2);
  const again = Math.max(0, traffic.pageviews - traffic.visitors);
  const requests = Math.round(traffic.visitors * first + again * later);
  return { requests, transfer: Math.round(requests * perFile), invocations: 0, builds: 0 };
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
