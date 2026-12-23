import { clock, DAY } from '@/kernel/clock';
import { arrivedWell } from './orders';
import { productById, shortTitle } from './products';
import { leftOf } from './returns';
import { amazon } from './state';
import type { HouseholdService } from '@/contracts/household';
import type { Department } from './types';

/** Eaten, used up or put in a drawer soon after. */
const SHORT_LIVED = new Set<Department>([
  'Grocery & Gourmet Food',
  'Health & Household',
  'Beauty & Personal Care'
]);

export const household: HouseholdService = {
  things: (limit = 8) =>
    amazon
      .get()
      .orders.flatMap((order) =>
        order.parcels
          .filter((parcel) => parcel.deliveredAt && arrivedWell(parcel))
          .flatMap((parcel) =>
            parcel.lines
              .map((i) => order.lines[i])
              .filter((line) => leftOf(line) > 0)
              .map((line) => ({ line, at: parcel.deliveredAt ?? 0 }))
          )
      )
      .filter(({ line, at }) => {
        const dept = productById(line.productId)?.dept;
        return clock.now() - at < (dept && SHORT_LIVED.has(dept) ? 14 : 365) * DAY;
      })
      .sort((a, b) => b.at - a.at)
      .slice(0, limit)
      .map(({ line }) => {
        const dept = productById(line.productId)?.dept;
        return `${leftOf(line) > 1 ? `${leftOf(line)} x ` : ''}${shortTitle(line.title)}${dept === 'Books' ? ' (book)' : ''}`;
      })
};
