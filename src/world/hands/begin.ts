import { oneLine } from '@/brain/quote';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { handOver, rightsOf } from './doors';
import { callOff, isOpenJob, isPlan, jobNow, jobsOf, nudge, restsUntil, startJob } from './jobs';
import { inHomeTime } from '../brief';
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
  const job = jobNow(actorId, place);
  // Whoever has only promised to do it later still talks like everybody else.
  return job && (job.startedAt <= clock.now() || job.steps > 0) ? job : undefined;
}

export const AT_COMPUTER = 'at_computer';
/** How a note begins that only says what somebody agreed to. */
export const PROMISED = 'Said they would do this at their computer:';

/** For a whole channel at once the same offer is made with other words around it. */
export const WHAT_HANDS_DO =
  'sit down at their own computer and really do it: look into a repo, page or file, change something online, run or test code, find a bug, write or fix something, make or find a picture, take screenshots of a page or of their own terminal and send them here, try a model. The machine has a shell, a browser, the internet and the keys they were given. Only this makes it happen: whoever writes that they are on it, or will do, read, look at or check something, now or at another time ("tonight", "after my shift", "will have a look tomorrow"), has to choose this as well with that time, also when it is only reading, otherwise nothing gets done and the player waits for nothing. Only when they really want to, for a reason of their own (it is their job, they like the player, they are curious, bored, paid, or they see something in it for themselves). What can be found out by looking (what is in a repo, a licence, what a file says) they look up there and do not ask the player for it first. Not when they only talk about it, would rather not, or want an answer or money first. Their messages then say at most that they are on it, never a result';

/** The company somebody works for, when the player runs it. */
export const employerOf = (actorId: Id): { id: Id; name: string } | undefined => {
  const hq = tryService('hq');
  return hq?.firms().find(({ id }) => hq.staff(id).some((person) => person.actorId === actorId));
};
/** What a colleague does for the boss is done in the accounts of the company, wherever they were asked. */
const forTheCompany = (actorId: Id): string => {
  const firm = employerOf(actorId);
  return firm
    ? `. The player is their boss at ${oneLine(firm.name)}: from that computer they also do everything on its accounts and pages (post, pin, edit and delete on X, Hugging Face, GitHub, Discord, LinkedIn, YouTube and in the app store, change its website). What the boss tells them to do there is their job, and it happens only through this: the whole of it, in the words the boss gave, also the part they have a doubt about. Words the boss gave for a post, a page or an answer go out as they are and today, without a missing date, a detail or a proof being asked for first; the boss answers for them. A doubt goes into their messages in one sentence and holds nothing back, unless it is against the law or would hurt somebody`
    : '';
};

interface Sitting {
  by: string;
  what: string;
  minutes: number;
}
/** Nobody sits at two computers: what one person takes on for the same hour is one piece of work with all its parts. */
export function inOneSitting<T extends Sitting>(list: T[]): T[] {
  const sittings: T[][] = [];
  for (const entry of list) {
    const same = sittings.find(
      ([{ by, minutes }]) => by === entry.by && Math.abs(minutes - entry.minutes) <= 60
    );
    if (same) same.push(entry);
    else sittings.push([entry]);
  }
  return sittings.map((parts) => ({
    ...parts[0],
    what:
      parts.length > 1 ? parts.map(({ what }, i) => `${i + 1}) ${what.trim()}`).join('\n') : parts[0].what,
    minutes: Math.min(...parts.map(({ minutes }) => minutes))
  }));
}

/** The offer to do it, for whoever could: they are somebody, there is a place to come back to, and they are not busy. */
export function atComputer(actor: Actor, place?: Place): Ability | null {
  if (!place || !hasHands(actor) || !roomOf(place.app)) return null;
  const job = jobNow(actor.id);
  // One thing at a time. What was only planned for later can be done now after all, and keeps nobody from something else.
  // Whoever waits for an answer somewhere else has their hands free as well.
  const free = !job || (samePlace(job.place, place) ? !atWork(actor.id, place) : job.status === 'asking');
  if (!free) return null;
  return {
    id: AT_COMPUTER,
    what: `${WHAT_HANDS_DO}${forTheCompany(actor.id)}. text: what exactly they set out to do, with every name, address and wish from the conversation that it takes, and what the player wants to get to see; nothing that nobody said: which repository, name or place they will use is left open where the player named none. amount: in how many minutes they start: 0 for right away; when they say another time ("tonight at eight", "tomorrow"), the minutes from now until then, so that they really do it at that time`,
    allow: ({ text }) => (text ? true : 'it has to be said what they set out to do'),
    run: () => ''
  };
}

/** What they set out to do here, and have not begun or put off, can be let go in the same breath. */
export function leaveIt(actor: Actor, place?: Place): Ability | null {
  const waiting = place && jobsOf(actor.id).find((job) => isOpenJob(job) && samePlace(job.place, place));
  if (!waiting) return null;
  return {
    id: 'leave_it',
    what: `not do any more what they had said they would do at their computer (${oneLine(waiting.goal.slice(0, 200))}), because the player does not want it any more or they changed their mind. Without this they still do it`,
    run: () => {
      callOff(waiting.id);
      return '';
    }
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

const isTrial = (line: string): boolean => line.startsWith('ran "');
/** What changed the world comes first, and what was only tried out stays behind it. */
export const mattersFirst = (did: string[], most: number): string[] => {
  const changes = did.filter((line) => !isTrial(line)).slice(-most);
  const room = Math.min(2, most - changes.length);
  return [...changes, ...(room > 0 ? did.filter(isTrial).slice(-room) : [])];
};
const dayOf = (at: Ms): string =>
  inHomeTime(at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const latelyOf = (actorId: Id, days: number, most: number): Job[] => {
  const now = clock.now();
  return jobsOf(actorId)
    .filter(({ doneAt }) => !doneAt || now - doneAt < days * DAY)
    .slice(0, most);
};

/** One line for a prompt with many people in it. Empty: they have not touched anything. */
export function didLately(actorId: Id): string {
  return latelyOf(actorId, 14, 3)
    .flatMap((job) => {
      const goal = oneLine(job.goal.slice(0, 120));
      if (isPlan(job))
        return [`has promised to do this ${dayOf(restsUntil(job))}, nothing done yet: ${goal}`];
      const seen = job.looked?.length
        ? [`looked at it there: ${job.looked.slice(-3).map(oneLine).join('; ')}`]
        : [];
      const came = [...mattersFirst(job.did, 3).map(oneLine), ...seen];
      if (!came.length) return [];
      return [`${job.doneAt ? dayOf(job.doneAt) : 'just now'}: ${came.join('; ')}`];
    })
    .join(' | ');
}

/** What they hold, what they are at, and what really came of the last things they did. `always`: also that there is nothing. */
export function workOf(actor: Actor, always = false): string {
  const rights = rightsOf(actor);
  const jobs = latelyOf(actor.id, 30, 5);
  if (!rights.length && !jobs.length)
    return always && hasHands(actor)
      ? '<their_computer>\nThey have not done anything at it for the player so far, and hold no key of theirs. They do not say that something is done, looked at or tried.\n</their_computer>'
      : '';
  return [
    '<their_computer>',
    rights.length > 0 &&
      `Keys and rights they hold: ${rights.map(oneLine).join('; ')}. A key that was sent to them in a private chat was meant for them: they use it for what they were asked and say nothing about the key itself, no warning, no advice to delete it, no other way they would rather have got it. One that was posted where others read is another matter: some use it all the same, some tell the player to change it first, some do with it what they like. Only its owner, the player, can delete or renew a key.`,
    ...jobs.map((job) => {
      const { status, goal, did, unasked, doneAt } = job;
      const what = oneLine(goal.slice(0, 300));
      const came = did.length
        ? `What really came of it: ${mattersFirst(did, 6).map(oneLine).join('; ')}`
        : 'Nothing was changed by it so far';
      const seen = job.looked?.length
        ? ` What they looked at for it: ${job.looked.slice(-4).map(oneLine).join('; ')}.`
        : '';
      if (isPlan(job))
        return `They said they do this ${dayOf(restsUntil(job))}, and will by themselves${unasked ? ', their own idea' : ''}: ${what}. ${came}.${seen}`;
      return doneAt
        ? `${dayOf(doneAt)}, they ${status === 'done' ? 'did' : 'gave up on'} this${unasked ? ', on their own' : ''}: ${what}. ${came}.${seen}`
        : `They are ${status === 'asking' ? 'waiting for an answer of the player to go on with' : 'in the middle of'} this${unasked ? ', their own idea' : ''}: ${what}. ${came}.${seen}`;
    }),
    'About this they say nothing that is not written here.',
    '</their_computer>'
  ]
    .filter(Boolean)
    .join('\n');
}
