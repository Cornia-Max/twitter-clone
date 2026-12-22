import { describe, expect, it } from 'vitest';
import { addMonths, clockText, dayAt, momentOf, monthGrid, offsetText, weekNumber } from '../time';
import { addEvent, between, calendar, editEvent, occurrencesOf, removeEvent } from './calendar';
import { easter, holidaysIn, orthodoxEaster } from './holidays';
import { asBars, sideBySide } from './layout';
import { describeRule, occurrences } from './recurrence';
import type { EventInput } from './calendar';

const NY = 'America/New_York';
const BERLIN = 'Europe/Berlin';
const input = (over: Partial<EventInput> = {}): EventInput => ({
  kind: 'event',
  title: 'Standup',
  startsAt: momentOf('2026-03-02', 9 * 60, NY),
  endsAt: momentOf('2026-03-02', 9 * 60 + 30, NY),
  zone: NY,
  reminders: [],
  source: 'player',
  ...over
});

describe('wall clocks', () => {
  it('finds the moment of a wall clock time in summer and winter', () => {
    expect(new Date(momentOf('2026-01-15', 9 * 60, BERLIN)).toISOString()).toBe('2026-01-15T08:00:00.000Z');
    expect(new Date(momentOf('2026-07-15', 9 * 60, BERLIN)).toISOString()).toBe('2026-07-15T07:00:00.000Z');
    expect(new Date(momentOf('2026-07-15', 9 * 60, 'Asia/Kolkata')).toISOString()).toBe(
      '2026-07-15T03:30:00.000Z'
    );
  });

  it('moves the hour that does not exist, and takes the first of the two that do', () => {
    // Clocks in New York jump from 2 to 3 on March 8, 2026, and repeat 1 to 2 on November 1.
    expect(clockText(momentOf('2026-03-08', 150, NY), NY)).toBe('3:30 AM');
    expect(new Date(momentOf('2026-11-01', 90, NY)).toISOString()).toBe('2026-11-01T05:30:00.000Z');
    expect(clockText(momentOf('2026-03-08', 0, NY), NY)).toBe('12:00 AM');
    expect(clockText(momentOf('2026-11-01', 180, NY), NY)).toBe('3:00 AM');
  });

  it('knows days, weeks and months', () => {
    expect(dayAt(Date.UTC(2026, 0, 1, 3), NY)).toBe('2025-12-31');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', -2)).toBe('2025-11-30');
    expect(monthGrid('2026-02-10', 0)).toHaveLength(4);
    expect(monthGrid('2026-05-10', 0)[0][0]).toBe('2026-04-26');
    expect(monthGrid('2026-08-10', 1)).toHaveLength(6);
    expect(weekNumber('2027-01-01')).toBe(53);
    expect(weekNumber('2026-01-01')).toBe(1);
    expect(offsetText(Date.UTC(2026, 6, 1), 'Asia/Kolkata')).toBe('GMT+05:30');
  });
});

describe('repeating', () => {
  it('goes by days, weeks and weekdays', () => {
    expect(occurrences('2026-01-01', { freq: 'day', every: 3 }, '2026-01-05', '2026-01-12')).toEqual([
      '2026-01-07',
      '2026-01-10'
    ]);
    expect(
      occurrences('2026-03-04', { freq: 'week', every: 2, days: [1, 3] }, '2026-03-01', '2026-03-31')
    ).toEqual(['2026-03-04', '2026-03-16', '2026-03-18', '2026-03-30']);
  });

  it('leaves out dates that do not exist', () => {
    expect(occurrences('2026-01-31', { freq: 'month', every: 1 }, '2026-01-01', '2026-05-31')).toEqual([
      '2026-01-31',
      '2026-03-31',
      '2026-05-31'
    ]);
    expect(occurrences('2024-02-29', { freq: 'year', every: 1 }, '2024-01-01', '2032-12-31')).toEqual([
      '2024-02-29',
      '2028-02-29',
      '2032-02-29'
    ]);
  });

  it('finds the third Tuesday and the last Friday', () => {
    expect(
      occurrences('2026-01-20', { freq: 'month', every: 1, byWeekday: true }, '2026-02-01', '2026-03-31')
    ).toEqual(['2026-02-17', '2026-03-17']);
    expect(
      occurrences('2026-01-30', { freq: 'month', every: 1, byWeekday: true }, '2026-02-01', '2026-04-30')
    ).toEqual(['2026-02-27', '2026-03-27', '2026-04-24']);
  });

  it('ends after a number of times or on a day, wherever one looks', () => {
    const rule = { freq: 'week' as const, every: 1, count: 3 };
    expect(occurrences('2026-01-05', rule, '2026-01-15', '2027-01-01')).toEqual(['2026-01-19']);
    expect(
      occurrences('2026-01-05', { freq: 'day', every: 1, until: '2026-01-07' }, '2026-01-01', '2026-02-01', [
        '2026-01-06'
      ])
    ).toEqual(['2026-01-05', '2026-01-07']);
    expect(describeRule({ ...rule, days: [1, 3] }, '2026-01-05')).toBe(
      'Weekly on Monday, Wednesday, 3 times'
    );
  });

  it("keeps the wall clock of its own time zone when somebody else's clocks change", () => {
    const event = { ...input({ rule: { freq: 'week', every: 1 } }), id: 'e', createdAt: 0 };
    const seen = occurrencesOf(event, '2026-03-01', '2026-04-06', BERLIN);
    expect(seen.map(({ startsAt }) => clockText(startsAt, NY))).toEqual(Array(6).fill('9:00 AM'));
    // Between the two changes Berlin is only five hours ahead of New York.
    expect(seen.map(({ startsAt }) => clockText(startsAt, BERLIN))).toEqual([
      '3:00 PM',
      '2:00 PM',
      '2:00 PM',
      '2:00 PM',
      '3:00 PM',
      '3:00 PM'
    ]);
  });
});

describe('changing a repeating event', () => {
  const days = (id?: string): string[] =>
    between('2026-03-01', '2026-03-31', NY)
      .filter(({ event, kind }) => kind === 'event' && (!id || event.id === id))
      .map(({ day }) => day.slice(8));

  it('for one day, for the following ones and for all', () => {
    calendar.set((s) => void (s.events = {}));
    const event = addEvent(input({ rule: { freq: 'week', every: 1 } }));
    expect(days()).toEqual(['02', '09', '16', '23', '30']);

    const moved = input({
      startsAt: momentOf('2026-03-10', 600, NY),
      endsAt: momentOf('2026-03-10', 660, NY),
      rule: { freq: 'week', every: 1 }
    });
    editEvent(event.id, '2026-03-09', moved, 'this');
    expect(days()).toEqual(['02', '10', '16', '23', '30']);

    const later = input({
      startsAt: momentOf('2026-03-24', 600, NY),
      endsAt: momentOf('2026-03-24', 660, NY),
      rule: { freq: 'week', every: 1 }
    });
    const second = editEvent(event.id, '2026-03-23', later, 'following');
    expect(days()).toEqual(['02', '10', '16', '24', '31']);
    expect(second.id).not.toBe(event.id);

    editEvent(
      event.id,
      '2026-03-16',
      input({
        startsAt: momentOf('2026-03-17', 480, NY),
        endsAt: momentOf('2026-03-17', 540, NY),
        rule: { freq: 'week', every: 1, until: '2026-03-22' }
      }),
      'all'
    );
    // The exception moved along with the series.
    expect(days(event.id)).toEqual(['03', '17']);
    removeEvent(second.id, '2026-03-31', 'this');
    expect(days(second.id)).toEqual(['24']);
  });
});

describe('holidays', () => {
  const day = (country: string, year: number, name: string): string | undefined =>
    holidaysIn(country, year).find((h) => h.name === name)?.day;

  it('knows when Easter is', () => {
    expect([2024, 2025, 2026, 2027].map(easter)).toEqual([
      '2024-03-31',
      '2025-04-20',
      '2026-04-05',
      '2027-03-28'
    ]);
    expect([2024, 2025, 2026].map(orthodoxEaster)).toEqual(['2024-05-05', '2025-04-20', '2026-04-12']);
  });

  it('moves with the weekdays and the weekend', () => {
    expect(day('US', 2026, 'Thanksgiving Day')).toBe('2026-11-26');
    expect(day('US', 2026, 'Memorial Day')).toBe('2026-05-25');
    expect(day('US', 2026, 'Independence Day (observed)')).toBe('2026-07-03');
    expect(day('GB', 2026, 'Boxing Day (substitute day)')).toBe('2026-12-28');
    expect(day('GB', 2027, 'Christmas Day (substitute day)')).toBe('2027-12-27');
    expect(day('GB', 2027, 'Boxing Day (substitute day)')).toBe('2027-12-28');
    expect(day('CA', 2026, 'Victoria Day')).toBe('2026-05-18');
    expect(day('SE', 2026, 'Midsummer Day')).toBe('2026-06-20');
    expect(day('SE', 2026, "All Saints' Day")).toBe('2026-10-31');
    expect(day('DE', 2026, 'Ascension Day')).toBe('2026-05-14');
    expect(day('JP', 2026, 'Vernal Equinox Day')).toBe('2026-03-20');
    expect(day('CN', 2026, 'Spring Festival')).toBe('2026-02-17');
    expect(day('KR', 2025, 'Chuseok')).toBe('2025-10-06');
  });
});

describe('drawing', () => {
  it('puts overlapping events next to each other and lets them use free room', () => {
    const placed = sideBySide([
      { id: 'a', start: 0, end: 120 },
      { id: 'b', start: 0, end: 60 },
      { id: 'c', start: 30, end: 60 },
      { id: 'd', start: 70, end: 100 },
      { id: 'e', start: 200, end: 230 }
    ]);
    const at = (id: string): (typeof placed)[number] | undefined => placed.find(({ item }) => item.id === id);
    expect(at('a')).toMatchObject({ left: 0, width: 1 / 3 });
    expect(at('b')).toMatchObject({ left: 1 / 3, width: 1 / 3 });
    expect(at('c')).toMatchObject({ left: 2 / 3 });
    expect(at('d')).toMatchObject({ left: 1 / 3, width: 2 / 3 });
    expect(at('e')).toMatchObject({ left: 0, width: 1 });
  });

  it('draws long events as bars that know where they go on', () => {
    const week = [
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07'
    ];
    const bars = asBars(
      [
        { day: '2026-02-27', lastDay: '2026-03-02' },
        { day: '2026-03-02', lastDay: '2026-03-03' },
        { day: '2026-03-03', lastDay: '2026-03-10' }
      ],
      week
    );
    expect(bars.map(({ row, from, span, before, after }) => [row, from, span, before, after])).toEqual([
      [0, 0, 2, true, false],
      [1, 1, 2, false, false],
      [0, 2, 5, false, true]
    ]);
  });
});
