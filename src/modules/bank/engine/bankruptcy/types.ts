import type { Cents, Id, Ms } from '@/contracts/common';

export type Debtor = 'person' | 'company';
export type Chapter = 7 | 11;

export type CreditorKind = 'card' | 'overdraft' | 'loan' | 'debt' | 'claim' | 'judgment' | 'tax' | 'bill';
export interface Creditor {
  id: Id;
  name: string;
  actorId?: Id;
  kind: CreditorKind;
  /** Account, debt, agreement or tax year it comes from. */
  ref: string;
  basis: string;
  cents: Cents;
  /** 'secured' has collateral behind it, 'priority' comes first by law. */
  rank: 'secured' | 'priority' | 'unsecured';
  receivedCents: Cents;
}

export interface Asset {
  id: Id;
  /** `thing`: something they own that no account shows, as the trustee found out about it. */
  kind: 'cash' | 'shares' | 'company' | 'thing';
  name: string;
  cents: Cents;
  /** Protected by law: nobody can take it. */
  exemptCents: Cents;
  ref: string;
}

/** Everything the forms ask for, read from the world and not from what the debtor claims. */
export interface Schedules {
  assets: Asset[];
  creditors: Creditor[];
  /** Per month, average of the last six. */
  incomeCents: Cents;
  expensesCents: Cents;
}

export type Stage =
  /** Filed, waiting for the meeting of creditors. */
  | 'filed'
  /** Chapter 7: the trustee sells and pays out. */
  | 'liquidation'
  /** Chapter 11: running the business under the court until there is a plan. */
  | 'plan'
  | 'voting'
  /** A plan is in force and being paid. */
  | 'confirmed'
  | 'discharged'
  | 'completed'
  | 'dismissed'
  | 'closed';

export interface DocketEntry {
  number: number;
  at: Ms;
  title: string;
  text?: string;
}

export interface Plan {
  submittedAt: Ms;
  /** Part of the unsecured claims that is paid, 0..100. */
  percent: number;
  months: number;
  /** How the business becomes able to pay. */
  text: string;
  monthlyCents: Cents;
}
export interface Vote {
  creditorId: Id;
  name: string;
  cents: Cents;
  accepts: boolean;
  reason: string;
}

export interface Attorney {
  id: Id;
  actorId: Id;
  name: string;
  firm: string;
  city: string;
  /** Flat fee for chapter 7, retainer for chapter 11. */
  feeCents: Record<Chapter, Cents>;
  about: string;
}

export interface BankruptcyCase {
  id: Id;
  debtor: Debtor;
  companyId?: Id;
  /** Legal name on the caption. */
  name: string;
  chapter: Chapter;
  court: string;
  courtId: string;
  number: string;
  judge: string;
  trusteeId: Id;
  trustee: string;
  attorney?: Attorney;
  reason: string;
  filedAt: Ms;
  stage: Stage;
  schedules: Schedules;
  meetingAt: Ms;
  /** Held, continued (once) or missed. */
  meetings: number;
  meetingHeldAt?: Ms;
  visitId?: Id;
  /** Money in the hands of the trustee. */
  estateCents: Cents;
  plans: number;
  plan?: Plan;
  votes: Vote[];
  paidMonths: number;
  missedMonths: number;
  confirmedAt?: Ms;
  /** An objection to the discharge that the trustee raised at the meeting. */
  objection?: string;
  nextAt: Ms;
  closedAt?: Ms;
  docket: DocketEntry[];
}

export interface Petition {
  debtor: Debtor;
  chapter: Chapter;
  reason: string;
  attorneyId?: Id;
  counseling?: { startedAt: Ms; certificate?: string };
  /** Asks the court to do without its fee. */
  waiveFee?: boolean;
}
