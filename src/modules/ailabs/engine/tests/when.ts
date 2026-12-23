import { DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { labEntry } from '../race/labs';
import type { Ms } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { SiteId } from './state';

/** Until then the rating of a new model counts as preliminary. */
export const FIRM_AFTER = 3 * DAY;
/** Labs everybody waits for. The others stand in a queue. */
const KNOWN = 0.45;

/**
 * When a site gets to a new model, or null when it leaves it out. Every site has a pace of its own, and what a small lab
 * brings out waits longer or is not looked at, as in reality. Same model, same day.
 */
export function dueAt(model: LabModel, site: SiteId): Ms | null {
  const dice = rng(`${model.id}:${site}:tested`);
  const fame = labEntry(model.labId)?.fame ?? 0;
  const known = fame >= KNOWN;
  const after = (from: Ms, to: Ms): Ms => model.releasedAt + Math.round(dice.float(from, to));
  // Nobody has a result for it. One site lists every model there is, and says that it has none.
  if (model.unmeasured) return site === 'aa' ? after(HOUR, 6 * HOUR) : null;
  // It runs only some of the big ones, when somebody there finds the time.
  if (site === 'arc') return known && dice.chance(0.6) ? after(2 * DAY, 9 * DAY) : null;
  // Whoever makes it has to hand it in, and only some do.
  if (site === 'swe') return dice.chance(known ? 0.5 : 0.2) ? after(1 * DAY, 5 * DAY) : null;
  // Small labs are left out in some cases, never always.
  if (!known && !dice.chance(0.55 + fame)) return null;
  if (site === 'aa') return known ? after(4 * HOUR, 20 * HOUR) : after(1 * DAY, 6 * DAY);
  if (site === 'epoch') return known ? after(2 * DAY, 7 * DAY) : after(4 * DAY, 14 * DAY);
  return known ? after(20 * HOUR, 28 * HOUR) : after(3 * DAY, 8 * DAY);
}
