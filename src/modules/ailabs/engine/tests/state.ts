import { createSlice } from '@/kernel/slice';
import type { Ms } from '@/contracts/common';

/** The sites that test models of this world. */
export type SiteId = 'aa' | 'arena' | 'epoch' | 'arc' | 'swe';

/** What a site found out, in its own units. What it did not measure is missing, and stays empty on its page. */
export interface Found {
  /** When it went onto the page. */
  at: Ms;
  /** Place among all models of the list on that day. */
  place?: number;
  index?: number;
  minutes?: number;
  cost?: number;
  /** Results of single tests, by the name of the test. */
  scores?: Record<string, number>;
  /** What a million output tokens cost on the day of the test: `cost` follows the price. */
  priceThen?: number;
  /** Nothing of it could be laid over the page any more, because the real one was rebuilt. */
  goneSince?: Ms;
}

export const tests = createSlice(
  'ailabs_tests',
  () => ({
    /** By model: when each site gets to it. Null: it leaves this one out. */
    due: {} as Record<string, Partial<Record<SiteId, Ms | null>>>,
    found: {} as Record<string, Partial<Record<SiteId, Found>>>,
    /** Models whose maker has been told about the first listing. */
    told: [] as string[]
  }),
  { compact: (s) => ({ ...s, told: s.told.slice(0, 200) }) }
);

export const foundBy = (modelId: string, site: SiteId): Found | undefined =>
  tests.get().found[modelId]?.[site];
