import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import type { CloudProvider, Machine } from '@/contracts/compute';
import type { Cents, Ms } from '@/contracts/common';

/** How each company treats its customers' prepaid credits, from their public documentation. */
export interface ProviderPolicy {
  name: string;
  /** As it appears on a card statement. */
  merchant: string;
  console: string;
  billingPath: string;
  /** What the console calls a rented machine. */
  noun: string;
  support: string;
  minTopUp: Cents;
  maxTopUp: Cents;
  /** Pause between two automatic charges. */
  autoPayPause: Ms;
  /** Warnings go out as the remaining runtime falls below each of these, longest first. */
  lowAt: Ms[];
  /** stop: machines stop and their volumes are kept for `grace`. terminate: machines are gone at zero. */
  atZero: 'stop' | 'terminate';
  grace: Ms;
  /** Storage is billed on top of the GPU price; otherwise it is part of it. */
  storageExtra: boolean;
}

export const POLICY: Record<CloudProvider, ProviderPolicy> = {
  runpod: {
    name: 'Runpod',
    merchant: 'RUNPOD.IO',
    console: 'console.runpod.io',
    billingPath: '/billing',
    noun: 'Pod',
    support: 'help@runpod.io',
    minTopUp: 1000,
    maxTopUp: 1_000_000,
    autoPayPause: HOUR,
    lowAt: [6 * HOUR],
    atZero: 'stop',
    grace: 7 * DAY,
    storageExtra: true
  },
  vast: {
    name: 'Vast.ai',
    merchant: 'VAST.AI',
    console: 'cloud.vast.ai',
    billingPath: '/billing/',
    noun: 'instance',
    support: 'support@vast.ai',
    minTopUp: 500,
    maxTopUp: 1_000_000,
    autoPayPause: HOUR,
    lowAt: [6 * HOUR],
    atZero: 'stop',
    grace: 7 * DAY,
    storageExtra: true
  },
  spheron: {
    name: 'Spheron',
    merchant: 'SPHERON',
    console: 'app.spheron.ai',
    billingPath: '/billing',
    noun: 'instance',
    support: 'support@spheron.ai',
    minTopUp: 1500,
    maxTopUp: 500_000,
    autoPayPause: 5 * MINUTE,
    lowAt: [12 * HOUR, 6 * HOUR, 3 * HOUR, HOUR, 30 * MINUTE, 15 * MINUTE, 5 * MINUTE],
    atZero: 'terminate',
    grace: DAY,
    storageExtra: false
  }
};
export const PROVIDERS = Object.keys(POLICY) as CloudProvider[];

export const providerOf = (machine: Machine): CloudProvider | null =>
  machine.kind === 'pod' && machine.provider in POLICY ? (machine.provider as CloudProvider) : null;

/** Where the console shows a machine, inside the app of that provider. */
export const machinePath = (machine: Machine): string =>
  machine.kind === 'owned'
    ? `/machine/${machine.id}`
    : `${providerOf(machine) === 'runpod' ? '/pods' : '/instances'}/${machine.id}`;
