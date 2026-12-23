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
  at: Ms;
  until: Ms;
}

export interface BrandsService {
  /**
   * Whether this account's answers to the player's posts are decided by the `brands` module, all of them in one go. Those
   * who govern answer on their own as soon as somebody turns to them.
   */
  hears(handle: string): boolean;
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
  }
}
