import { clock, HOUR } from '@/kernel/clock';
import { pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { chaos } from '@/kernel/rng';
import { crewOf } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Crew } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'threats.turn': { actorId: Id; about: string };
  }
}

export const honest = (crew: Crew): boolean => crew.role === 'finder' || crew.role === 'beggar';

/** Something concerns one of them. They come round to it within this time and decide what follows. */
export function rouse(actorId: Id, about: string, within: Ms = 10 * HOUR): void {
  const crew = crewOf(actorId);
  if (!crew || honest(crew)) return void tryService('agency')?.stir({ actorIds: [actorId], about, within });
  const key = `threats.turn:${actorId}`;
  const waiting = pendingTasks('threats.turn').find((task) => task.key === key);
  const at = clock.now() + within * chaos.float(0.1, 1);
  schedule(
    'threats.turn',
    { actorId, about: waiting ? `${waiting.payload.about} ${about}`.slice(-900) : about },
    { at: waiting ? Math.min(waiting.at, at) : at, key }
  );
}
