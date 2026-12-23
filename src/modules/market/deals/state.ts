import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { getActor } from '@/world/actors';
import { holdingOf } from '@/world/holdings';
import { orgOf } from '@/world/orgs';
import { roleIn } from '@/world/inname';
import { listedActor, tickerOf } from '../engine/register';
import { buyerCountry, ownBoard } from './buyer';
import { knownWorth } from './worth';
import type { DealFacts, Requirement } from './rules';
import type { PursuitView } from '@/contracts/holdings';
import type { Cents, Id, Ms } from '@/contracts/common';

export interface Line {
  id: Id;
  at: Ms;
  from: 'player' | 'them' | 'note';
  name?: string;
  text: string;
  /** Came or went by mail as well. */
  mail?: boolean;
  /** Files that came with it, and what whoever opens them reads there. */
  files?: { names: string[]; read: string };
}

export interface Finding {
  id: Id;
  title: string;
  /** What the documents show. */
  detail: string;
  document: string;
  severity: 'low' | 'medium' | 'high';
  /** What it may cost the new owner. */
  costCents: Cents;
  at: Ms;
}

export interface Approval extends Requirement {
  id: Id;
  /** Who decides. Without it: the company's own people. */
  actorId?: Id;
  dueAt: Ms;
  status: 'waiting' | 'approved' | 'conditions' | 'rejected';
  /** Their own words. */
  statement?: string;
  /** Looked at it longer, once. */
  extended?: boolean;
  decidedAt?: Ms;
}

export interface Finance {
  id: Id;
  kind: 'loan' | 'equity';
  actorId: Id;
  name: string;
  cents: Cents;
  /** Loans: interest per year. Equity: percent of the target they get. */
  percent: number;
  months: number;
  status: 'offered' | 'accepted' | 'funded' | 'gone';
  at: Ms;
  agreementId?: Id;
}

export interface Pursuit {
  id: Id;
  companyId: Id;
  name: string;
  /** A company the player runs buys it. Without it they buy it for themselves. */
  buyer?: { companyId: Id; name: string };
  domain?: string;
  ticker?: string;
  /** A small invented company from the marketplace. */
  listingId?: Id;
  /** Part of the whole company that changes hands. */
  share: number;
  stage: PursuitView['stage'];
  openedAt: Ms;
  /** Last time either side moved. */
  movedAt: Ms;
  worthCents?: Cents;
  basis?: string;
  controller?: string;
  bidCents?: Cents;
  /** What they said they want for this part. */
  askCents?: Cents;
  agreedCents?: Cents;
  funds?: 'asked' | 'shown';
  /** Agreements: confidentiality, letter of intent, purchase. */
  ndaId?: Id;
  letterId?: Id;
  contractId?: Id;
  exclusiveUntil?: Ms;
  rivals: { actorId: Id; name: string; cents: Cents; at: Ms }[];
  diligenceEndsAt?: Ms;
  findings: Finding[];
  approvals: Approval[];
  finance: Finance[];
  /** What was agreed beside the price, and when it falls due. */
  terms?: { text: string; dueAt?: Ms }[];
  /** Tender offers: dollars per share, and how it ended. */
  /** What the buyer's own board said to a price, before anything was signed. */
  board?: {
    cents: Cents;
    askedAt: Ms;
    dueAt: Ms;
    status: 'waiting' | 'approved' | 'conditions' | 'rejected';
    /** Up to here its yes holds. */
    limitCents?: Cents;
    statement?: string;
    finance?: string;
    legal?: string;
    decidedAt?: Ms;
  };
  /** A public offer that waits for that board. */
  planned?: { perShare: number; share: number };
  /** What the seller has said they will bring, and by when. */
  owes?: { text: string; by: Ms };
  /** The mails of the player it began with: answers come in the same conversation. */
  thread?: { id: Id; subject: string; to: string };
  /** A founder who sells without a marketplace: they write by mail, and the adviser keeps the room. */
  direct?: boolean;
  tender?: { perShare: number; endsAt: Ms; board?: 'for' | 'against'; statement?: string; tendered?: number };
  /** The world knows. */
  known?: boolean;
  /** Times they were asked and did not hear back. */
  silence: number;
  messages: Line[];
  log: { at: Ms; text: string }[];
  ended?: { at: Ms; reason: string };
}

export const deals = createSlice(
  'market_deals',
  () => ({
    items: {} as Record<Id, Pursuit>,
    /** For which of their companies the player is looking for something to buy. Null: for themselves. */
    buyer: null as Id | null,
    /** They have said it themselves; until then it follows from who they are signed in as. */
    decided: false
  }),
  {
    compact: (s) => ({
      ...s,
      items: Object.fromEntries(
        Object.values(s.items)
          .sort((a, b) => b.movedAt - a.movedAt)
          .slice(0, 120)
          .map((p) => [p.id, p])
      )
    })
  }
);

/** Chosen once, then true for every company the player looks at, until they choose again. */
export const lookFor = (companyId: Id | null): void =>
  deals.set((s) => {
    s.buyer = companyId;
    s.decided = true;
  });

/** It runs on the marketplace, with its messages and its pages. */
export const onMarket = (p: Pick<Pursuit, 'listingId' | 'direct'>): boolean => !!p.listingId && !p.direct;
export const isRunning = ({ stage }: Pursuit): boolean => stage !== 'owned' && stage !== 'over';
export const getPursuit = (id: Id | undefined): Pursuit | undefined =>
  id ? deals.get().items[id] : undefined;
export const usePursuit = (id: Id | undefined): Pursuit | undefined =>
  deals.use((s) => ({ p: id ? s.items[id] : undefined })).p;
export const usePursuits = (): Pursuit[] =>
  deals.use((s) => Object.values(s.items)).toSorted((a, b) => b.movedAt - a.movedAt);
export const pursuitOf = (companyId: Id): Pursuit | undefined =>
  Object.values(deals.get().items).find((p) => p.companyId === companyId && isRunning(p));
export const lastWith = (companyId: Id): Pursuit | undefined =>
  Object.values(deals.get().items)
    .filter((p) => p.companyId === companyId)
    .sort((a, b) => b.openedAt - a.openedAt)[0];

export function change(id: Id, edit: (draft: Pursuit) => void, line?: string, at: Ms = clock.now()): Pursuit {
  deals.set((s) => {
    const target = s.items[id];
    if (!target) return;
    edit(target);
    target.movedAt = Math.max(target.movedAt, at);
    if (line) target.log.push({ at, text: line });
  });
  return deals.get().items[id];
}

export function startPursuit(input: {
  companyId: Id;
  share: number;
  stage?: Pursuit['stage'];
  bidCents?: Cents;
  listingId?: Id;
  name?: string;
  /** The company the player buys for. */
  buyerId?: Id;
  thread?: Pursuit['thread'];
  direct?: boolean;
  at?: Ms;
}): Pursuit {
  const { companyId, share, stage = 'opening', bidCents, listingId, at = clock.now() } = input;
  const running = pursuitOf(companyId);
  const buyer = roleIn(input.buyerId);
  if (running)
    return change(running.id, (p) => {
      if (p.stage === 'opening' || p.stage === 'talks') {
        p.share = share;
        // Now they write in the name of a company: from here on that one buys.
        if (buyer && !p.agreedCents) p.buyer = { companyId: buyer.companyId, name: buyer.name };
      }
      if (bidCents) p.bidCents = bidCents;
    });
  const actor = listedActor(companyId);
  const org = actor && orgOf(actor);
  const worth = knownWorth(companyId);
  const pursuit: Pursuit = {
    id: newId('deal'),
    companyId,
    name: input.name ?? org?.name ?? actor?.name ?? companyId,
    ...(buyer && { buyer: { companyId: buyer.companyId, name: buyer.name } }),
    domain: org?.domain ?? actor?.website?.replace(/^https?:\/\/(www\.)?/, '').split('/')[0],
    ticker: actor && tickerOf(actor),
    listingId,
    ...(input.thread && { thread: input.thread }),
    ...(input.direct && { direct: true }),
    share,
    stage,
    bidCents,
    openedAt: at,
    movedAt: at,
    worthCents: worth?.cents,
    basis: worth?.basis,
    controller: worth?.controller,
    rivals: [],
    findings: [],
    approvals: [],
    finance: [],
    silence: 0,
    messages: [],
    log: []
  };
  deals.set((s) => void (s.items[pursuit.id] = pursuit));
  return deals.get().items[pursuit.id];
}

export const priceOf = (p: Pursuit): Cents | undefined => p.agreedCents ?? p.askCents ?? p.bidCents;
/** What the buyer has of it already. What the player owns privately is not the company's, and the other way round. */
export const ownedBefore = (p: Pursuit): number => {
  const holding = holdingOf(p.companyId);
  if (!p.buyer) return holding?.share ?? 0;
  return holding?.parent?.companyId === p.buyer.companyId ? holding.parent.share : 0;
};

export function factsOf(p: Pursuit): DealFacts {
  const actor = getActor(p.companyId);
  const org = actor && orgOf(actor);
  return {
    priceCents: p.agreedCents ?? 0,
    share: p.share,
    after: Math.min(1, ownedBefore(p) + p.share),
    listed: !!p.ticker,
    small: !!p.listingId,
    sector: org?.sector,
    targetCountry: org?.country,
    buyerCountry: buyerCountry(p),
    ownBoard: ownBoard(p)
  };
}

export const DEAL_ROOM = 'fairbairnvale.com';
export const urlOf = (p: Pick<Pursuit, 'id' | 'listingId' | 'direct'>): string =>
  onMarket(p) ? `https://app.acquire.com/deals/${p.id}` : `https://${DEAL_ROOM}/deals/${p.id}`;

export const viewOf = (p: Pursuit): PursuitView => ({
  id: p.id,
  buyerId: p.buyer?.companyId,
  companyId: p.companyId,
  name: p.name,
  share: p.share,
  stage: p.stage,
  priceCents: priceOf(p),
  openedAt: p.openedAt,
  url: urlOf(p)
});

/** How the attempt before this one ended. */
export const refusedBefore = (p: Pursuit): Pursuit | undefined =>
  Object.values(deals.get().items)
    .filter((d) => d.companyId === p.companyId && d.id !== p.id && d.ended && d.openedAt <= p.openedAt)
    .sort((a, b) => b.openedAt - a.openedAt)[0];

/** After a clear no they do not want to hear about it again for a while. */
export const COOLING = 60 * DAY;
export const refusedLately = (companyId: Id, now: Ms = clock.now()): Pursuit | undefined => {
  const last = lastWith(companyId);
  return last?.ended && now - last.ended.at < COOLING ? last : undefined;
};
export const percent = (share: number): string => {
  const value = share * 100;
  return `${value >= 10 || Number.isInteger(value) ? Math.round(value) : value.toFixed(value < 0.1 ? 3 : 1)}%`;
};
