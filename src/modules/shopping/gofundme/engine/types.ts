import type { Cents, Id, MediaItem, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { CategoryId } from './categories';

export interface Donation {
  id: Id;
  at: Ms;
  cents: Cents;
  /** Null: gave anonymously. */
  name: string | null;
  /** Known for people the player can meet again, also when the page says "Anonymous". */
  actorId?: Id;
  /** Words of support. */
  comment?: string;
  mine?: boolean;
  monthly?: boolean;
  refundedAt?: Ms;
  thanks?: { at: Ms; text: string };
}

export interface CampaignUpdate {
  id: Id;
  at: Ms;
  text: string;
  media: MediaItem[];
}

export type Beneficiary = 'self' | 'other' | 'charity';

/** What a fundraiser page shows, whoever runs it. */
export interface CampaignPage {
  id: Id;
  slug: string;
  mine: boolean;
  title: string;
  story: string;
  category: CategoryId;
  goalCents: Cents;
  cover: MediaItem | null;
  organizer: string;
  organizerId?: Id;
  beneficiary: Beneficiary;
  beneficiaryName?: string;
  place: string;
  createdAt: Ms;
  raisedCents: Cents;
  count: number;
  /** Newest first. */
  donations: Donation[];
  /** Newest first. */
  updates: CampaignUpdate[];
  status: CampaignStatus;
  donationsOff?: boolean;
}

/**
 * - `live`     online
 * - `review`   online, but Trust & Safety has paused donations and transfers
 * - `removed`  gone, donors refunded
 * - `ended`    closed by its organiser
 */
export type CampaignStatus = 'draft' | 'live' | 'review' | 'removed' | 'ended';

/** How the people who saw the page took it, 0..1 each. */
export interface Verdict {
  trust: number;
  need: number;
  realism: number;
  appeal: number;
  suspicion: number;
  why: string;
}

/** Something that brought people to the page. */
export interface Push {
  at: Ms;
  kind: 'published' | 'friends' | 'x' | 'update' | 'post';
  /** How many people could have seen it. */
  audience: number;
}

export interface Transfer {
  id: Id;
  at: Ms;
  arrivesAt: Ms;
  cents: Cents;
  accountId: Id;
  bank: string;
  /** It went straight to the person or charity on the page, not to the player. */
  direct?: boolean;
  status: 'on_its_way' | 'arrived' | 'returned';
}

export interface SafetyCase {
  openedAt: Ms;
  reason: string;
  /** What Trust & Safety wants to know. */
  question?: string;
  decision?: 'cleared' | 'removed';
  decidedAt?: Ms;
}

export interface MyCampaign {
  /** The name on the page: the player's or their company's. */
  organizer: string;
  id: Id;
  slug: string;
  accountId: Id;
  title: string;
  story: string;
  category: CategoryId;
  goalCents: Cents;
  cover: MediaItem | null;
  beneficiary: Beneficiary;
  beneficiaryName?: string;
  place: string;
  zip: string;
  createdAt: Ms;
  publishedAt?: Ms;
  endedAt?: Ms;
  status: CampaignStatus;
  donationsOff?: boolean;
  /** Newest first. When there are very many, the oldest small ones are only counted in the totals. */
  donations: Donation[];
  raisedCents: Cents;
  /** 2.9% + $0.30 of each donation. */
  feeCents: Cents;
  count: number;
  updates: CampaignUpdate[];
  transfers: Transfer[];
  visits: number;
  pushes: Push[];
  /** Posts on X that link here, and how often each had been seen when it was last looked at. */
  posts: Record<Id, number>;
  verdict?: Verdict & { at: Ms; of: string };
  /** Visits up to here have been played out. */
  seenUntil: Ms;
  wave: number;
  reports: { at: Ms; reason: string; actorId?: Id }[];
  /** What people wrote to the organiser about it. They wait for an answer by mail. */
  questions?: { at: Ms; text: string; actorId: Id }[];
  safety?: SafetyCase;
  /** Taken offline because somebody else asked for it: a copyright notice, a court. */
  hidden?: { by: string; reason: string; at: Ms; was: CampaignStatus };
  milestones: number[];
  /** People the player knows who have been on the page already. */
  known: Id[];
}

export interface BankSetup {
  accountId: Id;
  holder: string;
  bank: string;
  at: Ms;
  readyAt: Ms;
  status: 'checking' | 'ready' | 'failed';
  problem?: string;
}

/** What the player gave to others. */
export interface Gift {
  id: Id;
  campaignId: Id;
  title: string;
  slug: string;
  at: Ms;
  cents: Cents;
  tipCents: Cents;
  anonymous: boolean;
  comment?: string;
  txnId: Id;
  source: PaySource;
  subscriptionId?: Id;
  refundedAt?: Ms;
}

/** A fundraiser of somebody else. What it has raised follows from these numbers and the time. */
export interface Cause {
  id: Id;
  slug: string;
  title: string;
  organizer: string;
  place: string;
  category: CategoryId;
  goalCents: Cents;
  /** One or two sentences, until the page is opened. */
  gist: string;
  picture: string;
  svg?: string;
  createdAt: Ms;
  /** How many people will have given in the end, and how fast. */
  donors: number;
  tau: Ms;
  typicalCents: Cents;
  detail?: CauseDetail;
}

export interface CauseDetail {
  at: Ms;
  story: string;
  beneficiary: Beneficiary;
  beneficiaryName: string;
  words: string[];
  /** Already on the page, oldest first: days after the start. */
  updates: { day: number; text: string }[];
  /** Still to come: days after the page was opened first. */
  later: { days: number; text: string }[];
  /** What the organiser writes to somebody who gave. */
  thanks: string;
  honest: boolean;
  /** When it is a fraud: how it came out, and how many days after the page was first opened. */
  exposure?: { days: number; text: string };
}
