import { hash } from '@/kernel/rng';
import { cash } from '../engine/money';
import { dateAt } from '../engine/state';
import { sum } from '../engine/tariffs';
import type { Ms } from '@/contracts/common';
import type { Account, LocalBill } from '../engine/state';
import type { Line } from '../engine/tariffs';
import type { Provider } from '../engine/providers';

/** Everything a printed bill needs to know. */
export interface Sheet {
  bill: LocalBill;
  account: Account;
  provider: Provider;
  customer: string;
  address: string;
  city: string;
  /** Typical outside temperature per period of the history, Fahrenheit. */
  temperatures: number[];
  nextBillAt: Ms;
}

export { esc } from './words';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n: number): string => String(n).padStart(2, '0');

/** Dates in the hand of each company. */
export const dates = {
  /** 27-Aug-2025 */
  dashed: (at: Ms): string => {
    const { year, month, day } = dateAt(at);
    return `${two(day)}-${MONTHS[month]}-${year}`;
  },
  /** Oct 01, 2026 */
  short: (at: Ms): string => {
    const { year, month, day } = dateAt(at);
    return `${MONTHS[month]} ${two(day)}, ${year}`;
  },
  /** October 16, 2026 */
  long: (at: Ms): string => {
    const { year, month, day } = dateAt(at);
    return `${LONG[month]} ${day}, ${year}`;
  },
  /** Thursday, October 29, 2026 */
  full: (at: Ms): string => `${WEEK[dateAt(at).weekday]}, ${dates.long(at)}`,
  /** 04/22/2022 */
  slashed: (at: Ms): string => {
    const { year, month, day } = dateAt(at);
    return `${two(month + 1)}/${two(day)}/${year}`;
  },
  /** 10/16/26 */
  tiny: (at: Ms): string => {
    const { year, month, day } = dateAt(at);
    return `${month + 1}/${two(day)}/${two(year % 100)}`;
  },
  /** 3 April 2026 */
  plain: (at: Ms): string => {
    const { year, month, day } = dateAt(at);
    return `${day} ${LONG[month]} ${year}`;
  }
};

/** The month most of a period lies in. */
export const monthOf = (to: Ms): { month: string; year: string } => {
  const { year, month } = dateAt(to - 12 * 86_400_000);
  return { month: MONTHS[month], year: two(year % 100) };
};

export const daysOf = ({ from, to }: LocalBill): number => Math.max(1, Math.round((to - from) / 86_400_000));

export const dollars = (amount: number, currency: string): string => cash(amount, currency, '$');

/** Lines by section, in the order they are printed. */
export function sections(lines: Line[], currency: string): { name: string; lines: Line[]; total: number }[] {
  const names = [...new Set(lines.map(({ section }) => section))];
  return names.map((name) => {
    const own = lines.filter(({ section }) => section === name);
    return { name, lines: own, total: sum(own, currency) };
  });
}

export const arrears = ({ before }: LocalBill): number => (before ? before.total - before.paid : 0);
export const printedTotal = (bill: LocalBill): number => (bill.local?.amount ?? 0) + arrears(bill);

/** A round top for an axis, and its steps. */
export function axis(highest: number, steps: number): { top: number; ticks: number[] } {
  const raw = Math.max(highest, 0.001) / steps;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10].map((n) => n * size).find((n) => n >= raw) ?? raw;
  return {
    top: step * steps,
    ticks: Array.from({ length: steps + 1 }, (_, i) => Number((step * i).toFixed(4)))
  };
}

/** The bars a machine reads at the bottom of the stub: always the same for the same bill. */
export function barcode(text: string, width: number, height: number): string {
  let x = 0;
  let state = hash(text);
  let bars = '';
  while (x < width) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    const bar = 1 + ((state >>> 16) % 3);
    bars += `<rect x="${x}" y="0" width="${bar}" height="${height}"/>`;
    x += bar + 1 + ((state >>> 20) % 3);
  }
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display:inline-block">${bars}</svg>`;
}

export const scanLine = ({ account, id, amountCents }: LocalBill): string =>
  `${account.replace(/\D/g, '').padStart(12, '0')} ${String(hash(id)).padStart(10, '0')} ${String(amountCents).padStart(9, '0')}`;
