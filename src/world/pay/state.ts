import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Place } from '@/contracts/hands';
import type { BankDetails, PayAsk, SharedWallet, ShownBalance } from '@/contracts/pay';

/** Who can be paid where, what they asked for, what they got, and to whom the player shows their own accounts. */
export const pay = createSlice(
  'pay',
  () => ({
    /** How often somebody changed the details they hand out. */
    versions: {} as Record<Id, number>,
    asks: {} as Record<string, PayAsk>,
    /** What somebody has handed out stays theirs, whatever number or address they get later, until they switch themselves. */
    kept: {} as Record<Id, { version: number; zelle?: string; payPal?: string; bank?: BankDetails }>,
    /** What somebody has of their own, from the moment the player learnt it. */
    means: {} as Record<Id, Cents>,
    shown: {} as Record<string, ShownBalance>,
    /** Addresses people wrote down themselves: 'zelle:mika@outlook.com' → who said it. */
    handles: {} as Record<string, Id>,
    /** Where money was last talked about with somebody: they answer there. */
    places: {} as Record<Id, Place & { at: Ms }>,
    /** What the player paid them, less what they sent back. */
    got: {} as Record<Id, { cents: Cents; way: string; at: Ms }>,
    reported: [] as string[],
    wallets: {} as Record<string, SharedWallet>
  }),
  {
    compact: (s) => ({
      ...s,
      reported: s.reported.slice(-400),
      asks: Object.fromEntries(
        Object.entries(s.asks)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 600)
      )
    })
  }
);
