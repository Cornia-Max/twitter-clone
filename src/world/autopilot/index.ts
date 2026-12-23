/**
 * A deputy who makes the company's daily decisions while the player rests: within limits they set, with everything in a
 * log, and stopped at one tap. Modules bring what there is to decide with `addSource()`; the look is in `src/ui/autopilot`.
 */
import { bus } from '@/kernel/bus';
import { contributeBrief } from '@/world/brief';
import { startAsks } from './asks';
import { startBills } from './bills';
import { startAway, startDays } from './daily';
import { arrived, lookIn, startLooking } from './look';
import { showSign } from './notice';
import { running } from './state';
import { startStop } from './stop';
import { startTalks } from './talks';
import type { Unsubscribe } from '@/contracts/common';

export { answerAsk, answerFreely, letDecide } from './asks';
export { payer } from './bills';
export { talkTo } from './chat';
export { dayText, sawIt, sumOf, sumSince } from './daily';
export { goodLimits } from './limits';
export { arrived, shareLimit, shareSpent } from './look';
export { pathOf } from './notice';
export { addSource, addUndo, canUndo } from './registry';
export { AREAS, autopilot, dayKey, pilotOf, running, spentOn, thinking, usePilot } from './state';
export {
  addRule,
  dropRule,
  keepMine,
  limitsFor,
  mayTakeBack,
  setAccept,
  setLimits,
  startPilot,
  stopAll,
  stopPilot,
  takeBack,
  teach,
  turn
} from './stop';
export { coversTalk, talkMatter } from './talks';
export type * from './types';

/** Its own people know who decides at the moment, and come to the player when they want them. */
const brief = (): string[] =>
  running().map(
    ({ name }) =>
      `At ${name} a deputy makes the daily decisions right now while the boss is away. Some people there like it, some would rather hear it from the boss, and those may ask the boss directly.`
  );

export function startAutopilot(): Unsubscribe[] {
  contributeBrief('autopilot', brief);
  showSign();
  const stops = [
    ...startStop(),
    ...startAsks(),
    ...startTalks(),
    ...startBills(),
    ...startDays(),
    startAway(),
    ...startLooking(),
    bus.on('agreement.changed', () => arrived()),
    bus.on('customer.changed', () => arrived()),
    // After days have passed in a few seconds it looks at once at what they brought.
    bus.on('world.skipped', () => running().forEach(({ companyId }) => lookIn(companyId, 1000)))
  ];
  // A world from a file may have lost its place in the queue.
  for (const { companyId } of running()) lookIn(companyId, 5000);
  return stops;
}
