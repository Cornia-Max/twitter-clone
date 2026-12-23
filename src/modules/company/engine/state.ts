import { createSlice } from '@/kernel/slice';
import type { Id } from '@/contracts/common';

/** Volume of the logos. Nobody tidies up in there by accident; copies for the player lie in their Documents. */
export const VOLUME = 'company';

export interface Logo {
  /** Full square on a ground of its own, for profile pictures: `vfs:` address. */
  url: string;
  /** The same without the ground, where the picture has none. */
  mark?: string;
  colour: string;
  made: 'picture' | 'drawn' | 'letter';
}

export type Kind = 'LLC' | 'C Corporation';

export interface Draft {
  id: Id;
  name: string;
  what: string;
  logo: Logo | null;
  kind: Kind;
  /** Null: where the player lives. */
  address: string | null;
  shares: number;
  second: { name: string; percent: number } | null;
  signature: string;
  /** Where it is registered: a place of src/world/companies. Without it: where the player lives, or Delaware. */
  place?: string;
  /** Its form there. */
  form?: string;
  wants?: Record<string, { way: string; text: string }>;
  /** Share capital in the money of the country. */
  capital?: number;
  /** The company of the player that owns this one. */
  parent?: Id;
}

export const newDraft = (id: Id): Draft => ({
  id,
  name: '',
  what: '',
  logo: null,
  kind: 'LLC',
  address: null,
  shares: 10_000_000,
  second: null,
  signature: ''
});

export const desk = createSlice('company_app', () => ({
  draft: null as Draft | null,
  logos: {} as Record<Id, Logo>,
  /** What was written by hand under the filing, as a path in a box of 300 by 60. */
  strokes: {} as Record<Id, string>,
  /** Filings whose certificate the player has not put away yet. */
  open: null as Id | null
}));

/** Not kept: a drawing that is under way when the page closes is asked for again by whoever still wants it. */
export const studio = createSlice(
  'company_studio',
  () => ({
    /** Draft or company somebody is drawing for. */
    drawing: {} as Record<Id, boolean>,
    trouble: {} as Record<Id, string>
  }),
  { persist: false }
);
