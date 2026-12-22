import { DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { hoursRuleOf } from './kinds';
import { hourAt } from './travel';
import type { Ms } from '@/contracts/common';
import type { Place } from '@/contracts/outside';
import type { HoursRule } from './kinds';

/** Opening and closing hour (past 24 is after midnight) per weekday, Sunday first. Null: closed. */
type Week = ([number, number] | null)[];
const all = (open: number, close: number): Week => Array.from({ length: 7 }, () => [open, close]);
const working = (open: number, close: number, saturday: [number, number] | null = null): Week => [
  null,
  ...Array.from({ length: 5 }, (): [number, number] => [open, close]),
  saturday
];

const RULES: Record<Exclude<HoursRule, 'always'>, Week> = {
  coffee: [[8, 17], ...Array.from({ length: 5 }, (): [number, number] => [7, 18.5]), [8, 18]],
  restaurant: [[11, 21], ...Array.from({ length: 4 }, (): [number, number] => [11, 22]), [11, 23], [11, 23]],
  bar: [[14, 24], ...Array.from({ length: 4 }, (): [number, number] => [15, 25]), [15, 26], [13, 26]],
  shop: [[11, 18], ...Array.from({ length: 5 }, (): [number, number] => [10, 19]), [10, 19]],
  grocery: all(7, 22),
  office: working(9, 17.5),
  bank: working(9, 17, [9, 13]),
  court: working(8.5, 16.5),
  culture: [[11, 17], null, ...Array.from({ length: 5 }, (): [number, number] => [10, 18])],
  evening: all(13, 24),
  transit: all(5, 24.5),
  daylight: all(6, 22),
  gym: all(6, 22)
};

export interface OpenState {
  open: boolean;
  /** When that changes. Absent for places that never close. */
  changesAt?: Ms;
}

/** Plausible opening hours: the usual ones for this kind of place, a little different everywhere, never changing. */
export function weekOf(place: Place): Week | 'always' {
  const rule = hoursRuleOf(place);
  if (rule === 'always') return 'always';
  const r = rng(`hours:${place.id}`);
  const fixed = rule === 'office' || rule === 'bank' || rule === 'court' || rule === 'daylight';
  const early = fixed ? 0 : r.pick([-1, -0.5, 0, 0, 0, 0.5]);
  const late = fixed ? 0 : r.pick([-1, -0.5, 0, 0, 0.5, 1]);
  return RULES[rule].map((day) => day && [day[0] + early, day[1] + late]);
}

const weekdayAt = (at: Ms, timezone: string): number =>
  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(
    new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: timezone || 'UTC' }).format(at)
  );

export function openAt(place: Place, now: Ms): OpenState {
  const week = weekOf(place);
  if (week === 'always') return { open: true };
  const zone = place.timezone;
  const midnight = now - hourAt(now, zone) * HOUR;
  const today = weekdayAt(now, zone);
  // Yesterday first: a bar may still be open from the evening before.
  for (let i = -1; i <= 7; i++) {
    const day = week[(today + i + 7) % 7];
    if (!day) continue;
    const opens = midnight + i * DAY + day[0] * HOUR;
    const closes = midnight + i * DAY + day[1] * HOUR;
    if (now < opens) return { open: false, changesAt: opens };
    if (now < closes) return { open: true, changesAt: closes };
  }
  return { open: false };
}

const clockText = (at: Ms, timezone: string): string =>
  new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: timezone || 'UTC' })
    .format(at + 500)
    .replace(':00', '');

/** 'Closes 11 PM', 'Opens 9 AM Mon', like on a map. */
export function hoursText(place: Place, now: Ms): { open: boolean; label: string; detail?: string } {
  const { open, changesAt } = openAt(place, now);
  if (!changesAt) return open ? { open, label: 'Open 24 hours' } : { open, label: 'Closed' };
  const time = clockText(changesAt, place.timezone);
  if (open)
    return changesAt - now < HOUR
      ? { open, label: 'Closes soon', detail: time }
      : { open, label: 'Open', detail: `Closes ${time}` };
  const day = weekdayAt(changesAt, place.timezone) === weekdayAt(now, place.timezone);
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: place.timezone || 'UTC' });
  return { open, label: 'Closed', detail: `Opens ${time}${day ? '' : ` ${name.format(changesAt)}`}` };
}

export function weekText(place: Place): { day: string; hours: string }[] {
  const week = weekOf(place);
  const at = (hour: number): string => {
    const h = ((hour % 24) + 24) % 24;
    const minutes = Math.round((h % 1) * 60);
    return `${Math.floor(h) % 12 || 12}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
  };
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day, i) => {
    const hours = week === 'always' ? 'always' : week[i];
    return {
      day,
      hours: hours === 'always' ? 'Open 24 hours' : hours ? `${at(hours[0])}\u2013${at(hours[1])}` : 'Closed'
    };
  });
}
