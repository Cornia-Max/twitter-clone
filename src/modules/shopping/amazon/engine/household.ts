import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { arrivedWell } from './orders';
import { productById, shortTitle } from './products';
import { leftOf } from './returns';
import { amazon } from './state';
import type {} from '@/contracts/brands';
import type { HouseholdService } from '@/contracts/household';
import type { Ms } from '@/contracts/common';
import type { Department } from './types';

/** Eaten, used up or put in a drawer soon after. */
const SHORT_LIVED = new Set<Department>([
  'Grocery & Gourmet Food',
  'Health & Household',
  'Beauty & Personal Care'
]);

interface Thing {
  title: string;
  at: Ms;
  days: number;
}
const ordered = (): Thing[] =>
  amazon.get().orders.flatMap((order) =>
    order.parcels
      .filter((parcel) => parcel.deliveredAt && arrivedWell(parcel))
      .flatMap((parcel) =>
        parcel.lines
          .map((i) => order.lines[i])
          .filter((line) => leftOf(line) > 0)
          .map((line) => {
            const dept = productById(line.productId)?.dept;
            return {
              title: `${leftOf(line) > 1 ? `${leftOf(line)} x ` : ''}${shortTitle(line.title)}${dept === 'Books' ? ' (book)' : ''}`,
              at: parcel.deliveredAt ?? 0,
              days: dept && SHORT_LIVED.has(dept) ? 14 : 365
            };
          })
      )
  );
/** What came free from a brand: a meal is gone the next morning, shoes are not. */
const sent = (): Thing[] =>
  (tryService('brands')?.presents() ?? []).map(({ what, from, at, food }) => ({
    title: `${what}, sent by ${from} for free`,
    at,
    days: food ? 0.4 : 365
  }));

export const household: HouseholdService = {
  things: (limit = 8) =>
    [...ordered(), ...sent()]
      .filter(({ at, days }) => clock.now() - at < days * DAY)
      .sort((a, b) => b.at - a.at)
      .slice(0, limit)
      .map(({ title }) => title)
};
