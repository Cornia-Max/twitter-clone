import { clock, DAY, HOUR } from '@/kernel/clock';
import { calendar, COLORS } from '../../engine/calendar/calendar';
import { addDays, dayAt, deviceZone, minutesAt, minutesText, momentOf, utcOf } from '../../engine/time';
import type { EventInput, Guest, Occurrence } from '../../engine/calendar/calendar';
import type { Rule } from '../../engine/calendar/recurrence';
import type { Day } from '../../engine/time';

/** An event as it is being filled in: by days and wall clock, not by moments. */
export interface Form {
  kind: 'event' | 'task';
  title: string;
  allDay: boolean;
  day: Day;
  start: number;
  endDay: Day;
  end: number;
  zone: string;
  location: string;
  notes: string;
  link: string;
  reminders: number[];
  color?: string;
  rule?: Rule;
  guests: Guest[];
  busy: boolean;
}

const defaults = (allDay: boolean): number[] => {
  const { reminder, allDayReminder } = calendar.get();
  const value = allDay ? allDayReminder : reminder;
  return value === null ? [] : [value];
};

/** A new event; without a time it begins at the next full hour. */
export function blank(day?: Day, start?: number, end?: number, kind: Form['kind'] = 'event'): Form {
  const zone = deviceZone();
  const next = Math.ceil((clock.now() + 1) / HOUR) * HOUR;
  const from = start ?? minutesAt(next, zone);
  const first = day ?? dayAt(next, zone);
  const to = end ?? from + (kind === 'task' ? 30 : calendar.get().duration);
  return {
    kind,
    title: '',
    allDay: false,
    day: first,
    start: from,
    endDay: to >= 1440 ? addDays(first, 1) : first,
    end: to % 1440,
    zone,
    location: '',
    notes: '',
    link: '',
    reminders: kind === 'task' ? [] : defaults(false),
    guests: [],
    busy: true
  };
}

/** `/new?title=&date=2026-10-08&start=<ms>&end=<ms>&allDay=1&guest=a@b.c&location=&notes=&kind=task` */
export function formFrom(query: URLSearchParams): Form {
  const ms = (name: string): number | null => {
    const text = query.get(name);
    if (!text) return null;
    const value = /^\d+$/.test(text) ? Number(text) : Date.parse(text);
    return Number.isNaN(value) ? null : value;
  };
  const zone = deviceZone();
  const kind = query.get('kind') === 'task' ? 'task' : 'event';
  const start = ms('start');
  const date = /^\d{4}-\d\d-\d\d$/.exec(query.get('date') ?? '')?.[0];
  const form =
    start === null
      ? blank(date, undefined, undefined, kind)
      : blank(dayAt(start, zone), minutesAt(start, zone), undefined, kind);
  const end = ms('end');
  if (start !== null && end !== null && end >= start)
    Object.assign(form, { endDay: dayAt(end, zone), end: minutesAt(end, zone) });
  const allDay = query.has('allDay') || query.has('allday');
  return {
    ...form,
    allDay,
    ...(allDay && { endDay: form.day, reminders: defaults(true), busy: false }),
    title: query.get('title') ?? query.get('text') ?? '',
    location: query.get('location') ?? '',
    notes: query.get('notes') ?? query.get('details') ?? '',
    link: query.get('link') ?? '',
    guests: query
      .getAll('guest')
      .map((email) => ({ email, name: query.get('name') ?? undefined, response: 'pending' }))
  };
}

export function formOf({ event, startsAt, endsAt, day, lastDay, allDay }: Occurrence): Form {
  const { zone } = event;
  return {
    kind: event.kind,
    title: event.title,
    allDay,
    day: allDay ? day : dayAt(startsAt, zone),
    start: allDay ? 9 * 60 : minutesAt(startsAt, zone),
    endDay: allDay ? lastDay : dayAt(endsAt, zone),
    end: allDay ? 10 * 60 : minutesAt(endsAt, zone),
    zone: allDay ? deviceZone() : zone,
    location: event.location ?? '',
    notes: event.notes ?? '',
    link: event.link ?? '',
    reminders: event.reminders,
    color: event.color,
    rule: event.rule,
    guests: event.guests ?? [],
    busy: event.busy ?? !allDay
  };
}

export const momentsOf = (form: Form): { startsAt: number; endsAt: number } =>
  form.allDay
    ? { startsAt: utcOf(form.day), endsAt: utcOf(form.endDay) + DAY }
    : {
        startsAt: momentOf(form.day, form.start, form.zone),
        endsAt: momentOf(form.endDay, form.end, form.zone)
      };

export function inputOf(form: Form, before?: Occurrence['event']): EventInput {
  const { id: _id, createdAt: _at, ...kept } = before ?? { id: '', createdAt: 0, source: 'player' as const };
  const text = (value: string): string | undefined => value.trim() || undefined;
  return {
    ...kept,
    ...momentsOf(form),
    kind: form.kind,
    title: form.title.trim(),
    allDay: form.allDay || undefined,
    zone: form.zone,
    location: text(form.location),
    notes: text(form.notes),
    link: text(form.link),
    reminders: [...new Set(form.reminders)].sort((a, b) => a - b),
    color: form.color,
    rule: form.rule,
    guests: form.guests.length ? form.guests : undefined,
    busy: form.busy
  };
}

/** Moving the start takes the end along. */
export function startAt(form: Form, day: Day, start: number): Form {
  const length = Math.max(
    0,
    (utcOf(form.endDay) - utcOf(form.day)) / 60_000 + (form.allDay ? 0 : form.end - form.start)
  );
  if (form.allDay) return { ...form, day, start, endDay: addDays(day, Math.round(length / 1440)) };
  const end = start + length;
  return { ...form, day, start, endDay: addDays(day, Math.floor(end / 1440)), end: end % 1440 };
}

export const setAllDay = (form: Form, allDay: boolean): Form => ({
  ...form,
  allDay,
  reminders: form.kind === 'task' ? [] : defaults(allDay),
  busy: !allDay
});

export const reminderText = (before: number, allDay: boolean): string => {
  if (allDay) {
    const days = Math.ceil(before / 1440);
    const time = minutesText(days * 1440 - before, { short: true, hour24: calendar.get().hour24 });
    const lead =
      days <= 0
        ? 'On the day'
        : days === 1
          ? 'The day before'
          : days % 7
            ? `${days} days before`
            : days === 7
              ? '1 week before'
              : `${days / 7} weeks before`;
    return `${lead} at ${time}`;
  }
  if (!before) return 'At time of event';
  const [size, unit] =
    before % 10080 === 0
      ? [10080, 'week']
      : before % 1440 === 0
        ? [1440, 'day']
        : before % 60 === 0
          ? [60, 'hour']
          : [1, 'minute'];
  const n = before / size;
  return `${n} ${unit}${n === 1 ? '' : 's'} before`;
};

export const colorName = (hex: string): string =>
  COLORS.find(([, value]) => value.toLowerCase() === hex.toLowerCase())?.[0] ?? 'Custom color';
