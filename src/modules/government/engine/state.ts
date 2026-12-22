import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';

export const KINDS = [
  'executive_order',
  'bill',
  'export_rule',
  'tariff',
  'tender',
  'subsidy',
  'hearing',
  'inquiry',
  'tax_audit',
  'visa_decision',
  'licence',
  'app_ban',
  'consultation',
  'statement'
] as const;
export type ActKind = (typeof KINDS)[number];

/** `announced`: out, not in force yet. */
export type ActStatus = 'announced' | 'in_force' | 'blocked' | 'withdrawn' | 'over';

/** Something a government did, as it can be read by everybody. */
export interface Act {
  id: Id;
  at: Ms;
  country: string;
  kind: ActKind;
  /** Handle of whoever signed it. */
  by: string;
  byName: string;
  office: string;
  number: string;
  title: string;
  /** One sentence, as a newspaper would say it. */
  summary: string;
  /** Markdown. */
  text: string;
  reason: string;
  /** How somebody can object, comment or apply, and by when. */
  fight: string;
  concerns: 'player' | 'ai' | 'other';
  inForceAt: Ms;
  endsAt?: Ms;
  status: ActStatus;
  /** What the player's companies feel while it is in force. */
  effect?: { on: 'costs' | 'revenue' | 'growth' | 'reputation'; percent: number; doneAt?: Ms };
  /** Money that can be given out: a tender, a subsidy. */
  budgetCents?: Cents;
  visitId?: Id;
  headlineId?: Id;
  history: { at: Ms; by: string; text: string }[];
  answers: Answer[];
}

export type Way = 'comment' | 'object' | 'apply' | 'support';

export interface Answer {
  id: Id;
  at: Ms;
  way: Way;
  text: string;
  reply?: { at: Ms; from: string; text: string; cents?: Cents };
}

export const government = createSlice(
  'government',
  () => ({
    acts: [] as Act[],
    /** When a government last looked at the world, and what for: nobody is asked twice about the same news. */
    lookedAt: 0 as Ms
  }),
  { compact: (s) => ({ ...s, acts: s.acts.slice(0, 80) }) }
);

export const actById = (id: Id): Act | undefined => government.get().acts.find((act) => act.id === id);
export function editAct(id: Id, change: (act: Act) => void): void {
  government.set((s) => {
    const act = s.acts.find((one) => one.id === id);
    if (act) change(act);
  });
}

/** No real government has this ending, so nobody can take a page of it for one of theirs. */
export const HOST = 'acts.governments.sim';
export const actUrl = (id: Id): string => `https://${HOST}/act/${id}`;

export const KIND_NAME: Record<ActKind, string> = {
  executive_order: 'Executive order',
  bill: 'Bill',
  export_rule: 'Export rule',
  tariff: 'Tariff',
  tender: 'Call for tenders',
  subsidy: 'Subsidy programme',
  hearing: 'Hearing',
  inquiry: 'Inquiry',
  tax_audit: 'Tax audit',
  visa_decision: 'Visa decision',
  licence: 'Licence decision',
  app_ban: 'App ban',
  consultation: 'Public consultation',
  statement: 'Statement'
};
export const STATUS_NAME: Record<ActStatus, string> = {
  announced: 'Announced',
  in_force: 'In force',
  blocked: 'Blocked',
  withdrawn: 'Withdrawn',
  over: 'Closed'
};
