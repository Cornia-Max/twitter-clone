import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import type { Cents, Ms } from '@/contracts/common';

export type AcceleratorId = 'cpu' | 't4' | 'l4' | 'a100' | 'h100' | 'g4' | 'v5e' | 'v6e';
export type Tier = 'free' | 'pro' | 'pro+';

export interface Accelerator {
  id: AcceleratorId;
  /** In "Change runtime type". */
  label: string;
  /** On the connect button and in the resources panel. */
  short: string;
  /** In the compute catalogue; '' is a plain CPU machine. */
  sku: string;
  highRamSku?: string;
  /** Compute units per hour, without and with high RAM. */
  units: number;
  highRamUnits: number;
  ramGb: number;
  highRamGb: number;
  vcpus: number;
  highRamVcpus: number;
  diskGb: number;
  /** Only while there are compute units. */
  paid: boolean;
}

const row = (
  id: AcceleratorId,
  label: string,
  short: string,
  sku: string,
  [units, highRamUnits]: [number, number],
  [ramGb, highRamGb]: [number, number],
  [vcpus, highRamVcpus]: [number, number],
  diskGb: number,
  paid: boolean,
  highRamSku?: string
): Accelerator => ({
  id,
  label,
  short,
  sku,
  highRamSku,
  units,
  highRamUnits,
  ramGb,
  highRamGb,
  vcpus,
  highRamVcpus,
  diskGb,
  paid
});

/** Unit rates as measured on the real service in July 2026; Google does not publish them. */
export const ACCELERATORS: Accelerator[] = [
  row('cpu', 'CPU', 'Python 3', '', [0.07, 0.14], [12.7, 51], [2, 8], 108, false),
  row('t4', 'T4 GPU', 'T4', 't4', [1.07, 1.27], [12.7, 51], [2, 8], 112, false),
  row('l4', 'L4 GPU', 'L4', 'l4', [1.54, 1.71], [53, 53], [12, 12], 236, true),
  row(
    'a100',
    'A100 GPU',
    'A100',
    'a100-sxm-40',
    [5.3, 6.77],
    [83.5, 167],
    [12, 12],
    236,
    true,
    'a100-sxm-80'
  ),
  row('h100', 'H100 GPU', 'H100', 'h100-sxm', [18.05, 18.05], [234, 234], [26, 26], 236, true),
  row('g4', 'G4 GPU', 'G4', 'rtx-pro-6000', [8.9, 8.9], [176, 176], [48, 48], 236, true),
  row('v5e', 'v5e-1 TPU', 'TPU v5e-1', 'tpu-v5e', [2.92, 2.92], [47, 47], [24, 24], 225, false),
  row('v6e', 'v6e-1 TPU', 'TPU v6e-1', 'tpu-v6e', [4.08, 4.08], [173, 173], [44, 44], 225, true)
];
export const accelerator = (id: string): Accelerator =>
  ACCELERATORS.find((item) => item.id === id) ?? ACCELERATORS[0];

export const rateOf = (id: string, highRam: boolean): number => {
  const item = accelerator(id);
  return highRam ? item.highRamUnits : item.units;
};
/** Where the big-memory machine is a different one. */
export const hasHighRam = (id: string): boolean => {
  const item = accelerator(id);
  return item.highRamGb !== item.ramGb;
};

export const PLANS: Record<Exclude<Tier, 'free'>, { name: string; monthlyCents: Cents; units: number }> = {
  pro: { name: 'Colab Pro', monthlyCents: 999, units: 100 },
  'pro+': { name: 'Colab Pro+', monthlyCents: 4999, units: 600 }
};
export const PACKS: { cents: Cents; units: number }[] = [
  { cents: 999, units: 100 },
  { cents: 4999, units: 500 }
];
export const UNIT_LIFETIME: Ms = 90 * DAY;

export interface Limits {
  /** Nobody touched the notebook and nothing runs. */
  idle: Ms;
  longest: Ms;
  sessions: number;
  accelerated: number;
}
export const limitsOf = (tier: Tier, metered: boolean): Limits =>
  tier === 'pro+'
    ? { idle: 24 * HOUR, longest: 24 * HOUR, sessions: 12, accelerated: 6 }
    : metered
      ? { idle: 3 * HOUR, longest: 24 * HOUR, sessions: 8, accelerated: 4 }
      : { idle: 90 * MINUTE, longest: 12 * HOUR, sessions: 4, accelerated: 1 };
