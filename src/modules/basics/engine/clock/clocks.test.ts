import { beforeEach, describe, expect, it } from 'vitest';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { fastForward } from '@/kernel/world';
import { clockText, momentOf } from '../time';
import {
  addMinute,
  addTimer,
  changeAlarm,
  clocks,
  daysText,
  lengthText,
  newAlarm,
  nextRing,
  pauseTimer,
  ringing,
  runTimer,
  saveAlarm,
  snooze,
  startClocks,
  stopRinging,
  stopwatchText,
  timerLeft,
  timerText,
  untilText
} from './clocks';

const NY = 'America/New_York';
const at = (day: string, time: string, zone = NY): number => {
  const [h, m] = time.split(':').map(Number);
  return momentOf(day, h * 60 + m, zone);
};
const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());

describe('when an alarm rings next', () => {
  it('is today, tomorrow or on the next of its days', () => {
    const alarm = { minutes: 7 * 60, days: [] };
    expect(iso(nextRing(alarm, at('2026-05-04', '06:00'), NY))).toBe('2026-05-04T11:00:00.000Z');
    expect(iso(nextRing(alarm, at('2026-05-04', '07:00'), NY))).toBe('2026-05-05T11:00:00.000Z');
    // May 8, 2026 is a Friday.
    const weekdays = { minutes: 7 * 60, days: [1, 2, 3, 4, 5] };
    expect(iso(nextRing(weekdays, at('2026-05-08', '08:00'), NY))).toBe('2026-05-11T11:00:00.000Z');
    expect(iso(nextRing({ ...weekdays, skip: '2026-05-11' }, at('2026-05-08', '08:00'), NY))).toBe(
      '2026-05-12T11:00:00.000Z'
    );
    expect(
      iso(nextRing({ minutes: 420, days: [1], skip: '2026-05-11' }, at('2026-05-08', '08:00'), NY))
    ).toBe('2026-05-18T11:00:00.000Z');
    expect(nextRing({ ...alarm, date: '2026-05-01' }, at('2026-05-04', '06:00'), NY)).toBeNull();
  });

  it('stays at the same time on the clock when the clocks change', () => {
    const daily = { minutes: 7 * 60, days: [0, 1, 2, 3, 4, 5, 6] };
    const before = nextRing(daily, at('2026-03-06', '08:00'), NY) as number;
    const after = nextRing(daily, before, NY) as number;
    expect(clockText(before, NY)).toBe('7:00 AM');
    expect(clockText(after, NY)).toBe('7:00 AM');
    expect((after - before) / 3_600_000).toBe(23);
    // 2:30 does not exist that night: it rings at 3:30. 1:30 exists twice in November: it rings once.
    expect(clockText(nextRing({ minutes: 150, days: [] }, at('2026-03-07', '12:00'), NY) as number, NY)).toBe(
      '3:30 AM'
    );
    const first = nextRing(
      { minutes: 90, days: [0, 1, 2, 3, 4, 5, 6] },
      at('2026-10-31', '12:00'),
      NY
    ) as number;
    expect(iso(first)).toBe('2026-11-01T05:30:00.000Z');
    expect(iso(nextRing({ minutes: 90, days: [0, 1, 2, 3, 4, 5, 6] }, first, NY))).toBe(
      '2026-11-02T06:30:00.000Z'
    );
  });

  it('goes by the clock of the place the phone is in', () => {
    const now = Date.UTC(2026, 6, 1, 12);
    expect(iso(nextRing({ minutes: 480, days: [] }, now, 'Asia/Tokyo'))).toBe('2026-07-01T23:00:00.000Z');
    expect(iso(nextRing({ minutes: 480, days: [] }, now, 'Europe/London'))).toBe('2026-07-02T07:00:00.000Z');
  });

  it('is said in words', () => {
    const now = at('2026-05-04', '06:00');
    expect(daysText({ minutes: 420, days: [], enabled: true }, now, NY)).toBe('Today');
    expect(daysText({ minutes: 300, days: [], enabled: true }, now, NY)).toBe('Tomorrow');
    expect(daysText({ minutes: 300, days: [], enabled: false }, now, NY)).toBe('Not scheduled');
    expect(daysText({ minutes: 300, days: [5, 1], enabled: true }, now, NY)).toBe('Mon, Fri');
    expect(untilText(1 * MINUTE)).toBe('1 minute');
    expect(untilText((24 * 60 + 61) * MINUTE)).toBe('1 day, 1 hour and 1 minute');
  });
});

describe('alarms and timers in the world', () => {
  let stop: (() => void)[] = [];
  beforeEach(() => {
    stop.forEach((s) => s());
    clocks.set((s) => {
      s.alarms = [];
      s.timers = [];
    });
    ringing.set((s) => void (s.now = []));
    stop = startClocks();
  });

  const wall = (ms: number): number => {
    const date = new Date(ms);
    return date.getHours() * 60 + date.getMinutes();
  };

  it('rings, can be snoozed, and turns itself off when it was for once', async () => {
    const alarm = newAlarm(wall(clock.now() + 5 * MINUTE));
    saveAlarm(alarm);
    await fastForward(5 * MINUTE);
    expect(ringing.get().now).toMatchObject([{ kind: 'alarm', id: alarm.id }]);
    snooze(ringing.get().now[0]);
    expect(ringing.get().now).toHaveLength(0);
    await fastForward(10 * MINUTE + SECOND);
    expect(ringing.get().now).toHaveLength(1);
    stopRinging(ringing.get().now[0]);
    expect(clocks.get().alarms[0].enabled).toBe(false);
    expect(pendingTasks('basics.alarm')).toHaveLength(0);
  });

  it('plans the next day of a repeating alarm, and nothing for one that is off', async () => {
    const alarm = { ...newAlarm(wall(clock.now() + 3 * MINUTE)), days: [0, 1, 2, 3, 4, 5, 6] };
    saveAlarm(alarm);
    await fastForward(3 * MINUTE);
    stopRinging(ringing.get().now[0]);
    const [task] = pendingTasks('basics.alarm');
    expect(task.at - clock.now()).toBeGreaterThan(22 * 60 * MINUTE);
    changeAlarm(alarm.id, { enabled: false });
    expect(pendingTasks('basics.alarm')).toHaveLength(0);
  });

  it('counts down, pauses and gets a minute more', async () => {
    const id = addTimer(2 * MINUTE);
    const timer = (): (typeof clocks extends { get: () => infer S } ? S : never)['timers'][number] =>
      clocks.get().timers[0];
    await fastForward(MINUTE);
    pauseTimer(id);
    const left = timerLeft(timer(), clock.now());
    expect(left).toBeLessThanOrEqual(MINUTE);
    await fastForward(5 * MINUTE);
    expect(timerLeft(timer(), clock.now())).toBe(left);
    addMinute(id);
    runTimer(id);
    await fastForward(2 * MINUTE + SECOND);
    expect(ringing.get().now).toMatchObject([{ kind: 'timer', id }]);
    stopRinging(ringing.get().now[0]);
    expect(timer()).toMatchObject({ left: 2 * MINUTE, total: 2 * MINUTE });
  });

  it('writes times the way the app does', () => {
    expect(timerText(9 * MINUTE + 59 * SECOND)).toBe('9:59');
    expect(timerText(3605 * SECOND)).toBe('1:00:05');
    expect(timerText(-12 * SECOND)).toBe('−0:12');
    expect(lengthText(90 * MINUTE)).toBe('1h 30m');
    expect(stopwatchText(62_450)).toEqual(['01:02', '45']);
  });
});
