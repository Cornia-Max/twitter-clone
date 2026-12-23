import type { Cents, Id, Ms } from './common';
import type { PaySource } from './money';

export type Side = 'plaintiff' | 'defendant';

export interface CaseParty {
  /** Absent for the player. */
  actorId?: Id;
  /** 'Acme AI, Inc.' */
  name: string;
  counsel?: { firm: string; lawyer: string; actorId?: Id };
}

export type EntryKind =
  | 'letter'
  | 'complaint'
  | 'summons'
  | 'service'
  | 'answer'
  | 'motion'
  | 'response'
  | 'documents'
  | 'offer'
  | 'notice'
  | 'order'
  | 'minutes'
  | 'judgment'
  | 'appeal'
  | 'payment';

export interface CaseEntry {
  id: Id;
  at: Ms;
  title: string;
  /** Markdown of the document that was filed or served. */
  text?: string;
  by: 'plaintiff' | 'defendant' | 'court';
  kind: EntryKind;
  /** Number on the docket. Letters between the parties are not filed and have none. */
  number?: number;
  /** What came with it: file names. */
  exhibits?: string[];
  /** For minutes: what was said in the courtroom, for whoever was there. */
  heard?: string;
}

/** Something one side has to do by a date. Silence has the consequence the law gives it. */
export interface Deadline {
  id: Id;
  kind: 'demand' | 'answer' | 'response' | 'documents' | 'payment' | 'order' | 'appeal';
  side: Side;
  /** 'Answer the complaint' */
  what: string;
  dueAt: Ms;
  setAt: Ms;
  metAt?: Ms;
  /** It passed and what follows has happened. */
  missedAt?: Ms;
  /** The entry it is about: a motion, a request for documents, an order. */
  entryId?: Id;
}

/** Money or terms that would end the dispute. */
export interface SettlementOffer {
  id: Id;
  by: Side;
  /** Paid by the defendant to the plaintiff. */
  amountCents: Cents;
  terms: string;
  at: Ms;
  status: 'open' | 'accepted' | 'refused' | 'withdrawn' | 'lapsed';
  /** The settlement contract in DocuSign. */
  agreementId?: Id;
}

/** Something a court ordered besides money, and what it touches in this world. */
export interface CourtOrder {
  id: Id;
  /** 'Remove the dataset from Hugging Face.' */
  text: string;
  /** Who has to do it. */
  side: Side;
  touches?: {
    kind: 'repo' | 'post' | 'website' | 'name' | 'sale' | 'accounts';
    /** Repository id, post id, host, new name, company. */
    ref: string;
  };
  by: Ms;
  doneAt?: Ms;
  /** How it was done: by the party, by the platform, by force. */
  how?: string;
}

export interface Judgment {
  at: Ms;
  /** Who prevailed. */
  winner: Side;
  amountCents: Cents;
  costsCents: Cents;
  reasons: string;
  byDefault: boolean;
  payBy: Ms;
  paidCents: Cents;
  /** Nobody may enforce it until then. */
  stayedUntil?: Ms;
  /** How often a levy was tried. */
  levies: number;
  /** What a criminal court decided, as it is said in one line. */
  sentence?: string;
}

/** Something somebody has to go and do, or keep to, by order of a criminal court. */
export interface Duty {
  kind: 'service' | 'probation' | 'suspended' | 'bail';
  /** Hours, meetings, or the days of prison that wait. */
  total: number;
  done: number;
  missed: number;
  until: Ms;
  /** The next appointment. */
  visitId?: Id;
  over?: 'done' | 'broken';
}

/** A dispute before a court or an authority. Broken contracts have their own `Claim` (agreements.ts) until they are sued. */
export interface LegalCase {
  id: Id;
  /** 'N.D. Cal. 3:26-cv-08114'. Empty while nothing is filed. */
  docket: string;
  /** 'United States District Court, Northern District of California' */
  court: string;
  /** Key of the court, for its website and rules (src/modules/law). */
  courtId: string;
  /** Host of the public record: 'ecf.cand.uscourts.gov'. Absent where there is none (arbitration, authorities). */
  host?: string;
  /** How it proceeds. Small claims have no paperwork, urgent matters are heard within days, arbitration is private. */
  track: 'ordinary' | 'small' | 'urgent' | 'arbitration' | 'authority';
  kind: 'civil' | 'small_claims' | 'class_action' | 'employment' | 'ip' | 'regulatory' | 'criminal';
  /** 'Okafor v. Acme AI, Inc.' */
  title: string;
  plaintiff: CaseParty;
  defendant: CaseParty;
  playerIs: Side;
  /** Who can say in court what they saw. */
  witnessIds?: Id[];
  /** What the accused is out on until the hearing. */
  bail?: string;
  /** What they owe if they do not come. */
  bailCents?: Cents;
  /** What they have to do by order of a criminal court, and how far they are. */
  duty?: Duty;
  /** The player's company when it is the party. */
  companyId?: Id;
  /** Legal ground in plain words: 'copyright infringement', 'unpaid wages'. */
  cause: string;
  /** What really happened in this world, from the journal. Never invented. */
  facts: string;
  demandCents: Cents;
  /** What is wanted besides money, in the claimant's words. */
  relief?: string;
  stage: 'demand' | 'filed' | 'answered' | 'discovery' | 'hearing' | 'judgment' | 'appeal' | 'closed';
  openedAt: Ms;
  filedAt?: Ms;
  servedAt?: Ms;
  /** What the player has to do next, and by when; silence loses. */
  next?: { what: string; dueAt: Ms };
  hearingAt?: Ms;
  hearing?: { visitId?: Id; mode: 'person' | 'video' | 'papers'; counselAttends?: boolean };
  judge?: { name: string; initials: string; actorId?: Id };
  deadlines: Deadline[];
  offers: SettlementOffer[];
  orders: CourtOrder[];
  judgment?: Judgment;
  outcome?: {
    /** As the player lived it. */
    result: 'won' | 'lost' | 'settled' | 'dismissed' | 'default';
    amountCents: Cents;
    /** What else was ordered: take something down, change a name, stop shipping. */
    orders: string[];
    at: Ms;
  };
  agreementId?: Id;
  entries: CaseEntry[];
}

export type NewCase = Pick<LegalCase, 'cause' | 'facts' | 'demandCents' | 'playerIs' | 'companyId'> & {
  kind: LegalCase['kind'];
  /** Who is on the other side. */
  actorId: Id;
  agreementId?: Id;
  relief?: string;
  /** Skip the demand letter. */
  immediately?: boolean;
  /** Asks the court to stop something within days. */
  urgent?: boolean;
  at?: Ms;
  /** Criminal charges: the day in court, what the accused is out on, who saw it, and the papers of the police. */
  hearingAt?: Ms;
  bail?: string;
  bailCents?: Cents;
  witnessIds?: Id[];
  papers?: { title: string; text: string }[];
};

/** Somebody who defends people accused of a crime. */
export interface Defender {
  id: Id;
  name: string;
  firm: string;
  title: string;
  /** What people know about them, in one or two sentences. */
  known: string;
  hourlyCents: Cents;
  /** Paid before they do anything. */
  retainerCents: Cents;
  years: number;
  /** Of ten cases like this one, how many ended better than they looked. */
  good: number;
  /** Until they are at the station. */
  comesIn: Ms;
}

/** Something that really happened and that somebody could go to court or to an authority about. */
export interface Grievance {
  /** Stays the same while it exists: a journal entry, a contract, a bill. */
  id: Id;
  text: string;
  at: Ms;
  agreementId?: Id;
  /** Money that is really missing, when it is about money. */
  amountCents?: Cents;
}

export interface LawService {
  cases(): LegalCase[];
  /** Starts with a letter from a lawyer unless told otherwise, and then takes its course. */
  open(input: NewCase): LegalCase;
  /** What somebody could really hold against the player, newest first. Empty for nearly everybody. */
  grievances(actorId: Id): Grievance[];
  /**
   * Somebody tells an authority of the player's country about something. It reads it when it gets to it and decides for
   * itself. `authority` is a name or domain; without it the one in charge is chosen by `about`.
   */
  complain(input: {
    byId?: Id;
    about: string;
    authority?: string;
    /** Of another country, when it is that one's business. Nothing happens where no authority is known. */
    country?: string;
  }): void;
  /** Who can be called to a police station where the player is: from free to very expensive. */
  defenders?(): Defender[];
  /** Hires one of them. Without a case yet they stand by the player until there is one. */
  retain?(
    lawyerId: Id,
    input: { source: PaySource | null; about: string; caseId?: Id }
  ): { ok: true } | { ok: false; message: string };
  /** Who defends the player at the moment, and how well: for whoever plays them. */
  defence?(caseId?: Id): { id: Id; name: string; how: string } | undefined;
  /** The court hears a case on another day. Undefined when there is nothing left to hear. */
  adjourn?(caseId: Id, at: Ms, why: string): Ms | undefined;
  /** What somebody already is to the player in a legal matter: their lawyer, the other side's, the judge. */
  roleOf?(actorId: Id): string | undefined;
  /** An office people complain to and that can open a file; nobody is its customer. */
  hearsComplaints?(actorId: Id): boolean;
  /** The court where this person or company would sue the player, for whoever thinks about it. */
  venueFor?(actorId: Id, kind: LegalCase['kind'], demandCents: Cents): string;
}
