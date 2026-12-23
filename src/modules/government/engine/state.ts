import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { ORGS } from '@/world/orgs';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { RuleOn } from '@/contracts/government';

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

/** What it changes while it is in force. Plus is a burden, minus a relief. */
export interface ActEffect {
  on: RuleOn | 'revenue' | 'growth';
  percent: number;
  doneAt?: Ms;
}

/** What the companies concerned have to do, and by when. */
export interface Duty {
  what: string;
  dueAt: Ms;
  /** What it costs not to. */
  fineCents: Cents;
  doneAt?: Ms;
  missedAt?: Ms;
}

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
  /** From the first days of governments here, when there was one at most. Read through `effectsOf`. */
  effect?: ActEffect;
  effects?: ActEffect[];
  /** Companies of the player that feel it, and how much of what. */
  felt?: { companyId: Id; on: 'costs' | 'reputation'; by: number }[];
  duty?: Duty;
  /** What is expected to happen next. */
  next?: { at: Ms; what: string };
  /** Money that can be given out: a tender, a subsidy. */
  budgetCents?: Cents;
  visitId?: Id;
  headlineId?: Id;
  history: { at: Ms; by: string; text: string }[];
  answers: Answer[];
}

export type Way = 'comment' | 'object' | 'apply' | 'support' | 'file';

export interface Answer {
  id: Id;
  at: Ms;
  way: Way;
  text: string;
  /** In whose name. Absent: the player's own, or from before one could choose. */
  as?: { companyId: Id; name: string };
  /** Nobody ever answered. One may write again. */
  lostAt?: Ms;
  reply?: { at: Ms; from: string; text: string; cents?: Cents };
}

/** Somebody who knows the corridors and is paid to speak for the player there. */
export interface Voice {
  id: Id;
  country: string;
  actorId: Id;
  name: string;
  monthlyCents: Cents;
  since: Ms;
  subscriptionId?: Id;
  endedAt?: Ms;
  /** For whom they speak, as it stands in the register. */
  client: string;
  /** What they were asked to bring up, and what came of it. */
  errands: { id: Id; at: Ms; text: string; report?: { at: Ms; text: string; with: string } }[];
}

export interface Gift {
  id: Id;
  at: Ms;
  country: string;
  to: string;
  cents: Cents;
  by: string;
}

export const government = createSlice(
  'government',
  () => ({
    acts: [] as Act[],
    /** When a government last looked at the world, and what for: nobody is asked twice about the same news. */
    lookedAt: 0 as Ms,
    /** Who speaks for the player in a capital. */
    voices: [] as Voice[],
    /** Money given to parties, as the public register shows it. */
    gifts: [] as Gift[]
  }),
  {
    compact: (s) => ({
      ...s,
      acts: s.acts.slice(0, 80),
      ...(s.gifts && { gifts: s.gifts.slice(-60) }),
      ...(s.voices && { voices: s.voices.slice(-20) })
    })
  }
);

export const effectsOf = (act: Act): ActEffect[] => act.effects ?? (act.effect ? [act.effect] : []);
export const isOver = ({ status }: Act): boolean => status === 'withdrawn' || status === 'over';
/** Nothing can be handed in any more: it is over, or its last day has passed and nobody has closed the file yet. */
export const isClosed = (act: Act): boolean => isOver(act) || (!!act.endsAt && act.endsAt < clock.now());
/** It only collects what others hand in: nothing about it can be decided before its last day. */
export const collects = (act: Pick<Act, 'kind' | 'concerns' | 'endsAt'>): boolean =>
  ['consultation', 'tender'].includes(act.kind) && act.concerns !== 'other' && !!act.endsAt;
/** Letters somebody still has on the desk. */
export const unanswered = (act: Act): Answer[] =>
  act.answers.filter(({ reply, lostAt }) => !reply && !lostAt);

export const actById = (id: Id): Act | undefined => government.get().acts.find((act) => act.id === id);
export function editAct(id: Id, change: (act: Act) => void): void {
  government.set((s) => {
    const act = s.acts.find((one) => one.id === id);
    if (act) change(act);
  });
}

/** No real government has this ending, so nobody can take a page of it for one of theirs. */
export const HOST = 'acts.governments.sim';
/** The number of the file stands on the file. In a sentence it says nothing, and as a headline it becomes a topic. */
export const unnumbered = (text: string): string =>
  text
    .replace(/\s*[([]?(?:\bNo\.?\s*)?\bSIM-[A-Z]{2}-\d{4}-\d+\b[)\]]?/g, '')
    .replace(/^[\s:,–-]+|\s+$/g, '')
    .replace(/\s+([,.;:])/g, '$1');

/** Whose post box a letter of that government comes from. */
export const boxOf = (country: string): string | undefined =>
  ORGS.find((org) => org.sector === 'government' && org.country === country)?.domain;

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
const STATUS_NAME: Record<ActStatus, string> = {
  announced: 'Announced',
  in_force: 'In force',
  blocked: 'Blocked',
  withdrawn: 'Withdrawn',
  over: 'Closed'
};
export const statusName = (act: Act): string =>
  act.status === 'in_force' && collects(act) ? 'Open' : STATUS_NAME[act.status];
