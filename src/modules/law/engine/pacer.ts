import { clock, MINUTE } from '@/kernel/clock';
import { charge } from '@/world/money';
import { law } from './state';
import type { Cents, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

/* What looking at federal court records costs: by the page, waived for whoever reads little in a quarter. */

export const NEW_FEES = Date.UTC(2027, 0, 1, 5);
export const feesAt = (at: Ms): { page: Cents; cap: Cents; waived: Cents } =>
  at < NEW_FEES ? { page: 10, cap: 300, waived: 3000 } : { page: 12, cap: 360, waived: 4000 };

/** Puts a view on the account. The same page again within the hour is the same view. */
export function countPages(what: string, pages: number, at: Ms = clock.now()): void {
  const { page, cap } = feesAt(at);
  const last = law.get().pacer.charges.findLast((c) => c.what === what);
  if (last && at - last.at < 60 * MINUTE) return;
  law.set((s) => void s.pacer.charges.push({ at, what, pages, cents: Math.min(cap, pages * page) }));
}

export const quarterOf = (at: Ms): string => {
  const date = new Date(at);
  return `${date.getFullYear()} Q${Math.floor(date.getMonth() / 3) + 1}`;
};

export interface Quarter {
  name: string;
  cents: Cents;
  pages: number;
  waived: boolean;
  /** Over, above the waiver, and not paid. */
  owed: boolean;
}

export function quarters(now: Ms = clock.now()): Quarter[] {
  const { charges, paid } = law.get().pacer;
  const names = [...new Set([quarterOf(now), ...charges.map(({ at }) => quarterOf(at)).reverse()])];
  return names.map((name) => {
    const mine = charges.filter(({ at }) => quarterOf(at) === name);
    const cents = mine.reduce((sum, c) => sum + c.cents, 0);
    const waived = cents <= feesAt(mine.at(-1)?.at ?? now).waived;
    return {
      name,
      cents,
      pages: mine.reduce((sum, c) => sum + c.pages, 0),
      waived,
      owed: !waived && name !== quarterOf(now) && !paid.includes(name)
    };
  });
}

export function payQuarter(
  { name, cents }: Quarter,
  source: PaySource
): { ok: true } | { ok: false; message: string } {
  const paid = charge({
    source,
    amountCents: cents,
    merchant: 'PACER Service Center',
    memo: `PACER usage ${name}`,
    category: 'legal',
    ref: `pacer:${name}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  law.set((s) => void s.pacer.paid.push(name));
  return { ok: true };
}
