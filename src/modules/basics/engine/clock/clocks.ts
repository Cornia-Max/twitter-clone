import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { skipping } from '@/kernel/time';
import { createSlice } from '@/kernel/slice';
import { osUi } from '@/os/api';
import { dismissNotifications, notify } from '@/world/comms';
import { DEFAULT_ALARM } from '../sound';
import { addDays, clockText, dayAt, dayText, deviceZone, minutesText, momentOf, weekdayOf } from '../time';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SleepSound } from '../sound';
import type { Day } from '../time';

export interface Alarm {
  id: Id;
  /** Minutes after midnight on the phone's clock, wherever the phone is. */
  minutes: number;
  /** Weekdays (0 Sunday) it repeats on; none for once. */
  days: number[];
  /** Rings on this date only. */
  date?: Day;
  enabled: boolean;
  label: string;
  sound: string | null;
  vibrate: boolean;
  snoozedUntil?: Ms;
  /** The next time of a repeating alarm is left out. */
  skip?: Day;
}

export interface Timer {
  id: Id;
  label: string;
  /** As set, with the minutes that were added while it ran. */
  total: Ms;
  /** What it goes back to on reset. */
  length: Ms;
  /** While running. */
  endsAt?: Ms;
  /** While paused, or before the start. */
  left: Ms;
}

export interface Bedtime {
  enabled: boolean;
  bed: number;
  wake: number;
  days: number[];
  sound: SleepSound | null;
  wakeAlarm: boolean;
  remind: number;
}

export const clocks = createSlice('basics_clock', () => ({
  alarms: [
    {
      id: 'morning',
      minutes: 8 * 60 + 30,
      days: [1, 2, 3, 4, 5],
      enabled: false,
      label: '',
      sound: DEFAULT_ALARM,
      vibrate: true
    },
    {
      id: 'weekend',
      minutes: 9 * 60,
      days: [0, 6],
      enabled: false,
      label: '',
      sound: DEFAULT_ALARM,
      vibrate: true
    }
  ] as Alarm[],
  cities: [] as string[],
  timers: [] as Timer[],
  stopwatch: { since: null as Ms | null, before: 0, laps: [] as Ms[] },
  bedtime: {
    enabled: false,
    bed: 23 * 60,
    wake: 7 * 60,
    days: [1, 2, 3, 4, 5],
    sound: 'Ocean waves',
    wakeAlarm: true,
    remind: 15
  } as Bedtime,
  settings: { snooze: 10, silenceAfter: 10, gently: true, analog: false, seconds: false }
}));

/** What is making noise right now. */
export type Ringing = { kind: 'alarm' | 'bedtime' | 'timer'; id: Id; since: Ms };
export const ringing = createSlice('basics_ringing', () => ({ now: [] as Ringing[] }), { persist: false });

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'basics.alarm': { id: Id; day: Day };
    'basics.timer': { id: Id };
    'basics.bedtime': { what: 'remind' | 'wake' };
  }
}

type Repeating = Pick<Alarm, 'minutes' | 'days' | 'date' | 'skip'>;

/**
 * When an alarm rings next, on the phone's own clock. An hour that does not exist on the night the clocks change rings
 * an hour later, one that happens twice rings the first time only.
 */
export function nextRing(alarm: Repeating, now: Ms, zone: string): Ms | null {
  if (alarm.date) {
    const at = momentOf(alarm.date, alarm.minutes, zone);
    return at > now ? at : null;
  }
  const today = dayAt(now, zone);
  for (let i = 0; i < 16; i++) {
    const day = addDays(today, i);
    if (alarm.days.length && !alarm.days.includes(weekdayOf(day))) continue;
    if (alarm.skip === day && alarm.days.length) continue;
    const at = momentOf(day, alarm.minutes, zone);
    if (at > now) return at;
  }
  return null;
}

/** 'Alarm set for 7 hours and 5 minutes from now' */
export function untilText(ms: Ms): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  const parts = [
    [Math.floor(minutes / 1440), 'day'],
    [Math.floor((minutes % 1440) / 60), 'hour'],
    [minutes % 60, 'minute']
  ] as [number, string][];
  const words = parts.filter(([n]) => n).map(([n, unit]) => `${n} ${unit}${n === 1 ? '' : 's'}`);
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0];
}

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 'Tomorrow', 'Mon, Wed', 'Every day' */
export function daysText(alarm: Repeating & { enabled: boolean }, now: Ms, zone: string): string {
  if (alarm.days.length === 7) return 'Every day';
  if (alarm.days.length)
    return [...alarm.days]
      .sort((a, b) => a - b)
      .map((d) => SHORT[d])
      .join(', ');
  const at = nextRing(alarm, now, zone);
  if (!alarm.enabled && !alarm.date) return 'Not scheduled';
  if (!at) return 'Not scheduled';
  const day = dayAt(at, zone);
  const today = dayAt(now, zone);
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  return dayText(day, { weekday: 'short', month: 'short', day: 'numeric' });
}

/* ------------------------------------------------------ alarms ---------------------------------------------------- */

const alarmKey = (id: Id): string => `alarm:${id}`;

function planAlarm(id: Id): void {
  cancelTask(alarmKey(id));
  const alarm = clocks.get().alarms.find((a) => a.id === id);
  if (!alarm?.enabled) return;
  const zone = deviceZone();
  const at = alarm.snoozedUntil ?? nextRing(alarm, clock.now(), zone);
  if (at) schedule('basics.alarm', { id, day: dayAt(at, zone) }, { at, key: alarmKey(id) });
}

export function saveAlarm(alarm: Alarm): void {
  clocks.set((s) => {
    const at = s.alarms.findIndex(({ id }) => id === alarm.id);
    if (at < 0) s.alarms.push(alarm);
    else s.alarms[at] = alarm;
  });
  planAlarm(alarm.id);
}
export const newAlarm = (minutes: number): Alarm => ({
  id: newId('alarm'),
  minutes,
  days: [],
  enabled: true,
  label: '',
  sound: DEFAULT_ALARM,
  vibrate: true
});

export function changeAlarm(id: Id, change: Partial<Alarm>): void {
  const alarm = clocks.get().alarms.find((a) => a.id === id);
  if (!alarm) return;
  const next = { ...alarm, ...change };
  if ('minutes' in change || 'days' in change || 'enabled' in change || 'date' in change) {
    delete next.snoozedUntil;
    if (!('skip' in change)) delete next.skip;
  }
  saveAlarm(next);
}

export function deleteAlarm(id: Id): Alarm | undefined {
  const alarm = clocks.get().alarms.find((a) => a.id === id);
  clocks.set((s) => void (s.alarms = s.alarms.filter((a) => a.id !== id)));
  cancelTask(alarmKey(id));
  quiet(id);
  return alarm;
}

/** The time that comes next, leaving out what was dismissed ahead of time. */
export function skipNext(id: Id): void {
  const alarm = clocks.get().alarms.find((a) => a.id === id);
  if (!alarm) return;
  const at = nextRing(alarm, clock.now(), deviceZone());
  if (!alarm.days.length) return changeAlarm(id, { enabled: false });
  if (at) changeAlarm(id, { skip: dayAt(at, deviceZone()) });
}

function start(entry: Ringing): void {
  osUi.set((s) => void (s.asleep = false));
  ringing.set((s) => {
    if (!s.now.some(({ id }) => id === entry.id)) s.now.push(entry);
  });
}
const quiet = (id: Id): void => {
  if (ringing.get().now.some((r) => r.id === id))
    ringing.set((s) => void (s.now = s.now.filter((r) => r.id !== id)));
  dismissNotifications((n) => n.group === `clock:${id}`);
};

const LATE = 10 * MINUTE;

function ringAlarm(id: Id, at: Ms): void {
  const alarm = clocks.get().alarms.find((a) => a.id === id);
  if (!alarm?.enabled) return;
  const time = clockText(at, deviceZone());
  const title = alarm.label || 'Alarm';
  if (skipping() || clock.now() - at > LATE) {
    notify({
      appId: 'clock',
      title: 'Missed alarm',
      body: [time, alarm.label].filter(Boolean).join(' – '),
      path: '/alarms',
      at
    });
    return finishAlarm(id);
  }
  notify({ appId: 'clock', title, body: time, path: '/alarms', group: `clock:${id}`, at, silent: true });
  start({ kind: 'alarm', id, since: clock.now() });
}

/** After it rang: once-only alarms turn themselves off, the others wait for their next day. */
function finishAlarm(id: Id): void {
  clocks.set((s) => {
    const alarm = s.alarms.find((a) => a.id === id);
    if (!alarm) return;
    delete alarm.snoozedUntil;
    delete alarm.skip;
    if (!alarm.days.length) {
      alarm.enabled = false;
      delete alarm.date;
    }
  });
  planAlarm(id);
}

export function stopRinging(entry: Ringing): void {
  quiet(entry.id);
  if (entry.kind === 'alarm') finishAlarm(entry.id);
  if (entry.kind === 'timer') resetTimer(entry.id);
}

export function snooze(entry: Ringing): Ms {
  const until = clock.now() + clocks.get().settings.snooze * MINUTE;
  quiet(entry.id);
  if (entry.kind === 'bedtime') {
    schedule('basics.bedtime', { what: 'wake' }, { at: until, key: 'bedtime:snooze' });
    return until;
  }
  clocks.set((s) => {
    const alarm = s.alarms.find((a) => a.id === entry.id);
    if (alarm) alarm.snoozedUntil = until;
  });
  planAlarm(entry.id);
  const time = clockText(until, deviceZone());
  notify({
    appId: 'clock',
    title: 'Snoozed alarm',
    body: `Rings again at ${time}`,
    path: '/alarms',
    group: `clock:${entry.id}`,
    silent: true,
    actions: [{ id: 'off', label: 'Dismiss' }]
  });
  return until;
}

/** Nobody came: silent after a while, and a note that it rang. */
export function giveUp(entry: Ringing): void {
  const alarm = clocks.get().alarms.find((a) => a.id === entry.id);
  stopRinging(entry);
  if (entry.kind !== 'timer')
    notify({
      appId: 'clock',
      title: 'Missed alarm',
      body: [clockText(entry.since, deviceZone()), alarm?.label].filter(Boolean).join(' – '),
      path: '/alarms',
      silent: true
    });
}

/* ------------------------------------------------------ timers ---------------------------------------------------- */

export const timerLeft = (timer: Timer, now: Ms): Ms =>
  timer.endsAt === undefined ? timer.left : timer.endsAt - now;

export function addTimer(length: Ms, label = ''): Id {
  const id = newId('timer');
  clocks.set((s) => void s.timers.unshift({ id, label, total: length, length, left: length }));
  runTimer(id);
  return id;
}

function changeTimer(id: Id, change: (timer: Timer) => void): void {
  clocks.set((s) => {
    const timer = s.timers.find((t) => t.id === id);
    if (timer) change(timer);
  });
  const timer = clocks.get().timers.find((t) => t.id === id);
  cancelTask(`timer:${id}`);
  if (timer?.endsAt && timer.endsAt > clock.now())
    schedule('basics.timer', { id }, { at: timer.endsAt, key: `timer:${id}` });
}

export const runTimer = (id: Id): void => changeTimer(id, (t) => void (t.endsAt ??= clock.now() + t.left));
export const pauseTimer = (id: Id): void =>
  changeTimer(id, (t) => {
    t.left = timerLeft(t, clock.now());
    delete t.endsAt;
  });
export function resetTimer(id: Id): void {
  quiet(id);
  changeTimer(id, (t) => {
    t.left = t.total = t.length;
    delete t.endsAt;
  });
}
export function addMinute(id: Id): void {
  quiet(id);
  changeTimer(id, (t) => {
    const left = Math.max(0, timerLeft(t, clock.now()));
    t.total = Math.max(t.total, left + MINUTE);
    if (t.endsAt === undefined) t.left = left + MINUTE;
    else t.endsAt = clock.now() + left + MINUTE;
  });
}
export const nameTimer = (id: Id, label: string): void => changeTimer(id, (t) => void (t.label = label));
export function deleteTimer(id: Id): void {
  quiet(id);
  cancelTask(`timer:${id}`);
  clocks.set((s) => void (s.timers = s.timers.filter((t) => t.id !== id)));
}

/** '9:59', '1:00:05', '-0:12' */
export function timerText(ms: Ms): string {
  const seconds = Math.ceil(ms / SECOND);
  const all = Math.abs(seconds);
  const [h, m, s] = [Math.floor(all / 3600), Math.floor((all % 3600) / 60), all % 60];
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${seconds < 0 ? '−' : ''}${h ? `${h}:${two(m)}` : m}:${two(s)}`;
}
/** '10m', '1h 30m Timer' */
export const lengthText = (ms: Ms): string => {
  const all = Math.round(ms / SECOND);
  return (
    [
      [Math.floor(all / 3600), 'h'],
      [Math.floor((all % 3600) / 60), 'm'],
      [all % 60, 's']
    ] as [number, string][]
  )
    .filter(([n]) => n)
    .map(([n, unit]) => `${n}${unit}`)
    .join(' ');
};

function timerDone(id: Id, at: Ms): void {
  const timer = clocks.get().timers.find((t) => t.id === id);
  if (!timer) return;
  const title = timer.label || `${lengthText(timer.length)} timer`;
  if (skipping() || clock.now() - at > HOUR) {
    notify({
      appId: 'clock',
      title: 'Timer expired',
      body: `${title}, ${clockText(at, deviceZone())}`,
      path: '/timers',
      at
    });
    return resetTimer(id);
  }
  notify({
    appId: 'clock',
    title,
    body: "Time's up",
    path: '/timers',
    group: `clock:${id}`,
    at,
    silent: true
  });
  start({ kind: 'timer', id, since: at });
}

/* ---------------------------------------------------- stopwatch --------------------------------------------------- */

export const elapsed = ({ since, before }: { since: Ms | null; before: Ms }, now: Ms): Ms =>
  before + (since === null ? 0 : Math.max(0, now - since));

export const stopwatch = {
  toggle: (): void =>
    clocks.set((s) => {
      const now = clock.now();
      s.stopwatch.before = elapsed(s.stopwatch, now);
      s.stopwatch.since = s.stopwatch.since === null ? now : null;
    }),
  lap: (): void => clocks.set((s) => void s.stopwatch.laps.unshift(elapsed(s.stopwatch, clock.now()))),
  reset: (): void => clocks.set((s) => void (s.stopwatch = { since: null, before: 0, laps: [] }))
};

/** ['01:02', '45'] of the running time, with hours when there are any. */
export function stopwatchText(ms: Ms): [string, string] {
  const two = (n: number): string => String(n).padStart(2, '0');
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  return [
    `${h ? `${h}:` : ''}${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`,
    two(Math.floor((ms % 1000) / 10))
  ];
}

/* ----------------------------------------------------- bedtime ---------------------------------------------------- */

/** The mornings belong to the evening before: Monday's bedtime is Sunday night when it is before midnight. */
export function planBedtime(): void {
  const { enabled, bed, wake, days, wakeAlarm, remind } = clocks.get().bedtime;
  cancelTask('bedtime:remind');
  cancelTask('bedtime:wake');
  if (!enabled || !days.length) return;
  const zone = deviceZone();
  const now = clock.now();
  const wakeAt = nextRing({ minutes: wake, days }, now, zone);
  if (wakeAlarm && wakeAt) schedule('basics.bedtime', { what: 'wake' }, { at: wakeAt, key: 'bedtime:wake' });
  if (!remind) return;
  const today = dayAt(now, zone);
  for (let i = 0; i < 9; i++) {
    const morning = addDays(today, i);
    if (!days.includes(weekdayOf(morning))) continue;
    const at = momentOf(bed > wake ? addDays(morning, -1) : morning, bed, zone) - remind * MINUTE;
    if (at <= now) continue;
    schedule('basics.bedtime', { what: 'remind' }, { at, key: 'bedtime:remind' });
    return;
  }
}

export function changeBedtime(change: Partial<Bedtime>): void {
  clocks.set((s) => void Object.assign(s.bedtime, change));
  planBedtime();
}

function bedtimeCame(what: 'remind' | 'wake', at: Ms): void {
  const { bed, wake } = clocks.get().bedtime;
  planBedtime();
  if (skipping() || clock.now() - at > (what === 'wake' ? LATE : 2 * HOUR)) return;
  if (what === 'remind') {
    const sleep = (((wake - bed) % 1440) + 1440) % 1440;
    notify({
      appId: 'clock',
      title: `Bedtime is at ${minutesText(bed)}`,
      body: `Go to bed on time to sleep ${untilText(sleep * MINUTE)}`,
      path: '/bedtime',
      group: 'clock:bedtime',
      at
    });
    return;
  }
  notify({
    appId: 'clock',
    title: 'Wake-up',
    body: clockText(at, deviceZone()),
    path: '/bedtime',
    group: 'clock:wake',
    at
  });
  start({ kind: 'bedtime', id: 'wake', since: clock.now() });
}

export function startClocks(): Unsubscribe[] {
  for (const alarm of clocks.get().alarms) {
    if (!alarm.enabled) continue;
    const task = pendingTasks('basics.alarm').find(({ payload }) => payload.id === alarm.id);
    // Came due while the page was closed: it is about to be reported as missed.
    if (task && task.at < clock.now()) continue;
    // It was ringing when the page was closed.
    if (!task && !alarm.days.length) finishAlarm(alarm.id);
    // The phone may have been carried into another time zone.
    else planAlarm(alarm.id);
  }
  return [
    bus.on('notification.action', ({ item, action }) => {
      if (item.appId === 'clock' && action === 'off') finishAlarm(item.group?.slice('clock:'.length) ?? '');
    }),
    onTask('basics.alarm', ({ id }, task) => ringAlarm(id, task.at)),
    onTask('basics.timer', ({ id }, task) => timerDone(id, task.at)),
    onTask('basics.bedtime', ({ what }, task) => bedtimeCame(what, task.at))
  ];
}
