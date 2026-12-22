import { brainAvailable } from '@/brain';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { activeEmployees } from '../company';
import { grantPowers } from '../powers';
import { hasHands } from './begin';
import { hands, jobNow, startJob } from './jobs';
import { settings } from '../settings';
import type { Activity } from '../settings';
import type { Unsubscribe } from '@/contracts/common';

/* Nobody has to be asked: whoever has a reason of their own sits down and does it. */

/** All of them together, in a day. Each costs about a cent, and most people have better things to do. */
const A_DAY: Record<Activity, number> = { calm: 1, normal: 3, busy: 7 };

function roomToday(): boolean {
  const since = clock.now() - DAY;
  const own = Object.values(hands.get().jobs).filter((job) => job.unasked && job.startedAt > since);
  return own.length < A_DAY[settings.get().activity] && brainAvailable('ambient');
}

export const startAlone = (): Unsubscribe =>
  grantPowers('hands', (actor) => {
    if (!hasHands(actor) || actor.real || actor.traits.techSavvy < 0.35 || jobNow(actor.id)) return [];
    const works = activeEmployees().some(({ actorId }) => actorId === actor.id);
    if (!works && actor.relation.familiarity < 2) return [];
    if (!roomToday()) return [];
    return [
      {
        id: 'own_project',
        when: 'alone',
        weight: 0.1,
        what: 'sit down at their own computer because of an idea of their own and really do it: clone and run something the player published, look for what is broken in it, open a discussion or a pull request with a fix on Hugging Face, like it there, try the model, make a picture, finish what was left open. Out of curiosity, ambition, boredom, affection or spite. text: what exactly, with the names and addresses it takes. amount: in how many minutes they start',
        allow: ({ text }) => (text ? true : 'it has to be said what they set out to do'),
        run: ({ text = '', amount = 0 }) => {
          startJob({
            actorId: actor.id,
            goal: text,
            unasked: true,
            at: clock.now() + clamp(amount, 1, 12 * 60) * MINUTE
          });
          // What comes of it is written down when it is there.
          return '';
        }
      }
    ];
  });
