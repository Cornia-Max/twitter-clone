import { rng } from '@/kernel/rng';
import { getActor } from '../actors';
import { bankingPlace } from './countries';
import { pay } from './state';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id } from '@/contracts/common';

/*
 * What people have in their own account. Most live from month to month, a few have a cushion, and it goes with what they
 * do and where: nobody in here is rich because it would suit the scene.
 */

/** What such work brings home in a month in the United States, in dollars. The first that fits counts. */
const WORK: [RegExp, number][] = [
  [
    /\b(ceo|cto|cfo|coo|president|partner at|managing director|vp|vice president|surgeon|investor)\b/i,
    13_000
  ],
  [/founder|entrepreneur|head of|director|lawyer|attorney|physician|doctor|dentist|pilot/i, 8_500],
  [
    /engineer|develop|scientist|researcher|architect|product manager|data|security|quant|analyst|professor/i,
    7_500
  ],
  [/student|intern|unemployed|between jobs|pupil/i, 900],
  [/retired|pension/i, 2_300],
  [/barista|waiter|waitress|cashier|cook|cleaner|driver|courier|retail|warehouse|guard|farm/i, 2_500],
  [/freelanc|artist|music|writer|photograph|stream|design|video|editor|producer/i, 3_600]
];
const COUNTRY: Record<string, number> = {
  'United States': 1,
  Canada: 0.8,
  Australia: 0.85,
  Singapore: 0.9,
  Japan: 0.6,
  'South Korea': 0.6,
  Jamaica: 0.28,
  India: 0.2,
  Nigeria: 0.12,
  Ghana: 0.14,
  Kenya: 0.16,
  Pakistan: 0.12,
  Bangladesh: 0.12,
  Egypt: 0.13,
  Ukraine: 0.2,
  Philippines: 0.18,
  Indonesia: 0.18,
  Vietnam: 0.18,
  Thailand: 0.25,
  Turkey: 0.25,
  Brazil: 0.25,
  Mexico: 0.28,
  Argentina: 0.25,
  Colombia: 0.22,
  Poland: 0.45,
  Romania: 0.4,
  Greece: 0.42,
  Portugal: 0.45
};

/** Hardly anybody has more than a few months of pay lying in a current account. */
function savings(actor: Actor): Cents {
  const { occupation = '', headline = '', age = 30, location } = actor;
  const month =
    (WORK.find(([work]) => work.test(occupation || headline))?.[1] ?? 3_300) *
    (COUNTRY[bankingPlace({ location }).country] ?? 0.65);
  const r = rng(`means:${actor.id}`);
  const months = Math.min(18, Math.exp(r.gauss(age < 24 ? -1.1 : age > 45 ? 0.2 : -0.4, 1)));
  return Math.round(month * months * 100) + r.int(0, 99);
}

/** What somebody has of their own right now: always the same, plus what the player gave them, less what they gave back. */
export function meansOf(actorId: Id): Cents {
  const { means, got } = pay.get();
  const actor = getActor(actorId);
  const own = means[actorId] ?? (actor ? savings(actor) : 0);
  return Math.max(0, own + (got[actorId]?.cents ?? 0));
}

/** The player has learnt it: a new job later on does not change what was in there. */
export function keepMeans(actorId: Id): void {
  const actor = getActor(actorId);
  if (actor && pay.get().means[actorId] === undefined)
    pay.set((s) => void (s.means[actorId] = savings(actor)));
}
