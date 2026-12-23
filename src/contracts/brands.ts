import type { Cents, Id, Ms } from './common';

/** An offer a real company made to the player: what stands on the Partnerships page of X. */
export interface BrandOffer {
  accountId: Id;
  actorId: Id;
  /** Their account on X. */
  handle: string;
  name: string;
  /** What it is, in one line: "One post about the new Frosty". */
  wants: string;
  /** What the player gets, as it was said first: "$90", "A pair of running shoes". */
  gives: string;
  openingCents?: Cents;
  /** How they wrote. A message on X when it is not said. */
  via?: 'x' | 'email';
  at: Ms;
  until: Ms;
}

/** Something free a brand promised, and where it is now. */
export interface BrandGift {
  handle: string;
  name: string;
  what: string;
  /** What was really put in the box, with the address, once it was sent. */
  sent?: string;
  at: Ms;
  until: Ms;
  sentAt?: Ms;
  arrivesAt?: Ms;
  arrivedAt?: Ms;
  /** Credits that are reserved until the player signs in there for the first time. */
  waitsAt?: string;
  /** To put a complaint right. */
  amends?: boolean;
}

export interface BrandsService {
  /**
   * Whether this account's answers to the player's posts are decided by the `brands` module, all of them in one go. Those
   * who govern answer on their own as soon as somebody turns to them.
   */
  hears(handle: string): boolean;
  /** Well-known companies whose name or handle starts like this, for a field in which one is picked. */
  named(start: string): { handle: string; name: string }[];
  /** Everything free that was promised to this account on X, the newest first. */
  gifts(accountId: Id): BrandGift[];
  /** What brands sent and has arrived at the player's home: "a chili", from whom, and whether it is eaten soon. */
  presents(): { what: string; from: string; at: Ms; food: boolean }[];
}

/** The switch "Open to brand deals" on the Partnerships page of X. */
export interface OffersDoor {
  open(accountId: Id): boolean;
}

declare module '@/kernel/services' {
  interface Services {
    brands: BrandsService;
    'x.offers': OffersDoor;
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** A real company put an offer on the table. The words are on their way by themselves. */
    'brand.offered': BrandOffer;
    /** Whoever pays for a post has read it and does not take it: it is no advert of theirs. */
    'brand.refused': { postId: Id; actorId: Id };
  }
}
