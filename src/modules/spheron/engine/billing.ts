import { createSlice } from '@/kernel/slice';
import { service } from '@/kernel/services';
import { SERVICE } from './account';
import { instances } from './instances';
import type { Payment, UsageRecord } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

/** Kept by Stripe for Spheron: printed on every later invoice. */
export const billingDetails = createSlice('spheron_billing_details', () => ({
  company: '',
  address: '',
  taxId: '',
  invoiceEmail: ''
}));

export const THRESHOLD = { minCents: 500, maxCents: 50_000 };
export const PACKAGES = [100, 1000, 5000];

export const deposits = (from: Ms = 0): Payment[] =>
  service('cloud')
    .payments()
    .filter((p) => p.provider === SERVICE && p.at >= from)
    .sort((a, b) => b.at - a.at);

/** 'Custom $15', '$100 Package', 'Auto Top-Up' */
export function sourceLabel({ kind, amountCents }: Pick<Payment, 'kind' | 'amountCents'>): string {
  if (kind === 'auto_pay') return 'Auto Top-Up';
  if (kind === 'refund') return 'Refund';
  if (kind === 'sla_credit') return 'Service credit';
  const usd = amountCents / 100;
  const text = `$${usd.toLocaleString('en-US')}`;
  return PACKAGES.includes(usd) ? `${text} Package` : `Custom ${text}`;
}

export interface UsageSummary {
  gpuCents: number;
  volumeCents: number;
  /** Instances that cost anything in the range. */
  billed: number;
  byInstance: Map<Id, { cents: number; ms: Ms }>;
}
/** Splits Spheron's usage from that of the other clouds: instances by record, volumes by their id. */
export function summarize(
  usage: UsageRecord[],
  isInstance: (id: Id) => boolean,
  isVolume: (id: Id) => boolean
): UsageSummary {
  const all: UsageSummary = { gpuCents: 0, volumeCents: 0, billed: 0, byInstance: new Map() };
  for (const { resourceId, kind, cents, seconds } of usage) {
    if (kind === 'storage' && isVolume(resourceId)) all.volumeCents += cents;
    if (!isInstance(resourceId)) continue;
    all.gpuCents += cents;
    const row = all.byInstance.get(resourceId) ?? { cents: 0, ms: 0 };
    row.cents += cents;
    if (kind === 'gpu') row.ms += seconds * 1000;
    all.byInstance.set(resourceId, row);
  }
  all.billed = [...all.byInstance.values()].filter((row) => row.cents > 0).length;
  return all;
}
export const usageSince = (from: Ms): UsageSummary =>
  summarize(
    service('cloud').usage({ from, to: Infinity }),
    (id) => id in instances.get().byId,
    (id) => id.startsWith('vol_')
  );

const MEMORY: [pattern: RegExp, type: string][] = [
  [/B300|B200|H200/, 'HBM3e'],
  [/H100|MI300|GH200/, 'HBM3'],
  [/A100/, 'HBM2e'],
  [/50[789]0|PRO/i, 'GDDR7'],
  [/4090|3090/, 'GDDR6X']
];
/** Memory chips behind a card's name, as the usage list prints them. */
export const memoryType = (gpuName: string): string =>
  MEMORY.find(([pattern]) => pattern.test(gpuName))?.[1] ?? 'GDDR6';
