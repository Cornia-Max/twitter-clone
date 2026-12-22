import { localDate, nthWeekday } from '../../shared/zone';
import type { Ms } from '@/contracts/common';

export interface Sale {
  name: string;
  /** Badge on the products. */
  badge: string;
  /** Part of the assortment that takes part. */
  share: number;
  /** Usual reduction. */
  depth: [number, number];
  prime?: boolean;
}

const EVERY_DAY: Sale = {
  name: "Today's Deals",
  badge: 'Limited time deal',
  share: 0.16,
  depth: [0.08, 0.3]
};

/** Days of the year, so that ranges can be compared: month * 100 + day. */
const within = (value: number, from: number, to: number): boolean => value >= from && value <= to;

/** The big sales of the American shopping year, on the days they really take place. */
export function saleAt(at: Ms): Sale {
  const { year, month, day } = localDate(at);
  const date = month * 100 + day;
  const thanksgiving = 1100 + nthWeekday(year, 11, 4, 4);
  // Cyber Monday can fall into December.
  const cyberMonday = thanksgiving + 4 > 1130 ? 1200 + (thanksgiving + 4 - 1130) : thanksgiving + 4;
  if (within(date, thanksgiving - 7, thanksgiving + 1))
    return { name: 'Black Friday Week', badge: 'Black Friday Deal', share: 0.5, depth: [0.15, 0.45] };
  if (date > thanksgiving && (cyberMonday > 1200 ? date <= cyberMonday || date <= 1130 : date <= cyberMonday))
    return { name: 'Cyber Monday Deals', badge: 'Cyber Monday Deal', share: 0.5, depth: [0.15, 0.45] };
  if (within(date, 1201, 1224))
    return { name: 'Holiday Deals', badge: 'Limited time deal', share: 0.3, depth: [0.1, 0.35] };
  const primeDay = 700 + nthWeekday(year, 7, 2, 2);
  if (within(date, primeDay, primeDay + 3))
    return { name: 'Prime Day', badge: 'Prime Day Deal', share: 0.5, depth: [0.15, 0.45], prime: true };
  const october = 1000 + nthWeekday(year, 10, 2, 1);
  if (within(date, october, october + 1))
    return {
      name: 'Prime Big Deal Days',
      badge: 'Prime Big Deal',
      share: 0.45,
      depth: [0.15, 0.4],
      prime: true
    };
  if (within(date, 325, 331))
    return { name: 'Big Spring Sale', badge: 'Big Spring Sale', share: 0.35, depth: [0.1, 0.35] };
  const memorial = 500 + nthWeekday(year, 5, 1, -1);
  if (within(date, memorial - 3, memorial))
    return { name: 'Memorial Day Deals', badge: 'Limited time deal', share: 0.28, depth: [0.1, 0.35] };
  const labor = 900 + nthWeekday(year, 9, 1, 1);
  if (within(date, 901, labor))
    return { name: 'Labor Day Deals', badge: 'Limited time deal', share: 0.28, depth: [0.1, 0.35] };
  if (within(date, 1226, 1231) || date <= 105)
    return { name: 'New Year Deals', badge: 'Limited time deal', share: 0.25, depth: [0.1, 0.35] };
  return EVERY_DAY;
}

/** Red and green instead of dark blue: the header wears it from Thanksgiving to Christmas. */
export function isChristmasSeason(at: Ms): boolean {
  const { year, month, day } = localDate(at);
  return (month === 11 && day >= nthWeekday(year, 11, 4, 4)) || (month === 12 && day <= 25);
}

/** No parcels are delivered then. */
export function isDeliveryHoliday(at: Ms): boolean {
  const { year, month, day } = localDate(at);
  return (month === 12 && day === 25) || (month === 11 && day === nthWeekday(year, 11, 4, 4));
}
