import type { Cents, Id, Ms } from './common';

/** A copyright notice and a trademark complaint are different forms with different tests. */
export type ClaimKind = 'copyright' | 'trademark';

export interface TakedownParty {
  /** Absent for the player. */
  actorId?: Id;
  name: string;
  email?: string;
  /** For whom they write, when it is not for themselves: a scanning agency, a law firm. */
  behalfOf?: string;
}

/** What 17 U.S.C. 512(c)(3) asks of a notice. Statements are the words that were used, empty when they are missing. */
export interface NoticeForm {
  /** What was copied. */
  work: string;
  workUrl?: string;
  /** Exact addresses, one per thing. */
  urls: string[];
  /** What is wrong with it, and what would put it right. */
  claim: string;
  remedy?: string;
  /** Only these files, instead of all of it. */
  files?: string[];
  name: string;
  email: string;
  phone: string;
  address: string;
  goodFaith: boolean;
  perjury: boolean;
  signature: string;
  behalfOf?: string;
  /** Trademark complaints only. */
  mark?: { name: string; registration: string; office: string; goods: string };
}

/** What 17 U.S.C. 512(g)(3) asks of a counter-notice. */
export interface CounterForm {
  /** What was removed and where it was. */
  urls: string[];
  reason: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  perjury: boolean;
  jurisdiction: boolean;
  signature: string;
}

/** Why somebody could think that one thing was made from another. Found by comparing, never invented. */
export interface Evidence {
  id: Id;
  at: Ms;
  /** What was found: address, platform and its title. */
  item: { platform: string; ref: string; url: string; title: string };
  /** Changes when the thing changes, so that the same version is looked at once. */
  version: string;
  kind: 'files' | 'text' | 'post' | 'picture' | 'page' | 'work' | 'name' | 'licence';
  /** The original and whose it is. */
  source: { title: string; url: string; ownerId?: Id; ownerName: string };
  /** Part of the smaller of the two that is the same, 0..1. */
  share: number;
  /** One or two sentences of facts. */
  facts: string;
  licence?: { name: string; broken: string[] };
}

export type TakedownStage =
  /** A letter between the two of them. No platform is involved yet. */
  | 'letter'
  /** The platform has it and has not read it yet. */
  | 'received'
  /** Came back to the claimant with what is missing, or with a question. */
  | 'returned'
  /** The uploader has a business day or so to change it before anything is disabled. */
  | 'notified'
  | 'removed'
  /** Went to the claimant; the material comes back at `backAt` unless they go to court. */
  | 'countered'
  /** The claimant showed a court action: it stays down until the court has decided. */
  | 'court'
  | 'restored'
  | 'refused'
  | 'withdrawn'
  /** The uploader changed or removed it, or has a licence now. */
  | 'settled'
  /** Nobody did anything any more. */
  | 'closed';

export interface TakedownEntry {
  id: Id;
  at: Ms;
  by: 'claimant' | 'uploader' | 'platform' | 'court';
  /** 'Notice received', 'Counter notice' */
  title: string;
  /** Markdown or plain text of what was written. */
  text?: string;
}

export interface TakedownCase {
  id: Id;
  /** What the platform calls it: 'LEGAL-481736251', 'GH-…' */
  number: string;
  kind: ClaimKind;
  /** Id of the platform in src/world/published.ts. */
  platform: string;
  material: {
    ref: string;
    url: string;
    title: string;
    kind: string;
    shows: string;
    /** What it was made of when the notice came. Different later: the uploader changed it. */
    version?: string;
  };
  claimant: TakedownParty;
  uploader: TakedownParty;
  /** What the player is in it. Absent when two others argue. `host`: a company of theirs has to decide. */
  playerIs?: 'claimant' | 'uploader' | 'host';
  /** The company of the player that has to decide. */
  hostId?: Id;
  stage: TakedownStage;
  openedAt: Ms;
  notice?: NoticeForm;
  counter?: CounterForm;
  evidenceId?: Id;
  /** What the notice or counter-notice still needs, in words. */
  missing?: string[];
  /** Until then the uploader can change it, or the claimant can complete it. */
  dueAt?: Ms;
  removedAt?: Ms;
  counteredAt?: Ms;
  /** Between 10 and 14 business days after the counter-notice. */
  backAt?: Ms;
  endedAt?: Ms;
  /** What the claimant wants for a licence. */
  feeCents?: Cents;
  agreementId?: Id;
  lawCaseId?: Id;
  /** The claimant swore to something that was not so, and knew or should have known. */
  baseless?: boolean;
  /** Mail conversation the platform uses for it. */
  threadId?: Id;
  /** Where the notice can be read by everybody. */
  publicUrl?: string;
  /** Number on lumendatabase.org. */
  lumenId?: number;
  entries: TakedownEntry[];
}

export interface TakedownsService {
  cases(filter?: { platform?: string; playerIs?: TakedownCase['playerIs']; open?: boolean }): TakedownCase[];
  case(id: Id): TakedownCase | undefined;
  /** What was found out about something the player published, by ref or address. */
  evidence(refOrUrl?: string): Evidence[];
  /**
   * Sends a notice to the platform that hosts the first address. `by` absent: the player. It is read like any other, so
   * `ok` only means that it arrived.
   */
  notify(input: {
    platform: string;
    kind?: ClaimKind;
    form: NoticeForm;
    byId?: Id;
    evidenceId?: Id;
    at?: Ms;
  }): { ok: true; case: TakedownCase } | { ok: false; missing: string[] };
  /** The player answers a notice. */
  counter(caseId: Id, form: CounterForm): { ok: true } | { ok: false; missing: string[] };
  /** The one who complained takes it back. */
  withdraw(caseId: Id, why?: string): boolean;
}

declare module '@/kernel/services' {
  interface Services {
    takedowns: TakedownsService;
  }
}

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** A copyright or trademark case moved: a notice arrived, something was removed, countered, put back. */
    'takedown.changed': { case: TakedownCase; from?: TakedownStage };
  }
}
