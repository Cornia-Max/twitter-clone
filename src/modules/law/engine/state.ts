import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';
import type { Court } from './courts';

/** A lawyer the player can meet. How good and how honest they are shows only in what they do. */
export interface Lawyer {
  /** Their actor. */
  id: Id;
  firmId: Id;
  name: string;
  title: string;
  /** Fields of work, in their own words. */
  practice: string[];
  hourlyCents: Cents;
  retainerCents: Cents;
  /** 0..1, never shown. */
  skill: number;
  honesty: number;
  diligence: number;
  admitted: number;
  licence: string;
  profile: string;
  reviews: Review[];
}

/** By a former client, invented like the lawyer. */
export interface Review {
  stars: number;
  text: string;
}

/** What a lawyer offers on a job the player posted. */
export interface Proposal {
  lawyerId: Id;
  at: Ms;
  text: string;
  retainerCents: Cents;
  /** Expected total, in their words an estimate. */
  estimateCents: Cents;
  contingency?: number;
  status: 'open' | 'accepted' | 'declined';
}

/** Whoever was asked alone may say no; that is an answer and nothing one could hire. */
export const saidNo = ({ retainerCents, estimateCents, contingency }: Proposal): boolean =>
  !retainerCents && !estimateCents && !contingency;

/** A job on UpCounsel. */
export interface Job {
  id: Id;
  at: Ms;
  about: string;
  field: string;
  caseId?: Id;
  companyId?: Id;
  /** Asked of one lawyer only. */
  lawyerId?: Id;
  proposals: Proposal[];
  closedAt?: Ms;
}

export interface Firm {
  /** Actor of the firm, an invented organisation. */
  id: Id;
  name: string;
  city: string;
  address: string;
  domain: string;
  founded: number;
  size: number;
  about: string;
}

export interface TimeEntry {
  at: Ms;
  what: string;
  hours: number;
  cents: Cents;
  billId?: Id;
}

export interface LawBill {
  id: Id;
  number: string;
  at: Ms;
  dueAt: Ms;
  kind: 'retainer' | 'invoice';
  amountCents: Cents;
  /** Taken from the money held in trust. */
  fromTrustCents: Cents;
  paidAt?: Ms;
  remindedAt?: Ms;
}

export interface ClientFile {
  name: string;
  url: string;
  mime?: string;
  sizeBytes?: number;
}

export interface MatterMessage {
  id: Id;
  at: Ms;
  from: 'player' | 'lawyer';
  text: string;
  /** Document that came with it. */
  documentId?: Id;
  files?: ClientFile[];
}

/** A paper of the matter: an engagement letter, a draft to approve, a copy of what was filed. */
export interface MatterDocument {
  id: Id;
  at: Ms;
  name: string;
  text: string;
  kind: 'engagement' | 'draft' | 'copy' | 'upload';
  /** For drafts: what is filed when the player agrees. */
  filing?: { type: FilingType; replyTo?: Id };
  dueAt?: Ms;
  status: 'waiting' | 'approved' | 'changes' | 'filed' | 'none';
  signedAt?: Ms;
  signedName?: string;
  url?: string;
  mime?: string;
  sizeBytes?: number;
}

export interface MatterTask {
  id: Id;
  at: Ms;
  what: string;
  dueAt?: Ms;
  doneAt?: Ms;
}

/** The player as a client. */
export interface Engagement {
  id: Id;
  lawyerId: Id;
  firmId: Id;
  /** 'Okafor v. Rivera', or what it is about when there is no case. */
  matter: string;
  number: string;
  caseId?: Id;
  about: string;
  companyId?: Id;
  hourlyCents: Cents;
  retainerCents: Cents;
  /** Paid only out of what is won, as a share. */
  contingency?: number;
  status: 'proposed' | 'active' | 'ended';
  at: Ms;
  endedAt?: Ms;
  endedWhy?: string;
  trustCents: Cents;
  time: TimeEntry[];
  bills: LawBill[];
  messages: MatterMessage[];
  documents: MatterDocument[];
  tasks: MatterTask[];
  readAt: Ms;
  /** Lets the lawyer file without asking. */
  freeHand?: boolean;
}

export type FilingType =
  'answer' | 'motion' | 'response' | 'documents' | 'request' | 'evidence' | 'appeal' | 'dismissal' | 'letter';

/** An authority's file about the player that is not a case yet: what reached it and when it looks at it. */
export interface Complaint {
  id: Id;
  at: Ms;
  authorityId: Id;
  byId?: Id;
  about: string;
  readAt?: Ms;
}

/** A court docket holds a lot of paper: old cases keep the headings, recent ones every word. */
const FULL_TEXT = 40;

export const law = createSlice(
  'law',
  () => ({
    cases: {} as Record<Id, LegalCase>,
    /** The courts of these cases, with the rules that applied when they were opened. */
    courts: {} as Record<string, Court>,
    lawyers: {} as Record<Id, Lawyer>,
    firms: {} as Record<Id, Firm>,
    engagements: {} as Record<Id, Engagement>,
    jobs: {} as Record<Id, Job>,
    complaints: [] as Complaint[],
    /** Journal entries, contracts and bills somebody already acted on: the same thing is not sued over twice. */
    used: {} as Record<string, Id>,
    /** The city whose lawyers are known: 'Kingston:JM'. */
    marketOf: null as string | null,
    /** The player's PACER account: charges by quarter, as the real one counts them. */
    pacer: { charges: [] as { at: Ms; what: string; pages: number; cents: Cents }[], paid: [] as string[] }
  }),
  {
    compact: (s) => {
      const all = Object.values(s.cases).sort((a, b) => b.openedAt - a.openedAt);
      if (all.length <= FULL_TEXT) return s;
      const old = new Set(
        all
          .slice(FULL_TEXT)
          .filter(({ stage }) => stage === 'closed')
          .map(({ id }) => id)
      );
      return {
        ...s,
        complaints: s.complaints.slice(-100),
        pacer: { ...s.pacer, charges: s.pacer.charges.slice(-300) },
        cases: Object.fromEntries(
          all.map((c) => [
            c.id,
            old.has(c.id)
              ? {
                  ...c,
                  entries: c.entries.map((e) => ({
                    ...e,
                    text: e.text?.slice(0, e.kind === 'judgment' ? 4000 : 400)
                  }))
                }
              : c
          ])
        )
      };
    }
  }
);

export const caseOf = (id: Id | undefined): LegalCase | undefined => (id ? law.get().cases[id] : undefined);
export const allCases = (): LegalCase[] =>
  Object.values(law.get().cases).sort((a, b) => b.openedAt - a.openedAt);
export const isOpen = (file: LegalCase): boolean => file.stage !== 'closed';

/** Everybody on the other side: the opponent and who speaks for them. */
export const casesAgainst = (actorId: Id): LegalCase[] =>
  allCases().filter(({ plaintiff, defendant }) =>
    [plaintiff, defendant].some((p) => p.actorId === actorId || p.counsel?.actorId === actorId)
  );

export const engagementFor = (caseId: Id): Engagement | undefined =>
  Object.values(law.get().engagements).find((e) => e.caseId === caseId && e.status === 'active');
export const engagementsWith = (lawyerId: Id): Engagement[] =>
  Object.values(law.get().engagements).filter((e) => e.lawyerId === lawyerId);

export function roleOf(actorId: Id): string | undefined {
  const mine = engagementsWith(actorId).find(({ status }) => status !== 'ended');
  if (mine) return `the player's lawyer in ${mine.matter}`;
  for (const file of Object.values(law.get().cases)) {
    if (file.stage === 'closed') continue;
    if (file.judge?.actorId === actorId) return `the judge in ${file.title}`;
    for (const side of [file.plaintiff, file.defendant])
      if (side.counsel?.actorId === actorId) return `counsel for ${side.name} in ${file.title}`;
  }
  return undefined;
}

/** Cases keep the court they were opened in, even when the player moves away. */
export const courtOf = (file: Pick<LegalCase, 'courtId'>): Court => law.get().courts[file.courtId];
