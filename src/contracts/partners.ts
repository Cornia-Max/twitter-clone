import type { Cents, Id, Ms } from './common';
import type { PaySource } from './money';

/** Somebody the player could work together with, as the search shows them. */
export interface PartnerHit {
  key: string;
  name: string;
  /** What tells them apart from others of that name: '@deepseek_ai, 1.1M followers', 'Bakery, Hope Road'. */
  detail: string;
  imageUrl?: string;
  /** A person or business that exists only here, made from the player's description. */
  invented?: boolean;
  /** Why they cannot be asked: real private people are only mirrored. */
  blocked?: string;
  /** Looks them up properly. Null when nothing reliable was found. */
  pick(): Promise<Id | null>;
}

export type WayId = 'email' | 'x' | 'sms' | 'call' | 'visit';
/** One way to reach them that really exists. */
export interface PartnerWay {
  id: WayId;
  label: string;
  /** The address, number or place. */
  detail: string;
  /** Why it cannot be used right now. */
  blocked?: string;
}

export interface PartnerDuty {
  text: string;
  dueAt?: Ms;
  late: boolean;
}

/** One line of the list. */
export interface PartnerRow {
  actorId: Id;
  name: string;
  avatarUrl?: string;
  /** Nobody of that name exists outside this world. */
  fictional: boolean;
  companyId?: Id;
  state: 'now' | 'talks' | 'ended';
  /** Where it stands: 'sign' waits for the player's signature, 'answered' for the player's answer, 'waiting' for theirs,
   * 'unsaid' for the call or the visit the player set out for. */
  stage: 'partner' | 'sign' | 'answered' | 'waiting' | 'unsaid' | 'drafting' | 'sent' | 'no' | 'over';
  by: 'player' | 'them';
  /** First word, or signature. */
  since: Ms;
  lastAt: Ms;
  /** What was said last. */
  last?: { from: 'player' | 'actor'; text: string };
  idea?: string;
  why?: string;
  theyOwe?: PartnerDuty;
  youOwe?: PartnerDuty;
  /** Newest first. */
  agreementIds: Id[];
}

/** Working together with anybody: finding them, asking them, and what became of it. */
export interface PartnersDesk {
  find(query: string): Promise<PartnerHit[]>;
  /** How they can be reached, the usual way first. */
  ways(actorId: Id): PartnerWay[];
  /** Sends the player's own words through a real app. For a call or a visit it prepares them and goes there. */
  propose(input: {
    actorId: Id;
    way: WayId;
    text: string;
    subject?: string;
    companyId?: Id;
  }): Promise<{ ok: boolean; message?: string }>;
  /** Money for them before anything is agreed: a deposit, the first week. They see that it arrived and go on from there. */
  sendMoney(
    actorId: Id,
    amountCents: Cents,
    source: PaySource
  ): { ok: true } | { ok: false; message: string };
  /** Walks in on them, about what they are already talking about. */
  visit(actorId: Id): void;
  /** Opens the conversation where it is going on. */
  openChat(actorId: Id): void;
  /** The player lets it go. They hear nothing of it. */
  letGo(actorId: Id): void;
  /** The player ends what was agreed by handshake. */
  endHandshake(agreementId: Id): void;
  rows(): PartnerRow[];
}
