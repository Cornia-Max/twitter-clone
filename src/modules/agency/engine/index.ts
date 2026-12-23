import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { skipping } from '@/kernel/time';
import { startBuzz } from '@/world/buzz';
import { startDeeds } from '@/world/deeds';
import { startHands } from '@/world/hands';
import { startLevers } from '@/world/levers';
import { startPace } from '@/world/pace';
import { stir, unhear } from './attention';
import { beatTick, missed, startBeats, worldPace } from './beat';
import { condense } from './chapters';
import { settleTallies, startChronicle } from './chronicle';
import { dossier, meet } from './dossier';
import { startGrants } from './grants';
import { startRipples } from './ripples';
import { startStrangers, strangersTick } from './strangers';
import { startVoice } from './voice';
import type { ModuleDef } from '@/contracts/module';
import type { Unsubscribe } from '@/contracts/common';

export function startAgency(): Unsubscribe[] {
  provide('agency', { stir, forget: unhear, meet, dossier, pace: worldPace });
  return [
    startPace(),
    ...startBuzz(),
    ...startDeeds(),
    ...startLevers(),
    ...startHands(),
    ...startGrants(),
    ...startChronicle(),
    ...startRipples(),
    ...startBeats(),
    ...startVoice(),
    ...startStrangers()
  ];
}

export const agencyTicks: ModuleDef['ticks'] = [
  { everyMs: 30 * SECOND, run: (now) => void beatTick(now) },
  { everyMs: 15 * MINUTE, run: (now) => void strangersTick(now) },
  {
    everyMs: HOUR,
    run: (now) => {
      settleTallies(now);
      void condense(now);
    }
  }
];

export function catchUp(from: number, to: number): void {
  settleTallies(to);
  // Whoever skips time has been told about all of it at once, see startBeats().
  if (skipping()) return;
  missed(from, to);
  void strangersTick(to);
  void condense(clock.now());
}
