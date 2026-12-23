import { DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';

export type GiftKind = 'food' | 'parcel' | 'credits';

/** Something free a brand promised and has not sent yet, or that is on its way. */
export interface Gift {
  id: Id;
  actorId: Id;
  accountId: Id;
  handle: string;
  name: string;
  what: string;
  kind: GiftKind;
  /** Whose console the credits are for. */
  provider?: string;
  valueCents: Cents;
  at: Ms;
  until: Ms;
  sentAt?: Ms;
  arrivesAt?: Ms;
  arrivedAt?: Ms;
  /** What was really put in the box, with the address. */
  sent?: string;
  /** To put a complaint right. */
  amends?: boolean;
}

export interface Offered {
  actorId: Id;
  handle: string;
  at: Ms;
  until: Ms;
  /** What was said, for whoever wants to offer more. */
  openingCents?: Cents;
  /** What only they know. */
  limitCents?: Cents;
}

export const brands = createSlice(
  'brands',
  () => ({
    /** Posts that were already read, and when. */
    heard: {} as Record<Id, Ms>,
    /** Who came by without being named. */
    moments: [] as { at: Ms; handle: string }[],
    offers: [] as Offered[],
    gifts: [] as Gift[]
  }),
  {
    compact: (s) => ({
      heard: Object.fromEntries(
        Object.entries(s.heard)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 200)
      ),
      moments: s.moments.slice(-60),
      offers: s.offers.slice(-60),
      gifts: s.gifts.slice(-60)
    })
  }
);

/** They do not come back with a new offer every other day. */
export const offeredLately = (handle: string, now: Ms): boolean =>
  brands.get().offers.some((one) => one.handle === handle && now - one.at < 14 * DAY);
