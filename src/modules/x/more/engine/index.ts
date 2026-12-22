import { clock, HOUR } from '@/kernel/clock';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { playerAccounts } from '../../engine';
import { startAds } from './ads';
import { startCommunities } from './communities';
import { startCreators } from './creator';
import { startHosting } from './hosting';
import { scoutBrands, startPartners } from './partners';
import { startPowers } from './powers';
import { startPremium } from './premium';
import { startPrivacy } from './privacy';
import { startSpaces } from './spaces';
import type { Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.scout': Record<string, never>;
  }
}

/** Everything of X beyond the timeline that goes on by itself. */
export function startMore(): Unsubscribe[] {
  const stops = [
    ...startPremium(),
    ...startCreators(),
    ...startAds(),
    ...startCommunities(),
    ...startPartners(),
    ...startSpaces(),
    ...startPrivacy(),
    ...startPowers(),
    ...startHosting(),
    onTask('x.scout', (_, task) => {
      for (const { id } of playerAccounts()) scoutBrands(id, task.at);
      schedule('x.scout', {}, { at: task.at + 12 * HOUR, key: 'x.scout' });
    })
  ];
  if (!pendingTasks('x.scout').length)
    schedule('x.scout', {}, { at: clock.now() + 12 * HOUR, key: 'x.scout' });
  return stops;
}
