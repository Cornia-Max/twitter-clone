import { brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { notify } from '@/world/comms';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { metresBetween } from './geo';
import { dateTime, spanText, timeOf } from './localtime';
import { currentPlace, currentSpot, homePlace, outside, rememberPlace } from './state';
import { currentTrip, quickOption } from './trips';
import type {} from '@/contracts/events';
import type { Ability } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place, Visit } from '@/contracts/outside';
import type { Appointment } from './types';

/** How long people wait when nobody said until when. */
const GRACE = 40 * MINUTE;
const BUFFER = 10 * MINUTE;
/** Appointments can be kept this long before they begin: people arrive early and wait. */
const EARLY = 45 * MINUTE;

export const visits = (): Appointment[] => Object.values(outside.get().visits);
export const visitOf = (id: Id | undefined): Appointment | undefined =>
  id ? outside.get().visits[id] : undefined;

const outcomeSources = new Map<string, (visit: Visit) => Ability[]>();
export function outcomes(kind: string, abilities: (visit: Visit) => Ability[]): Unsubscribe {
  outcomeSources.set(kind, abilities);
  return () => void outcomeSources.delete(kind);
}
export const outcomesOf = (visit: Visit): Ability[] => outcomeSources.get(visit.kind)?.(visit) ?? [];

export const deadlineOf = (visit: Visit): Ms | undefined =>
  visit.until ?? (visit.at !== undefined ? visit.at + GRACE : undefined);

export const namesOf = (visit: Visit): string[] => visit.withIds.flatMap((id) => getActor(id)?.name ?? []);

const joined = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const updaters = new Set<() => void>();
/** Called when the list of open appointments changed. */
export function onVisitsChanged(listener: () => void): Unsubscribe {
  updaters.add(listener);
  return () => void updaters.delete(listener);
}
const changed = (): void => updaters.forEach((listener) => listener());
export { changed as visitsChanged };

function patch(id: Id, change: Partial<Appointment>): void {
  outside.set((s) => void (s.visits[id] && Object.assign(s.visits[id], change)));
}

function intoCalendar(visit: Appointment): Id | undefined {
  if (visit.at === undefined) return undefined;
  const names = joined(namesOf(visit));
  return tryService('calendar')?.add({
    title: visit.title,
    startsAt: visit.at,
    endsAt: Math.max(visit.at + 30 * MINUTE, Math.min(visit.until ?? visit.at + HOUR, visit.at + 3 * HOUR)),
    location: visit.byVideo
      ? 'Video call'
      : [visit.place.name, visit.place.address].filter(Boolean).join(', '),
    ...(names && { notes: `With ${names}` }),
    link: `outside:/visit/${visit.id}`,
    remindBefore: 60,
    source: 'invite'
  }).id;
}

const outOfCalendar = (visit: Appointment): void => {
  if (visit.calendarId) tryService('calendar')?.remove(visit.calendarId);
};

export function arrange(input: Omit<Visit, 'id' | 'status'>): Visit {
  const visit: Appointment = { ...input, id: newId('visit'), status: 'open' };
  visit.calendarId = intoCalendar(visit);
  outside.set((s) => void (s.visits[visit.id] = visit));
  rememberPlace(visit.place);
  notify({
    appId: 'outside',
    title: visit.title,
    body: [
      visit.at !== undefined && dateTime(visit.at, homePlace().timezone),
      visit.byVideo ? 'by video' : visit.place.name
    ]
      .filter(Boolean)
      .join(' · '),
    path: `/visit/${visit.id}`,
    group: `outside:${visit.id}`
  });
  changed();
  return visit;
}

export function amend(id: Id, change: Partial<Pick<Visit, 'withIds' | 'situation' | 'note'>>): void {
  if (visitOf(id)?.status !== 'open') return;
  patch(id, change);
  changed();
}

export function reschedule(id: Id, at: Ms): void {
  const visit = visitOf(id);
  if (!visit || visit.status !== 'open') return;
  outOfCalendar(visit);
  const span = visit.until !== undefined && visit.at !== undefined ? visit.until - visit.at : undefined;
  const moved: Appointment = {
    ...visit,
    at,
    ...(span !== undefined && { until: at + span }),
    remindedAt: undefined
  };
  moved.calendarId = intoCalendar(moved);
  patch(id, { at: moved.at, until: moved.until, remindedAt: undefined, calendarId: moved.calendarId });
  notify({
    appId: 'outside',
    title: `Moved: ${visit.title}`,
    body: `Now ${dateTime(at, homePlace().timezone)}`,
    path: `/visit/${id}`,
    group: `outside:${id}`
  });
  changed();
}

export function agreeToVideo(id: Id): void {
  const visit = visitOf(id);
  if (!visit || visit.status !== 'open' || visit.byVideo) return;
  outOfCalendar(visit);
  patch(id, { byVideo: true, calendarId: intoCalendar({ ...visit, byVideo: true }) });
  notify({
    appId: 'outside',
    title: visit.title,
    body: 'You can join by video.',
    path: `/visit/${id}`,
    group: `outside:${id}`
  });
}

export function cancel(id: Id, reason: string, by: 'player' | 'others' = 'others'): void {
  const visit = visitOf(id);
  if (!visit || visit.status !== 'open') return;
  outOfCalendar(visit);
  patch(id, { status: 'cancelled', endedAt: clock.now(), summary: reason });
  if (by === 'others')
    notify({
      appId: 'outside',
      title: `Cancelled: ${visit.title}`,
      body: reason,
      path: `/visit/${id}`,
      group: `outside:${id}`
    });
  else {
    const text = `${playerName()} called off "${visit.title}"${visit.at !== undefined ? ` planned for ${dateTime(visit.at, visit.place.timezone)}` : ''}.${reason ? ` Reason given: ${reason}` : ''}`;
    record({ text, who: visit.withIds, weight: 0.2 });
    for (const actorId of visit.withIds) noteAbout(actorId, text, -3, 0);
    if (visit.withIds.length) tryService('agency')?.stir({ actorIds: visit.withIds, about: text });
  }
  changed();
}

/** The player is there, or on the line. */
export const begin = (id: Id): void => patch(id, { status: 'here' });

export function conclude(id: Id, summary: string, status: 'done' | 'missed', at: Ms = clock.now()): void {
  const visit = visitOf(id);
  if (!visit || (visit.status !== 'open' && visit.status !== 'here')) return;
  patch(id, { status, summary, endedAt: at });
  const after = visitOf(id);
  if (after) bus.emit('visit.ended', { visit: after, summary });
  changed();
}

export const isThere = (place: Place): boolean => {
  const here = currentPlace();
  return !currentTrip() && (here.id === place.id || metresBetween(currentSpot(), place) < 60);
};

export type Readiness =
  | { state: 'ready' }
  /** Come back then. */
  | { state: 'early'; from: Ms }
  | { state: 'away' }
  | { state: 'over' };

/** Can the player walk in (or dial in) now? */
export function readiness(visit: Appointment, now: Ms = clock.now()): Readiness {
  if (visit.status === 'here') return { state: 'ready' };
  if (visit.status !== 'open') return { state: 'over' };
  if (visit.at !== undefined && now < visit.at - (visit.byVideo ? 5 * MINUTE : EARLY))
    return { state: 'early', from: visit.at - (visit.byVideo ? 5 * MINUTE : EARLY) };
  return visit.byVideo || isThere(visit.place) ? { state: 'ready' } : { state: 'away' };
}

/** The appointment that brings the player to this door now, if there is one. */
export const visitAt = (place: Place, now: Ms = clock.now()): Appointment | undefined =>
  visits()
    .filter(
      (visit) =>
        visit.status === 'open' &&
        !visit.byVideo &&
        (visit.place.id === place.id || metresBetween(visit.place, place) < 25) &&
        (visit.at === undefined || now >= visit.at - EARLY)
    )
    .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))[0];

/** When to go, so that the player gets there in time from wherever they are. */
export function leaveBy(
  visit: Appointment,
  now: Ms = clock.now()
): { at: Ms; span: Ms; mode: string } | null {
  if (visit.at === undefined || visit.byVideo || isThere(visit.place)) return null;
  const trip = currentTrip();
  if (trip && metresBetween(trip.to, visit.place) < 60) return null;
  const option = quickOption(visit.place, Math.max(now, visit.at - 2 * HOUR));
  const busy = trip ? Math.max(0, trip.arriveAt - now) : 0;
  const span = (option?.durationMs ?? 0) + busy;
  return { at: visit.at - span - BUFFER, span, mode: option?.mode ?? 'walk' };
}

const BY: Record<string, string> = {
  walk: 'on foot',
  run: 'on foot',
  cab: 'by cab',
  transit: 'by public transport',
  train: 'by train',
  flight: 'by plane'
};

/** Reminders and no-shows. Reads the clock only, so it does not matter how long nobody looked. */
export function settleVisits(now: Ms): void {
  for (const visit of visits()) {
    if (visit.status !== 'open') continue;
    const deadline = deadlineOf(visit);
    if (deadline !== undefined && now > deadline) {
      // Nobody could have come either: there are no people without Claude. The appointment waits for them.
      if (visit.withIds.length && !brainAvailable('live') && now - deadline < 7 * DAY) continue;
      miss(visit, deadline);
      continue;
    }
    if (visit.at === undefined || visit.remindedAt) continue;
    if (visit.byVideo) {
      if (now < visit.at - 5 * MINUTE) continue;
      patch(visit.id, { remindedAt: now });
      notify({
        appId: 'outside',
        title: visit.title,
        body: `Starts at ${timeOf(visit.at, currentPlace().timezone)}. Tap to join.`,
        path: `/visit/${visit.id}`,
        group: `outside:${visit.id}`,
        at: Math.max(visit.at - 5 * MINUTE, now - MINUTE)
      });
      continue;
    }
    const leave = leaveBy(visit, now);
    if (!leave || now < leave.at) continue;
    patch(visit.id, { remindedAt: now });
    const late = now + leave.span > visit.at;
    notify({
      appId: 'outside',
      title: late ? `You will be late: ${visit.title}` : `Time to leave: ${visit.title}`,
      body: `${spanText(leave.span)} ${BY[leave.mode]} to ${visit.place.name}. It starts at ${timeOf(visit.at, visit.place.timezone)}.`,
      path: `/visit/${visit.id}`,
      group: `outside:${visit.id}`
    });
  }
}

function miss(visit: Appointment, at: Ms): void {
  // Whoever came unasked was not stood up: those who sent them decide what a shut door means.
  if (visit.arrival)
    return conclude(
      visit.id,
      `Nobody answered${visit.place.kind === 'home' ? ' the door' : ''} at ${visit.place.name}.`,
      'missed',
      at
    );
  outOfCalendar(visit);
  const names = namesOf(visit);
  const when = visit.at !== undefined ? ` on ${dateTime(visit.at, visit.place.timezone)}` : '';
  const where = visit.byVideo ? 'the call' : visit.place.name;
  const summary = [
    `${playerName()} did not show up for "${visit.title}" at ${where}${when}.`,
    names.length > 0 && `${joined(names)} waited until ${timeOf(at, visit.place.timezone)}.`
  ]
    .filter(Boolean)
    .join(' ');
  record({ text: summary, who: visit.withIds, weight: 0.4, at });
  for (const actorId of visit.withIds) noteAbout(actorId, summary, -12, 1);
  notify({
    appId: 'outside',
    title: `Missed: ${visit.title}`,
    body: names.length
      ? `${joined(names)} waited until ${timeOf(at, visit.place.timezone)}.`
      : visit.place.name,
    path: `/visit/${visit.id}`,
    group: `outside:${visit.id}`,
    at
  });
  conclude(visit.id, summary, 'missed', at);
  if (visit.withIds.length) tryService('agency')?.stir({ actorIds: visit.withIds, about: summary });
}
