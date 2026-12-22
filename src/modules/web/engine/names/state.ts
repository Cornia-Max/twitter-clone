import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

/** What somebody who holds a name privately thinks of it. Worked out once, and the same tomorrow. */
export interface Holder {
  actorId: Id;
  /** Who holds it and what for, for the prompts of whoever plays them. */
  view: string;
  /** Null: for no money in the world. */
  floorCents: Cents | null;
  hopeCents: Cents;
  /** 0..1: how likely they do what they signed. */
  reliable: number;
}

export interface TalkLine {
  id: Id;
  /** 'broker': notes of the platform, in its fixed wording. */
  from: 'me' | 'owner' | 'broker';
  text: string;
  at: Ms;
  /** The figure that came with it. */
  cents?: Cents;
}

export type TalkStage =
  /** With the owner, who has not said anything yet. */
  | 'sent'
  | 'open'
  /** A price both agreed to; the buyer has to pay it into escrow until `payBy`. */
  | 'agreed'
  /** Paid. The seller hands the name over. */
  | 'paid'
  | 'done'
  | 'declined'
  | 'silent'
  | 'withdrawn'
  /** Not paid in time, or not handed over: the money is back. */
  | 'failed';

/** One negotiation about one name, over the broker. */
export interface Talk {
  id: Id;
  name: string;
  openedAt: Ms;
  stage: TalkStage;
  lines: TalkLine[];
  readAt: Ms;
  /** What the buyer offers right now. */
  offerCents: Cents;
  offeredAt: Ms;
  /** What the owner asks right now. */
  askCents?: Cents;
  askUntil?: Ms;
  agreedCents?: Cents;
  payBy?: Ms;
  /** Where the invitation of the broker went out from. */
  source: PaySource;
  /** How often the owner has come back to it without having been written to. */
  returns: number;
}

/** A name that was paid for and is on its way to the player. */
export interface Move {
  id: Id;
  name: string;
  /** 'Afternic', 'DomainAgents', 'Namecheap Market' */
  via: string;
  cents: Cents;
  txnId?: Id;
  source?: PaySource;
  at: Ms;
  dueAt: Ms;
  talkId?: Id;
  autoRenew?: boolean;
  privacy?: boolean;
}

/** Somebody who bids against the player. The auction follows rules; what they can pay and how they go about it does not. */
export interface Rival {
  /** The number the market shows instead of a name. */
  handle: string;
  limitCents: Cents;
  /** 'steady' answers step by step, 'proxy' names the limit at once, 'late' waits for the last minutes. */
  manner: 'steady' | 'proxy' | 'late';
  /** Who they are and what they want it for. */
  who?: string;
}

export interface AuctionBid {
  /** 'me' or the handle of a rival. */
  by: string;
  cents: Cents;
  at: Ms;
}

/** An auction the player has a part in, as bidder or as seller. All others can be worked out from the calendar. */
export interface Auction {
  name: string;
  startsAt: Ms;
  endsAt: Ms;
  startCents: Cents;
  worthCents: Cents;
  bids: AuctionBid[];
  /** The most each of them is ready to pay, known to nobody else. */
  limits: Record<string, Cents>;
  rivals: Rival[];
  /** Who bids next, already decided. */
  next?: { by: string; at: Ms };
  source?: PaySource;
  /** The domain, when it is the player's own. */
  domainId?: Id;
  result?: 'won' | 'lost' | 'unpaid' | 'sold' | 'unsold';
}

/** Somebody who would like to have a name the player sells. */
export interface Suitor {
  id: Id;
  actorId: Id;
  /** Who they are, what for, how they bargain. */
  view: string;
  limitCents: Cents;
  lines: TalkLine[];
  offerCents: Cents;
  /** What the player asked them for. */
  askCents?: Cents;
  stage: 'open' | 'bought' | 'declined' | 'gone';
}

export interface Sale {
  id: Id;
  domainId: Id;
  name: string;
  kind: 'price' | 'auction' | 'offers';
  priceCents?: Cents;
  at: Ms;
  /** Where the money goes. */
  accountId: Id;
  suitors: Suitor[];
  stage: 'listed' | 'sold' | 'ended';
  soldCents?: Cents;
  readAt: Ms;
}

export const names = createSlice(
  'web_names',
  () => ({
    /** By name. */
    holders: {} as Record<string, Holder>,
    talks: {} as Record<Id, Talk>,
    moves: {} as Record<Id, Move>,
    /** Contacts the broker owes the player because an owner could not be reached. */
    credits: 0,
    /** Names the player gave away or sold: they belong to somebody else now, whatever the real registry says. */
    gone: {} as Record<string, { at: Ms; to?: Id }>,
    /** By name. */
    auctions: {} as Record<string, Auction>,
    /** By name, the latest attempt to sell it. */
    sales: {} as Record<string, Sale>,
    /** By host name: where Namecheap's redirect server sends whoever opens it. */
    redirects: {} as Record<string, { to: string; permanent: boolean }>,
    /** By address, `*@` for all others: where Namecheap sends mail on to. */
    forwards: {} as Record<string, string>,
    /** The address behind the player's names at Namecheap, and until when it has to be confirmed. */
    contact: null as { email: string; dueAt: Ms; done: boolean } | null,
    /** Namecheap's API for programs. */
    api: { on: false, key: '', ips: [] as string[] }
  }),
  {
    compact: (s) => {
      const talks = Object.values(s.talks).sort((a, b) => b.openedAt - a.openedAt);
      if (talks.length <= 80 && talks.every(({ lines }) => lines.length <= 80)) return s;
      return {
        ...s,
        talks: Object.fromEntries(talks.slice(0, 80).map((t) => [t.id, { ...t, lines: t.lines.slice(-80) }]))
      };
    }
  }
);

export const isOver = ({ stage }: Talk): boolean =>
  ['done', 'declined', 'silent', 'withdrawn', 'failed'].includes(stage);

/** Nobody confirmed the owner's address in time: the registrar takes the name off the net until somebody does. */
export function onHold(registrar: string, at: Ms): boolean {
  const { contact } = names.get();
  return registrar === 'Namecheap' && !!contact && !contact.done && at >= contact.dueAt;
}

/** Dollars or nothing: what the broker takes for reaching an owner. */
export const CONTACT_FEE: Cents = 1995;

/** The broker's commission for the buyer: a tenth, and less of what is above $25,000. */
export const commissionFor = (cents: Cents): Cents =>
  Math.round(cents <= 2_500_000 ? cents * 0.1 : 250_000 + (cents - 2_500_000) * 0.075);

const ESCROW: [upTo: Cents, share: number][] = [
  [500_000, 0.026],
  [5_000_000, 0.024],
  [20_000_000, 0.019],
  [50_000_000, 0.015],
  [100_000_000, 0.012],
  [Infinity, 0.0095]
];
export const escrowFeeFor = (cents: Cents): Cents =>
  Math.max(5000, Math.round(cents * ESCROW.find(([upTo]) => cents <= upTo)![1]));

export const costOf = (cents: Cents): { price: Cents; commission: Cents; escrow: Cents; total: Cents } => {
  const [commission, escrow] = [commissionFor(cents), escrowFeeFor(cents)];
  return { price: cents, commission, escrow, total: cents + commission + escrow };
};
