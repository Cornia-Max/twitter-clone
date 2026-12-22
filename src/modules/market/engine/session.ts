import { clock, DAY, HOUR } from '@/kernel/clock';
import { tradingDay } from './calendar';
import type { TradingDay } from './calendar';
import type { Ms } from '@/contracts/common';

/** The trading day whose prices are "today", and the end of the one before: gains of the day count from there. */
export function today(now: Ms): { from: Ms; until: Ms; closedBefore: Ms } {
  const days: TradingDay[] = [];
  for (let i = 0; i < 14 && days.length < 2; i++) {
    const open = tradingDay(now - i * DAY);
    if (open && open.openAt <= now && open.openAt !== days[0]?.openAt) days.push(open);
  }
  const [last, before] = days;
  return { from: last.openAt - 5.5 * HOUR, until: last.endAt, closedBefore: before.closeAt };
}

const found = new Map<Ms, Ms>();
let foundIn: unknown;

/** When something really happened that kept its date at each skip, like the prices of a quote (clock.fromReal). */
export function scattered(at: Ms): Ms {
  if (foundIn !== clock.history() || found.size > 5000) found.clear();
  foundIn = clock.history();
  const known = found.get(at);
  if (known !== undefined) return known;
  let late = Date.now();
  let early = late - 14 * DAY;
  while (late - early > 500) {
    const middle = (early + late) / 2;
    if (clock.fromReal(middle) < at) early = middle;
    else late = middle;
  }
  found.set(at, Math.round(late));
  return Math.round(late);
}

/** The same for what was moved as a whole, like the bars of a day or a week (clock.sameAge). */
export const shifted = (at: Ms): Ms => at - clock.ahead();

/**
 * The real session as the one this world saw last: after a skip its prices belong to the last trading day here, not to
 * a day on which nobody trades or to the weeks in between.
 */
export function asLastSession<T extends { at: Ms }>(bars: T[], now: Ms, reallyAt: (at: Ms) => Ms): T[] {
  if (Math.abs(clock.ahead()) < HOUR) return bars;
  const real = today(Date.now());
  const seen = today(now);
  return bars.flatMap((bar) => {
    const at = reallyAt(bar.at);
    const moved = seen.from + (at - real.from);
    return at >= real.from && at <= real.until && moved <= now ? [{ ...bar, at: moved }] : [];
  });
}
