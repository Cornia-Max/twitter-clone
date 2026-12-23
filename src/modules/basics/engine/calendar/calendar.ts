import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, WEEK } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { getPlayer, playerName } from '@/world/player';
import { allContacts, ownCard } from '../contacts';
import {
  addDays,
  clockText,
  dayAt,
  dayOfUtc,
  dayText,
  daysBetween,
  deviceZone,
  minutesAt,
  momentOf,
  utcOf
} from '../time';
import { countryName, holidaysBetween } from './holidays';
import { occurrences } from './recurrence';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { CalendarEvent } from '@/contracts/system';
import type { Day } from '../time';
import type { Rule } from './recurrence';

export type Response = 'yes' | 'no' | 'maybe' | 'pending';

export interface Guest {
  email: string;
  name?: string;
  actorId?: Id;
  response: Response;
  /** What they wrote with their answer. */
  note?: string;
}

export interface StoredEvent {
  id: Id;
  kind: 'event' | 'task';
  title: string;
  /** All-day events are stored from midnight to midnight UTC and mean the same days everywhere. */
  startsAt: Ms;
  endsAt: Ms;
  allDay?: boolean;
  /** Where the wall clock is on which it repeats. */
  zone: string;
  location?: string;
  notes?: string;
  link?: string;
  /** Minutes before the start; for all-day events counted from midnight, so 9 in the morning is -540. */
  reminders: number[];
  source: 'player' | 'invite';
  color?: string;
  rule?: Rule;
  /** Days on which it does not happen, or happens as an event of its own. */
  except?: Day[];
  guests?: Guest[];
  /** The player's answer to an invitation. */
  response?: Response;
  /** Tasks: days on which it was ticked off. */
  done?: Day[];
  busy?: boolean;
  createdAt: Ms;
}

/** One time an event happens. */
export interface Occurrence {
  key: string;
  event: StoredEvent;
  /** The day in the event's own time zone, by which exceptions are kept. */
  ruleDay: Day;
  startsAt: Ms;
  endsAt: Ms;
  /** First and last day as the reader sees them. */
  day: Day;
  lastDay: Day;
  allDay: boolean;
  kind: 'event' | 'task' | 'holiday' | 'birthday';
  title: string;
  color: string;
  done?: boolean;
}

export type Layer = 'events' | 'tasks' | 'birthdays' | 'holidays';
export type View = 'schedule' | 'day' | '3day' | 'week' | 'month' | 'year';

export const COLORS: [name: string, hex: string][] = [
  ['Radicchio', '#AD1457'],
  ['Cherry Blossom', '#D81B60'],
  ['Tomato', '#D50000'],
  ['Flamingo', '#E67C73'],
  ['Tangerine', '#F4511E'],
  ['Pumpkin', '#EF6C00'],
  ['Mango', '#F09300'],
  ['Banana', '#F6BF26'],
  ['Citron', '#E4C441'],
  ['Avocado', '#C0CA33'],
  ['Pistachio', '#7CB342'],
  ['Sage', '#33B679'],
  ['Basil', '#0B8043'],
  ['Eucalyptus', '#009688'],
  ['Peacock', '#039BE5'],
  ['Cobalt', '#4285F4'],
  ['Blueberry', '#3F51B5'],
  ['Lavender', '#7986CB'],
  ['Wisteria', '#B39DDB'],
  ['Amethyst', '#9E69AF'],
  ['Grape', '#8E24AA'],
  ['Cocoa', '#795548'],
  ['Graphite', '#616161'],
  ['Birch', '#A79B8E']
];
/** What an event itself can be coloured with. */
export const EVENT_COLORS = [
  'Tomato',
  'Flamingo',
  'Tangerine',
  'Banana',
  'Sage',
  'Basil',
  'Peacock',
  'Blueberry',
  'Lavender',
  'Grape',
  'Graphite'
].map((name) => COLORS.find(([n]) => n === name) as [string, string]);

export const calendar = createSlice('basics_calendar', () => ({
  events: {} as Record<Id, StoredEvent>,
  hidden: [] as Layer[],
  colors: { events: '#039BE5', tasks: '#3F51B5', birthdays: '#7CB342', holidays: '#0B8043' } as Record<
    Layer,
    string
  >,
  view: 'schedule' as View,
  /** null follows the country. */
  weekStart: null as number | null,
  weekNumbers: false,
  hour24: false,
  /** Observances besides the days off. */
  observances: true,
  showDeclined: true,
  duration: 60,
  reminder: 30 as number | null,
  allDayReminder: null as number | null,
  /** A second clock beside the grid. */
  secondZone: null as string | null,
  trash: [] as { event: StoredEvent; at: Ms }[]
}));

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** The player answered an invitation. */
    'calendar.responded': { event: CalendarEvent; response: Response };
  }
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    'basics.calendar.remind': { eventId: Id; day: Day; before: number };
    'basics.calendar.guests': { eventId: Id };
  }
}

export const homeCountry = (): string => getPlayer()?.home.countryCode ?? 'US';
const SUNDAY = [
  'US',
  'CA',
  'MX',
  'BR',
  'CO',
  'JP',
  'KR',
  'TW',
  'HK',
  'IN',
  'IL',
  'PH',
  'TH',
  'ID',
  'ZA',
  'KE',
  'PK',
  'SA'
];
const SATURDAY = ['AE', 'EG', 'QA', 'KW', 'BH', 'OM', 'DZ', 'JO', 'IQ'];
export function weekStartsOn(): number {
  const { weekStart } = calendar.get();
  const country = homeCountry();
  return weekStart ?? (SUNDAY.includes(country) ? 0 : SATURDAY.includes(country) ? 6 : 1);
}

/* ------------------------------------------------- reading it out ------------------------------------------------- */

const span = (event: StoredEvent): Ms => Math.max(0, event.endsAt - event.startsAt);
export const firstDay = (event: StoredEvent): Day =>
  event.allDay ? dayOfUtc(event.startsAt) : dayAt(event.startsAt, event.zone);

/** The event as it happens on one of its days. */
export function occurrenceOn(event: StoredEvent, ruleDay: Day, zone = deviceZone()): Occurrence {
  const { colors } = calendar.get();
  const length = span(event);
  const base = {
    key: `${event.id}@${ruleDay}`,
    event,
    ruleDay,
    allDay: !!event.allDay,
    kind: event.kind,
    title: event.title || (event.kind === 'task' ? '(No title)' : '(No title)'),
    color: event.color ?? (event.kind === 'task' ? colors.tasks : colors.events),
    ...(event.kind === 'task' && { done: event.done?.includes(ruleDay) ?? false })
  };
  if (event.allDay) {
    const days = Math.max(1, Math.round(length / DAY));
    const lastDay = addDays(ruleDay, days - 1);
    return {
      ...base,
      day: ruleDay,
      lastDay,
      startsAt: momentOf(ruleDay, 0, zone),
      endsAt: momentOf(addDays(ruleDay, days), 0, zone)
    };
  }
  // It repeats by the wall clock of its own zone, so 9 o'clock stays 9 o'clock when the clocks change.
  const startsAt = event.rule
    ? momentOf(ruleDay, minutesAt(event.startsAt, event.zone), event.zone)
    : event.startsAt;
  const endsAt = startsAt + length;
  return {
    ...base,
    startsAt,
    endsAt,
    day: dayAt(startsAt, zone),
    lastDay: dayAt(length ? endsAt - 1 : endsAt, zone)
  };
}

/** All of an event's occurrences that touch these days. */
export function occurrencesOf(event: StoredEvent, from: Day, to: Day, zone = deviceZone()): Occurrence[] {
  // One day of margin for the time zones, and as many as the event is long.
  const margin = Math.ceil(span(event) / DAY) + 1;
  return occurrences(firstDay(event), event.rule, addDays(from, -margin), addDays(to, 1), event.except)
    .map((day) => occurrenceOn(event, day, zone))
    .filter(({ day, lastDay }) => lastDay >= from && day <= to);
}

const byTime = (a: Occurrence, b: Occurrence): number =>
  a.day.localeCompare(b.day) ||
  Number(b.allDay) - Number(a.allDay) ||
  a.startsAt - b.startsAt ||
  b.endsAt - a.endsAt;

/** Everything the calendar shows between two days, both included. */
export function between(from: Day, to: Day, zone = deviceZone()): Occurrence[] {
  const state = calendar.get();
  const { hidden, colors } = state;
  const found: Occurrence[] = [];
  for (const event of Object.values(state.events)) {
    if (hidden.includes(event.kind === 'task' ? 'tasks' : 'events')) continue;
    if (event.response === 'no' && !state.showDeclined) continue;
    found.push(...occurrencesOf(event, from, to, zone));
  }
  if (!hidden.includes('holidays'))
    for (const holiday of holidaysBetween(homeCountry(), from, to))
      if (holiday.public || state.observances)
        found.push(
          special('holiday', `holiday:${holiday.name}`, holiday.name, holiday.day, colors.holidays, zone, {
            notes: `${holiday.public ? 'Public holiday' : 'Observance'}\nHolidays in ${countryName(homeCountry())}`
          })
        );
  if (!hidden.includes('birthdays')) {
    const me = ownCard();
    for (const { id, name, birthday } of [...allContacts(), ...(me ? [me] : [])]) {
      const [, year, month, date] = /^(\d{4}|-)-(\d\d)-(\d\d)$/.exec(birthday ?? '') ?? [];
      if (!month) continue;
      const first = `${year === '-' ? '1904' : year}-${month}-${date}`;
      for (const day of occurrences(first, { freq: 'year', every: 1 }, from, to)) {
        const age = Number(day.slice(0, 4)) - Number(year);
        found.push(
          special(
            'birthday',
            `birthday:${id}`,
            id === 'me' ? 'Happy birthday!' : `${name}'s birthday`,
            day,
            colors.birthdays,
            zone,
            { notes: year !== '-' && age > 0 ? `Turns ${age}` : undefined }
          )
        );
      }
    }
  }
  return found.sort(byTime);
}

function special(
  kind: 'holiday' | 'birthday',
  id: string,
  title: string,
  day: Day,
  color: string,
  zone: string,
  more: Partial<StoredEvent>
): Occurrence {
  const startsAt = momentOf(day, 0, zone);
  const endsAt = momentOf(addDays(day, 1), 0, zone);
  const event: StoredEvent = {
    id,
    kind: 'event',
    title,
    startsAt: utcOf(day),
    endsAt: utcOf(day) + DAY,
    allDay: true,
    zone,
    reminders: [],
    source: 'player',
    createdAt: 0,
    ...more
  };
  return {
    key: `${id}@${day}`,
    event,
    ruleDay: day,
    startsAt,
    endsAt,
    day,
    lastDay: day,
    allDay: true,
    kind,
    title,
    color
  };
}

/* ----------------------------------------------------- changes ---------------------------------------------------- */

export type EventInput = Omit<StoredEvent, 'id' | 'createdAt'>;
export type Scope = 'this' | 'following' | 'all';

export function addEvent(input: EventInput): StoredEvent {
  const event: StoredEvent = { ...input, id: newId('event'), createdAt: clock.now() };
  store(event);
  return event;
}

function store(event: StoredEvent): void {
  calendar.set((s) => void (s.events[event.id] = event));
  planReminders(event);
  if (
    event.source === 'player' &&
    event.guests?.some(({ response, actorId }) => actorId && response === 'pending')
  )
    schedule('basics.calendar.guests', { eventId: event.id }, { in: 4 * MINUTE, key: `guests:${event.id}` });
}

/** The day before a day, as the last one of a rule. */
const cutBefore = (rule: Rule, day: Day): Rule => {
  const { count: _count, ...rest } = rule;
  return { ...rest, until: addDays(day, -1) };
};

/**
 * Changes an event. `input` describes the occurrence on `day` as it should be; `scope` says for which of a repeating
 * event's days that holds. Returns the event that has this day now.
 */
export function editEvent(id: Id, day: Day, input: EventInput, scope: Scope = 'all'): StoredEvent {
  const event = calendar.get().events[id];
  if (!event) return addEvent(input);
  const first = firstDay(event);
  if (!event.rule || (scope === 'following' && day === first)) return replace(event, input);
  if (scope === 'this') {
    store({ ...event, except: [...(event.except ?? []), day] });
    return addEvent({ ...input, rule: undefined, except: undefined });
  }
  if (scope === 'following') {
    store({ ...event, rule: cutBefore(event.rule, day) });
    // What is left of a number of times goes on with the new half.
    const passed = event.rule.count ? occurrences(first, event.rule, first, addDays(day, -1)).length : 0;
    const { rule } = input;
    return addEvent({
      ...input,
      except: event.except?.filter((d) => d >= day),
      rule: rule?.count && rule.count === event.rule.count ? { ...rule, count: rule.count - passed } : rule
    });
  }
  // The first day moves by as much as this one was moved.
  const shift = daysBetween(day, firstDay({ ...event, ...input }));
  const zone = input.allDay ? 'UTC' : input.zone;
  const length = input.endsAt - input.startsAt;
  const startsAt = momentOf(addDays(first, shift), input.allDay ? 0 : minutesAt(input.startsAt, zone), zone);
  return replace(event, {
    ...input,
    startsAt,
    endsAt: startsAt + length,
    except: event.except?.map((d) => addDays(d, shift))
  });
}

function replace(event: StoredEvent, input: EventInput): StoredEvent {
  const next: StoredEvent = { ...input, id: event.id, createdAt: event.createdAt };
  store(next);
  return next;
}

export function removeEvent(id: Id, day?: Day, scope: Scope = 'all'): void {
  const event = calendar.get().events[id];
  if (!event) return;
  if (event.rule && day && scope === 'this')
    return store({ ...event, except: [...(event.except ?? []), day] });
  if (event.rule && day && scope === 'following' && day > firstDay(event))
    return store({ ...event, rule: cutBefore(event.rule, day) });
  calendar.set((s) => {
    delete s.events[id];
    s.trash = [{ event, at: clock.now() }, ...s.trash]
      .filter(({ at }) => clock.now() - at < 30 * DAY)
      .slice(0, 100);
  });
  for (const before of event.reminders) cancelTask(reminderKey(id, before));
  cancelTask(`guests:${id}`);
  for (const guest of event.guests ?? [])
    if (guest.actorId && event.startsAt > clock.now() && guest.response !== 'no')
      noteAbout(guest.actorId, `${playerName()} cancelled "${event.title}" (${whenOf(event)}).`);
}

export function restoreEvent(id: Id): void {
  const found = calendar.get().trash.find(({ event }) => event.id === id);
  if (!found) return;
  calendar.set((s) => void (s.trash = s.trash.filter(({ event }) => event.id !== id)));
  store(found.event);
}

export function toggleDone(id: Id, day: Day): void {
  calendar.set((s) => {
    const event = s.events[id];
    if (event)
      event.done = event.done?.includes(day)
        ? event.done.filter((d) => d !== day)
        : [...(event.done ?? []), day];
  });
}

export function respond(id: Id, response: Response): void {
  const event = calendar.get().events[id];
  if (!event || event.response === response) return;
  calendar.set((s) => void (s.events[id].response = response));
  planReminders(calendar.get().events[id]);
  bus.emit('calendar.responded', { event: publicEvent(occurrenceOn(event, firstDay(event))), response });
}

export const whenOf = (event: StoredEvent, zone = deviceZone()): string => {
  const { day, startsAt, allDay } = occurrenceOn(event, firstDay(event), zone);
  return `${dayText(day, { weekday: 'long', month: 'long', day: 'numeric' })}${allDay ? '' : `, ${clockText(startsAt, zone)}`}`;
};

/* ---------------------------------------------------- reminders --------------------------------------------------- */

const reminderKey = (id: Id, before: number): string => `calendar:${id}:${before}`;
const LONG = 400;

/** Plans the next reminder of each kind. When it has fired, the one after it is planned. */
function planReminders(event: StoredEvent, after = clock.now()): void {
  for (const before of new Set([
    ...event.reminders,
    ...(event.kind === 'task' && !event.allDay ? [0] : [])
  ])) {
    const key = reminderKey(event.id, before);
    cancelTask(key);
    if (event.response === 'no') continue;
    const from = dayAt(after, event.zone);
    const next = occurrencesOf(event, addDays(from, -1), addDays(from, event.rule ? LONG : 4000)).find(
      ({ startsAt, done }) => !done && startsAt - before * MINUTE > after
    );
    if (next)
      schedule(
        'basics.calendar.remind',
        { eventId: event.id, day: next.ruleDay, before },
        { at: next.startsAt - before * MINUTE, key }
      );
  }
}

function remind({ eventId, day, before }: { eventId: Id; day: Day; before: number }, at: Ms): void {
  const event = calendar.get().events[eventId];
  if (!event) return;
  if (event.rule) planReminders(event, at);
  const now = occurrenceOn(event, day);
  if (event.response === 'no' || event.except?.includes(day) || now.done) return;
  // Nobody needs to hear about a meeting that is long over.
  if (clock.now() > Math.max(now.endsAt, now.startsAt + HOUR)) return;
  const zone = deviceZone();
  const { hour24 } = calendar.get();
  const time = now.allDay
    ? dayText(now.day, { weekday: 'short', month: 'short', day: 'numeric' })
    : `${clockText(now.startsAt, zone, { hour24 })} – ${clockText(now.endsAt, zone, { hour24 })}`;
  notify({
    appId: 'calendar',
    title: now.title,
    body: [event.kind === 'task' ? 'Task' : time, event.location].filter(Boolean).join(' · '),
    path: `/event/${event.id}/${day}`,
    group: `calendar:${event.id}`,
    at: Math.max(at, now.startsAt - before * MINUTE)
  });
}

/* ------------------------------------------------------ guests ---------------------------------------------------- */

const Answers = z.object({
  answers: z.array(
    z.object({
      guest: z.number().describe('number of the guest in the list'),
      response: z
        .enum(['yes', 'no', 'maybe', 'pending'])
        .describe('pending: they have not reacted to the invitation, as people often do'),
      note: z.string().describe('the short note they add to the answer, usually empty')
    })
  )
});
const GUEST_SYSTEM = `People received a calendar invitation. Decide for each of them, on their own terms, what they answer: people who know the organiser and have a reason to be there mostly accept, busy ones propose nothing and decline or say maybe, strangers mostly never react. Consider the title, the time where they live, their relation to the organiser and what they are like. A note is rare and one short sentence in their own voice.`;

/** The invited people answer, all in one go. */
async function askGuests(eventId: Id, waited: Ms): Promise<void | { retryIn: Ms }> {
  const event = calendar.get().events[eventId];
  const open =
    event?.guests?.filter(
      ({ response, actorId }) => response === 'pending' && actorId && getActor(actorId)
    ) ?? [];
  if (!event || !open.length || event.endsAt < clock.now()) return;
  const list = open.map((guest, i) => {
    const actor = getActor(guest.actorId ?? '');
    const { sentiment = 0, familiarity = 0, notes = [] } = actor?.relation ?? {};
    return `${i}. ${actor?.name}, ${actor?.occupation ?? actor?.kind}${actor?.location ? `, ${actor.location}` : ''}. ${actor?.bio?.slice(0, 160) ?? ''} Closeness ${familiarity}/100, feels ${sentiment} (-100..100) about ${playerName()}. Remembers: ${
      notes
        .slice(-4)
        .map(({ text }) => text)
        .join(' | ') || 'nothing'
    }`;
  });
  try {
    const { answers } = await brain.json({
      task: 'calendar.guests',
      lane: 'react',
      system: GUEST_SYSTEM,
      prompt: `${worldBrief({ news: 0 })}\n\nInvitation from ${playerName()}: "${event.title}", ${whenOf(event)}${event.location ? `, at ${event.location}` : ''}${event.notes ? `\nDescription: ${event.notes.slice(0, 800)}` : ''}\n\nGuests:\n${list.join('\n')}`,
      schema: Answers
    });
    calendar.set((s) => {
      for (const { guest: index, response, note } of answers) {
        const guest = s.events[eventId]?.guests?.find(({ email }) => email === open[index]?.email);
        if (guest) Object.assign(guest, { response, note: note.trim() || undefined });
      }
    });
    for (const { guest: index, response, note } of answers) {
      const guest = open[index];
      if (!guest?.actorId || response === 'pending') continue;
      const word = { yes: 'accepted', no: 'declined', maybe: 'might come to' }[response];
      noteAbout(guest.actorId, `${word} ${playerName()}'s invitation "${event.title}" (${whenOf(event)}).`);
      notify({
        appId: 'calendar',
        title: `${getActor(guest.actorId)?.name ?? guest.email} ${word} "${event.title}"`,
        body: note.trim() || whenOf(event),
        path: `/event/${eventId}`,
        group: `calendar:${eventId}`
      });
    }
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused' && waited < 2 * DAY) return { retryIn: 20 * MINUTE };
  }
}

/* ----------------------------------------------------- service ---------------------------------------------------- */

const publicEvent = ({ event, startsAt, endsAt, ruleDay }: Occurrence): CalendarEvent => ({
  id: event.rule ? `${event.id}@${ruleDay}` : event.id,
  title: event.title,
  startsAt,
  endsAt,
  location: event.location,
  notes: event.notes,
  link: event.link,
  remindBefore: event.reminders[0],
  source: event.source
});

export function startCalendar(): Unsubscribe[] {
  provide('calendar', {
    events: (range) => {
      const zone = deviceZone();
      const from = range?.from ?? clock.now() - 8 * WEEK;
      const to = range?.to ?? clock.now() + 52 * WEEK;
      return Object.values(calendar.get().events)
        .filter(({ response }) => response !== 'no')
        .flatMap((event) => occurrencesOf(event, dayAt(from, zone), dayAt(to, zone), zone))
        .filter((o) => o.endsAt >= from && o.startsAt <= to && !o.done)
        .sort((a, b) => a.startsAt - b.startsAt)
        .map(publicEvent);
    },
    add: ({ remindBefore, ...event }) => {
      const stored = addEvent({
        ...event,
        kind: 'event',
        zone: deviceZone(),
        reminders: remindBefore === undefined ? [] : [remindBefore],
        ...(event.source === 'invite' && { response: 'pending' as const })
      });
      return { ...event, id: stored.id, remindBefore };
    },
    remove: (id) => {
      const [eventId, day] = id.split('@');
      removeEvent(eventId, day, day ? 'this' : 'all');
    },
    holiday: (country, at, zone) => {
      const day = dayAt(at, zone);
      return holidaysBetween(country, day, day).find((holiday) => holiday.public)?.name;
    }
  });
  return [
    onTask('basics.calendar.remind', (payload, task) => remind(payload, task.at)),
    onTask('basics.calendar.guests', ({ eventId }, task) => askGuests(eventId, waitedFor(task)))
  ];
}
