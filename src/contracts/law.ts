import type { Cents, Id, Ms } from './common';

export interface CaseParty {
  /** Absent for the player. */
  actorId?: Id;
  /** 'Acme AI, Inc.' */
  name: string;
  counsel?: { firm: string; lawyer: string; actorId?: Id };
}

export interface CaseEntry {
  at: Ms;
  title: string;
  /** Markdown of the document that was filed or served. */
  text?: string;
  by: 'plaintiff' | 'defendant' | 'court';
}

/** A dispute before a court or an authority. Broken contracts have their own `Claim` (agreements.ts) until they are sued. */
export interface LegalCase {
  id: Id;
  /** 'N.D. Cal. 3:26-cv-08114' */
  docket: string;
  court: string;
  kind: 'civil' | 'small_claims' | 'class_action' | 'employment' | 'ip' | 'regulatory';
  /** 'Okafor v. Acme AI, Inc.' */
  title: string;
  plaintiff: CaseParty;
  defendant: CaseParty;
  playerIs: 'plaintiff' | 'defendant';
  /** The player's company when it is the party. */
  companyId?: Id;
  /** Legal ground in plain words: 'copyright infringement', 'unpaid wages'. */
  cause: string;
  /** What really happened in this world, from the journal. Never invented. */
  facts: string;
  demandCents: Cents;
  stage: 'demand' | 'filed' | 'answered' | 'discovery' | 'hearing' | 'judgment' | 'appeal' | 'closed';
  /** What the player has to do next, and by when; silence loses. */
  next?: { what: string; dueAt: Ms };
  hearingAt?: Ms;
  outcome?: {
    result: 'won' | 'lost' | 'settled' | 'dismissed' | 'default';
    amountCents: Cents;
    /** What else was ordered: take something down, change a name, stop shipping. */
    orders: string[];
    at: Ms;
  };
  agreementId?: Id;
  entries: CaseEntry[];
}

export type NewCase = Pick<
  LegalCase,
  'kind' | 'cause' | 'facts' | 'demandCents' | 'playerIs' | 'companyId'
> & {
  /** Who is on the other side. */
  actorId: Id;
  agreementId?: Id;
  /** Skip the demand letter. */
  immediately?: boolean;
};

export interface LawService {
  cases(): LegalCase[];
  /** Starts with a letter from a lawyer unless told otherwise, and then takes its course. */
  open(input: NewCase): LegalCase;
}
