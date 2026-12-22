import { DAY } from '@/kernel/clock';
import type { Cents, Ms } from '@/contracts/common';

/** Shared hosting as Namecheap sells it since May 2026. Null: unmetered or unlimited. */
export interface Plan {
  id: 'stellar' | 'plus' | 'business';
  name: string;
  blurb: string;
  diskGb: number | null;
  websites: number | null;
  mailboxes: number | null;
  databases: number | null;
  /** Limits of CloudLinux for one account. */
  cpu: number;
  ramMb: number;
  processes: number;
  entry: number;
  inodes: number;
  backups: boolean;
  centres: CentreId[];
  /** What the first term costs, and every later one. */
  prices: Record<Term, { first: Cents; renewal: Cents }>;
}

export type Term = 'month' | 'year';
export type CentreId = 'us' | 'eu' | 'sg';

export const TERM: Record<Term, { label: string; ms: Ms }> = {
  month: { label: '1 month', ms: 30 * DAY },
  year: { label: '1 year', ms: 365 * DAY }
};

export const CENTRES: Record<CentreId, { name: string; place: string }> = {
  us: { name: 'US', place: 'Phoenix, Arizona' },
  eu: { name: 'EU', place: 'Amsterdam, Netherlands' },
  sg: { name: 'Singapore', place: 'Singapore' }
};

export const PLANS: Plan[] = [
  {
    id: 'stellar',
    name: 'Stellar',
    blurb: 'The smart choice for a first website',
    diskGb: 20,
    websites: 3,
    mailboxes: 30,
    databases: 50,
    cpu: 1,
    ramMb: 1024,
    processes: 100,
    entry: 20,
    inodes: 300_000,
    backups: false,
    centres: ['us', 'eu', 'sg'],
    prices: { month: { first: 0, renewal: 588 }, year: { first: 2736, renewal: 5588 } }
  },
  {
    id: 'plus',
    name: 'Stellar Plus',
    blurb: 'Room for as many sites as you like',
    diskGb: null,
    websites: null,
    mailboxes: null,
    databases: null,
    cpu: 1,
    ramMb: 1024,
    processes: 100,
    entry: 20,
    inodes: 300_000,
    backups: true,
    centres: ['us', 'eu', 'sg'],
    prices: { month: { first: 788, renewal: 788 }, year: { first: 3576, renewal: 8544 } }
  },
  {
    id: 'business',
    name: 'Stellar Business',
    blurb: 'Cloud storage and more power for busy sites',
    diskGb: 50,
    websites: null,
    mailboxes: null,
    databases: null,
    cpu: 2,
    ramMb: 2048,
    processes: 200,
    entry: 40,
    inodes: 600_000,
    backups: true,
    centres: ['us'],
    prices: { month: { first: 1188, renewal: 1188 }, year: { first: 5976, renewal: 12_888 } }
  }
];

export const planOf = (id: Plan['id']): Plan => PLANS.find((plan) => plan.id === id)!;
/** "Unmetered" for what has no limit. */
export const amount = (n: number | null, unit = '', none = 'Unlimited'): string =>
  n === null ? none : `${n.toLocaleString('en-US')}${unit}`;
/** Money back on the first term of hosting. */
export const REFUND_DAYS = 30;
