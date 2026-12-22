import { oneLine } from '@/brain/quote';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { handOver, rightsOf } from './doors';
import { callOff, jobNow, jobsOf, nudge, startJob } from './jobs';
import { roomOf } from './rooms';
import type { Ability, AbilityArgs, Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Job, Place } from '@/contracts/hands';

/* How somebody who talks with the player comes to do something: they decide it while they answer. */

export { callOff, handOver, nudge };

/** A company has no hands, its people have. */
export const hasHands = (actor: Actor): boolean =>
  actor.simulatable && actor.kind !== 'org' && actor.kind !== 'service';

const samePlace = (a: Place | undefined, b: Place): boolean => a?.app === b.app && a.ref === b.ref;
/** What they are doing right now for the player in this very chat. */
export function atWork(actorId: Id, place: Place): Job | undefined {
  const job = jobNow(actorId);
  // Whoever has only promised to do it later still talks like everybody else.
  return job && samePlace(job.place, place) && (job.startedAt <= clock.now() || job.steps > 0)
    ? job
    : undefined;
}

export const AT_COMPUTER = 'at_computer';

/** For a whole channel at once the same offer is made with other words around it. */
export const WHAT_HANDS_DO =
  'sit down at their own computer and really do it: look into a repo, page or file, change something online, run or test code, find a bug, write or fix something, make or find a picture, take screenshots of a page or of their own terminal and send them here, try a model. The machine has a shell, a browser, the internet and the keys they were given. Only this makes it happen: whoever writes that they are on it, or will do, look at or check something now, has to choose this as well, otherwise nothing gets done and the player waits for nothing. Only when they really want to, now, for a reason of their own (it is their job, they like the player, they are curious, bored, paid, or they see something in it for themselves). What can be found out by looking (what is in a repo, a licence, what a file says) they look up there and do not ask the player for it first. Not when they only talk about it, would rather not, want an answer or money first, or would do it another day. Their messages then say at most that they are on it, never a result';

/** The offer to do it, for whoever could: they are somebody, there is a place to come back to, and they are not busy. */
export function atComputer(actor: Actor, place?: Place): Ability | null {
  if (!place || !hasHands(actor) || !roomOf(place.app)) return null;
  const job = jobNow(actor.id);
  // One thing at a time. What was only planned for later can be done now after all.
  if (job && !(samePlace(job.place, place) && !atWork(actor.id, place))) return null;
  return {
    id: AT_COMPUTER,
    what: `${WHAT_HANDS_DO}. text: what exactly they set out to do, with every name, address and wish from the conversation that it takes, and what the player wants to get to see. amount: in how many minutes they start, 0 for right away`,
    allow: ({ text }) => (text ? true : 'it has to be said what they set out to do'),
    run: () => ''
  };
}

export const sitDown = (
  actorId: Id,
  { text = '', amount = 0 }: AbilityArgs,
  delayMs: Ms,
  place?: Place
): Job =>
  startJob({
    actorId,
    goal: text,
    place,
    // Their answer lands first.
    at: clock.now() + delayMs + Math.max(4 * SECOND, clamp(amount, 0, 7 * 24 * 60) * MINUTE)
  });

/** What they hold, what they are at, and what really came of the last things they did. `always`: also that there is nothing. */
export function workOf(actor: Actor, always = false): string {
  const rights = rightsOf(actor);
  const now = clock.now();
  const jobs = jobsOf(actor.id)
    .filter(
      ({ status, doneAt = now }) => status === 'working' || status === 'asking' || now - doneAt < 5 * DAY
    )
    .slice(0, 4);
  if (!rights.length && !jobs.length)
    return always && hasHands(actor)
      ? '<their_computer>\nThey have not done anything at it for the player so far, and hold no key of theirs. They do not say that something is done, looked at or tried.\n</their_computer>'
      : '';
  return [
    '<their_computer>',
    rights.length > 0 &&
      `Keys and rights they hold: ${rights.map(oneLine).join('; ')}. Among people who work together or know each other it is normal to send a key in a private chat, and it is meant for them: they use it for what they were asked, with half a sentence about it at most, and nobody makes changing it a condition or gives a lecture. One that was posted where others read is another matter: some use it all the same, some tell the player to change it first, some do with it what they like.`,
    ...jobs.map(({ status, goal, did, unasked }) => {
      const what = oneLine(goal.slice(0, 300));
      const came = did.length
        ? `What really came of it so far: ${did.map(oneLine).join('; ')}`
        : 'Nothing has come of it so far';
      return status === 'working' || status === 'asking'
        ? `They are ${status === 'asking' ? 'waiting for an answer of the player to go on with' : 'in the middle of'} this${unasked ? ', their own idea' : ''}: ${what}. ${came}.`
        : `They ${status === 'done' ? 'did' : 'gave up on'} this lately${unasked ? ', on their own' : ''}: ${what}. ${came}.`;
    }),
    'About this they say nothing that is not written here.',
    '</their_computer>'
  ]
    .filter(Boolean)
    .join('\n');
}
