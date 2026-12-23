import { clock, DAY, HOUR } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

/*
 * A day and an hour that somebody names in a message and that has to stand in the calendar as well. Hours counted from
 * now go wrong as soon as the message arrives later than it was written.
 */

/** 'YYYY-MM-DD HH:MM' on the clock of that place. */
export const clockAt = (at: Ms, timeZone?: string): string =>
  new Date(at).toLocaleString('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' });

const WHEN = /^\W*(?:when\s*:\s*)?(\d{4}-\d{2}-\d{2})[T\s,]+(\d{1,2}):(\d{2})[\s.;,)"]*/i;

/** What a power that makes an appointment asks for at the beginning of its text. */
export const askWhen = (city: string, timeZone?: string): string =>
  `first "When: YYYY-MM-DD HH:MM", the very day and hour your message names, on the clock in ${city}, where it is ${new Date(clock.now()).toLocaleDateString('en-US', { weekday: 'long', timeZone })}, ${clockAt(clock.now(), timeZone)} now`;

/** The moment, and the text without it. */
export function readWhen(text: string, timeZone?: string): { at?: Ms; rest: string } {
  const [found, day, hour, minute] = WHEN.exec(text) ?? [];
  const asked = Date.parse(`${day}T${hour?.padStart(2, '0')}:${minute}:00Z`);
  if (!found || Number.isNaN(asked)) return { rest: text.trim() };
  let at = asked;
  for (let turn = 0; turn < 2; turn++)
    at += asked - Date.parse(`${clockAt(at, timeZone).replace(' ', 'T')}:00Z`);
  return { at, rest: text.slice(found.length).trim() };
}

/** Whether anybody could come then. The sentence goes back to whoever proposed it. */
export function canCome(text: string, timeZone?: string): true | string {
  const { at } = readWhen(text, timeZone);
  if (!at) return 'say when, as "When: YYYY-MM-DD HH:MM"';
  return at > clock.now() + HOUR / 2 && at < clock.now() + 60 * DAY
    ? true
    : 'that is no time at which anybody could come';
}
