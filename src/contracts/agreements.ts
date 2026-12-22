import type { Ability, TranscriptLine } from './actors';
import type { Cents, Id, Ms } from './common';

/** One thing a side has to do under a contract. */
export interface Obligation {
  id: Id;
  by: 'player' | 'counterparty';
  /** Checkable, in plain words: 'Publish one post about the product before 5 January'. */
  text: string;
  dueAt?: Ms;
  /** Comes back after it was met: monthly payments, weekly reports. */
  everyMs?: Ms;
  status: 'open' | 'met' | 'missed' | 'waived';
  /** How code can tell that it was done. Without it the other side judges what the player reports. */
  check?:
    | { kind: 'x_post'; mentions: string[] }
    | { kind: 'payment'; amountCents: Cents }
    | { kind: 'credits'; provider: string; amountCents: Cents }
    | { kind: 'hardware'; skuId: string; quantity: number }
    | { kind: 'hub_repo'; name?: string }
    /** Something on the obliged side's website: a partner's logo, a link, a notice. The other side's web team really does it. */
    | { kind: 'website'; host: string; what: string }
    | { kind: 'report' };
}

/** What a broken contract costs, from the demand letter to the levy. */
export interface Claim {
  amountCents: Cents;
  reason: string;
  /** Pay by then or be sued. */
  dueAt: Ms;
  hearingAt?: Ms;
  /** levied: a judgment was entered and the money was taken from the player's accounts. */
  status: 'open' | 'sued' | 'paid' | 'settled' | 'dismissed' | 'levied';
}

export type AgreementKind =
  | 'service'
  | 'partnership'
  | 'acquisition'
  | 'sponsorship'
  | 'investment'
  | 'employment'
  | 'lease'
  | 'loan'
  | 'supply'
  | 'grant'
  | 'settlement'
  | 'nda'
  | 'other';

/** A contract between the player and someone else. Written by the module that made the deal, signed in the DocuSign app. */
export interface Agreement {
  id: Id;
  kind: AgreementKind;
  title: string;
  /** Actor on the other side. */
  counterpartyId: Id;
  counterpartyName: string;
  /** Where their letters come from. */
  counterpartyEmail?: string;
  /** Signed for this company; otherwise personally. */
  companyId?: Id;
  /** The whole contract as Markdown: what the player reads before signing. */
  text: string;
  obligations: Obligation[];
  /** What it is worth to the player over its life. */
  valueCents?: Cents;
  /** Agreed damages if the player breaks it. */
  penaltyCents?: Cents;
  /** Time to put a missed obligation right after the notice. Default 5 days. */
  cureMs?: Ms;
  /** Module that made the deal and reacts to `agreement.changed`. */
  owner: string;
  ref?: Id;
  status: 'offered' | 'signed' | 'completed' | 'declined' | 'expired' | 'terminated' | 'breached';
  offeredAt: Ms;
  expiresAt?: Ms;
  signedAt?: Ms;
  signedName?: string;
  /** Runs out by itself then. */
  endsAt?: Ms;
  endedAt?: Ms;
  claim?: Claim;
  /** What happened, oldest first. */
  log: { at: Ms; text: string }[];
}

export type AgreementEvent =
  | 'offered'
  | 'signed'
  | 'declined'
  | 'expired'
  | 'met'
  | 'missed'
  | 'breached'
  | 'sued'
  | 'claim_closed'
  | 'completed'
  | 'terminated';

/** Turns an understanding between people into a contract, watches it and settles it. */
export interface DealsService {
  /**
   * For any conversation that can turn into business (mail, chat, a table in a restaurant): lets the other side send a
   * contract once terms are really agreed. It is drafted from what was said, arrives through DocuSign, and only promises
   * what this world can deliver: money, cloud credits, hardware, a public mention, a change on their website, an
   * introduction, shares.
   */
  contractAbility(input: {
    actorId: Id;
    email?: string;
    /** When the player acts for a company. */
    companyId?: Id;
    transcript: TranscriptLine[];
  }): Ability;
}
