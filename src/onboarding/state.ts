import { createSlice } from '@/kernel/slice';
import type { Cents, GeoPlace, Id } from '@/contracts/common';

export const STEPS = [
  'welcome',
  'claude',
  'location',
  'about',
  'role',
  'company',
  'capital',
  'sim',
  'google',
  'pin',
  'ready'
] as const;
export type Step = (typeof STEPS)[number];

/** Answers so far, so that setup continues where it was after a reload. Emptied when the phone is ready. */
export const setup = createSlice('setup', () => ({
  step: 'welcome' as Step,
  place: null as GeoPlace | null,
  firstName: '',
  lastName: '',
  /** As typed: month 1 to 12, day, four-digit year. */
  birth: { month: '', day: '', year: '' },
  /** Somebody of their own, or whoever a board puts at the top of a company that exists. */
  role: 'self' as 'self' | 'head',
  companyId: null as Id | null,
  /** Where they said they live, when they move to where the company is. */
  from: null as GeoPlace | null,
  /** They were asked whether they want to live where the company is. */
  stays: false,
  capitalCents: 100_000_000 as Cents,
  phone: '',
  carrier: 'Mirror Mobile'
}));

export function stepAfter(step: Step, skip: Step[] = [], direction: 1 | -1 = 1): Step {
  let i = STEPS.indexOf(step) + direction;
  while (skip.includes(STEPS[i])) i += direction;
  return STEPS[Math.max(0, Math.min(STEPS.length - 1, i))];
}
