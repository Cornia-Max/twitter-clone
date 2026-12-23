import type { Ability, TranscriptLine } from './actors';
import type { Cents, Id, Ms } from './common';
import type { PartnersDesk } from './partners';

/** How code can tell that a duty was done. */
export type ObligationCheck =
  /** The obliged side publishes a post on X that mentions one of these words or handles. */
  | { kind: 'x_post'; mentions: string[] }
  /** Money. Recurring or in instalments with `everyMs` and `times`. */
  | { kind: 'payment'; amountCents: Cents }
  /** Prepaid credits at a provider ('runpod', 'anthropic'…), paid for by the obliged side. */
  | { kind: 'credits'; provider: string; amountCents: Cents }
  /** Graphics cards and accelerators, delivered to the other side's door. */
  | { kind: 'hardware'; skuId: string; quantity: number }
  /** GPUs kept for the other side in the console of a cloud, for so many days at `hourlyCents` per GPU (0: free). */
  | {
      kind: 'compute';
      provider: string;
      skuId: string;
      gpuCount: number;
      hourlyCents: number;
      days: number;
    }
  | { kind: 'hub_repo'; name?: string }
  /** Something on the obliged side's website: a partner's logo, a link, a notice. The other side's web team really does it. */
  | { kind: 'website'; host: string; what: string }
  /** Puts the other side in touch with somebody new. */
  | { kind: 'introduction'; who: string }
  /** Hands over a part (0..1) of the obliged side's company. */
  | { kind: 'shares'; share: number }
  /** A standing promise not to do something while the agreement runs. Never "done"; broken when it happens. */
  | { kind: 'exclusivity'; what: string }
  | { kind: 'report' };

/** One thing a side has to do under a contract. */
export interface Obligation {
  id: Id;
  by: 'player' | 'counterparty';
  /** Checkable, in plain words: 'Publish one post about the product before 5 January'. */
  text: string;
  dueAt?: Ms;
  /** Counted from the signature: sets `dueAt` when the agreement is signed. */
  dueInMs?: Ms;
  /** Not due before another duty was done: `dueAt` is set when that happens. */
  after?: { id: Id; ms: Ms };
  /** Comes back after it was met: monthly payments, weekly reports. */
  everyMs?: Ms;
  /** How often it falls due in all. Without it a recurring duty runs until the agreement ends. */
  times?: number;
  /** How often it was done. */
  done?: number;
  metAt?: Ms;
  /** The player demanded it formally; after that they may end the agreement and claim damages. */
  cureBy?: Ms;
  /** What proves it: 'post:<id>', a web address, a transaction. */
  evidence?: string;
  status: 'open' | 'met' | 'missed' | 'waived';
  /** Without it the other side judges what the player reports. */
  check?: ObligationCheck;
}

/** What a broken contract costs, from the demand letter to the levy. */
export interface Claim {
  amountCents: Cents;
  reason: string;
  /** Pay by then or be sued. */
  dueAt: Ms;
  /** What the creditor would accept instead, when they offered a settlement. */
  settleForCents?: Cents;
  hearingAt?: Ms;
  /** levied: a judgment was entered and the money was taken from the debtor's accounts. */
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
  /** Who put it on the table. Default: the counterparty. */
  sentBy?: 'player' | 'counterparty';
  /** The note in the mail that came with it. */
  message?: string;
  /** Signed for this company; otherwise personally. */
  companyId?: Id;
  /** The whole contract as Markdown: what the player reads before signing. */
  text: string;
  obligations: Obligation[];
  /** What it is worth to the player over its life. */
  valueCents?: Cents;
  /** Agreed damages if the player breaks it. */
  penaltyCents?: Cents;
  /** Agreed damages if the other side breaks it. */
  counterPenaltyCents?: Cents;
  /** Time to put a missed obligation right after the notice. Default 5 days. */
  cureMs?: Ms;
  /** Either side may end it without a reason with this much notice. Without it only for cause. */
  noticeMs?: Ms;
  /** Neither side may talk about it. */
  confidential?: boolean;
  /** Shaken on or agreed in messages, without a document: the same duties, but no envelope and no lawyers' letters. */
  handshake?: boolean;
  /** Module that made the deal and reacts to `agreement.changed`. */
  owner: string;
  ref?: Id;
  /** The version this one replaces, once it is signed. */
  previousId?: Id;
  status:
    'offered' | 'signed' | 'completed' | 'declined' | 'expired' | 'withdrawn' | 'terminated' | 'breached';
  offeredAt: Ms;
  expiresAt?: Ms;
  signedAt?: Ms;
  signedName?: string;
  /** Length of the term, counted from the signature: sets `endsAt` when it is signed. */
  termMs?: Ms;
  /** Runs out by itself then. */
  endsAt?: Ms;
  endedAt?: Ms;
  /** Somebody gave notice: it ends early, at `endsAt`. */
  noticeBy?: 'player' | 'counterparty';
  /** Set when `status` is 'breached'. Default: the player. */
  brokenBy?: 'player' | 'counterparty';
  /** What the other side demands from the player. */
  claim?: Claim;
  /** What the player demands from the other side: refund and damages. */
  owed?: Claim;
  /** Money that changed hands under it so far. */
  paid?: { byPlayer: Cents; byCounterparty: Cents };
  /** What happened, oldest first. */
  log: { at: Ms; text: string }[];
}

export type AgreementEvent =
  | 'offered'
  | 'signed'
  | 'declined'
  | 'expired'
  | 'withdrawn'
  | 'met'
  | 'missed'
  | 'waived'
  | 'extended'
  /** Evidence disappeared (a post deleted, a logo taken down): the duty is open again. */
  | 'reopened'
  /** The player demanded that the other side does its part, or somebody gave notice to end it. */
  | 'notice'
  /** Look at `brokenBy`: the player, or the other side, which then owes the player (`owed`). */
  | 'breached'
  /** The other side took the player to court. */
  | 'sued'
  /** The player took the other side to court over `owed`. */
  | 'suing'
  | 'settlement'
  | 'claim_closed'
  | 'owed_closed'
  | 'completed'
  | 'terminated';

/** Turns an understanding between people into a contract, watches it and settles it. */
export interface DealsService {
  /**
   * For any conversation that can turn into business (mail, chat, a table in a restaurant): lets the other side send a
   * contract once terms are really agreed. It is drafted from what was said, arrives through DocuSign, and only promises
   * what this world can deliver: money, cloud credits, hardware, a public mention, a change on their website, an
   * introduction, shares. Everybody has a plainer version of it as a power (src/world/powers.ts) in any conversation; this
   * one knows the transcript and replaces it.
   */
  contractAbility(input: {
    actorId: Id;
    email?: string;
    /** When the player acts for a company. */
    companyId?: Id;
    transcript: TranscriptLine[];
  }): Ability;
  /** Puts credits at a cloud or a lab on the player's balance there, or keeps them until the first login. Says what was done. */
  grantCredits(input: {
    provider: string;
    amountCents: Cents;
    from: { name: string; email: string; actorId?: Id };
    why: string;
    at: Ms;
    provenance?: 'simulated';
  }): string;
  /** The name of the provider when credits there have to wait, because the player never signed in to it. */
  creditsWaitAt(provider: string): string | undefined;
  partners: PartnersDesk;
}
