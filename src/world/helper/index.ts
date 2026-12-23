/**
 * The player's own assistant: writes answers in their manner, advises, and answers for them where they let it. An app
 * opens itself with `helpIn()` in `start()`; the look comes from `src/ui/helper`.
 */
import { startAnswering } from './auto';
import { startReminders } from './steps';
import type { Unsubscribe } from '@/contracts/common';

export { advise, take } from './advice';
export { change, mayGuess, suggest, TONES } from './answers';
export { answerEverybody, answerForMe, asleep, ceiling, goOn, standingOf, stopAnswering } from './auto';
export { bracketsIn, gapsIn, openGap } from './check';
export {
  atWork,
  deputyFor,
  hearsIn,
  helper,
  helpIn,
  keyOf,
  letDeputies,
  placeOf,
  readTalk,
  sentFor,
  whenDeputiesChange
} from './state';
export { companyIn } from './facts';
export { APP_ID, stepsOf } from './steps';
export type * from './types';

export const startHelper = (): Unsubscribe[] => [startReminders(), ...startAnswering()];
