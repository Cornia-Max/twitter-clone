import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { isScheduled, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { publishHeadline } from '@/world/headlines';
import { labEntry } from '../race/labs';
import { priceTag } from '../race/releases';
import { modelById } from '../race/state';
import { chairOf } from './lab';
import { internalById } from './state';
import { say } from './table';
import type { Ms, Unsubscribe } from '@/contracts/common';

/* A release that is planned is a secret, and the more people know it the less of one. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody inside talks about a plan before its day. */
    'ailabs.leak': { id: string; day: Ms };
  }
}

const keyOf = (id: string, day: Ms): string => `ailabs.leak:${id}:${Math.round(day / DAY)}`;

/** The longer a plan lies around, and the more people were against it, the likelier somebody talks. */
export function mayLeak(id: string): void {
  const launch = internalById(id)?.launch;
  if (!launch) return;
  const now = clock.now();
  const days = (launch.at - now) / DAY;
  const key = keyOf(id, launch.at);
  // Another price for the same day is no new secret.
  if (days < 4 || isScheduled(key)) return;
  const r = rng(`leak:${id}:${Math.round(launch.at / DAY)}`);
  if (!r.chance(Math.min(0.7, 0.12 + days * 0.012 + launch.against.length * 0.12))) return;
  schedule('ailabs.leak', { id, day: launch.at }, { at: now + r.float(0.15, 0.7) * days * DAY, key });
}

function leak(id: string, planned: Ms, at: Ms): void {
  const model = internalById(id);
  const launch = model?.launch;
  const lab = model && labEntry(model.labId);
  const chair = model && chairOf(model.labId);
  // Called off or moved since: what they knew is no longer true.
  if (!model || !lab || !chair || !launch || model.state !== 'planned' || launch.at !== planned) return;
  const month = new Date(launch.at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  const going = launch.replaces ? modelById(launch.replaces)?.name : undefined;
  publishHeadline({
    title: `${lab.name} plans to release ${launch.name} around ${month}, according to a person who has seen the plan`,
    facts: `${lab.name} intends to bring out ${launch.name} around ${month}, a person who has seen the plan says. It would cost ${priceTag(launch)}.${going ? ` ${going} would go.` : ''} ${lab.name} had not announced it.`,
    kind: 'other',
    about: 'player',
    actorId: chair.companyId,
    importance: 0.15 + 0.3 * lab.fame,
    tags: ['ai', 'model', 'leak', model.labId],
    at
  });
  tryService('hq')?.affect(chair.companyId, {
    on: 'mood',
    by: -0.02,
    rampDays: 1,
    fadeDays: 14,
    why: `somebody told the press about ${launch.name}`
  });
  say(
    model.labId,
    model.keeper,
    `It is in the news: ${launch.name}, with the date. It was not me, and people are looking at each other.`
  );
}

export const startLeaks = (): Unsubscribe =>
  onTask('ailabs.leak', ({ id, day }, task) => leak(id, day, task.at));
