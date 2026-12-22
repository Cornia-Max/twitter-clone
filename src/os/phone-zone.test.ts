import { afterEach, describe, expect, it } from 'vitest';
import { setPhoneZone } from './phone-zone';

const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
afterEach(() => setPhoneZone(undefined));

describe('the time of the phone', () => {
  const at = Date.UTC(2026, 11, 22, 3, 30);

  it('is that of the place the player lives in', () => {
    setPhoneZone('America/Jamaica');
    const date = new Date(at);
    expect([
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getDay(),
      date.getHours(),
      date.getMinutes()
    ]).toEqual([2026, 11, 21, 1, 22, 30]);
    expect(date.getTimezoneOffset()).toBe(300);
    expect(date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })).toBe('10:30 PM');
    expect(new Intl.DateTimeFormat('en-US', { day: 'numeric' }).format(at)).toBe('21');
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/Jamaica');
    expect(String(date)).toBe('Mon Dec 21 2026 22:30:00 GMT-0500');
    expect(date.toISOString()).toBe('2026-12-22T03:30:00.000Z');
    expect(date.toLocaleTimeString('en-US', { timeZone: 'UTC', timeStyle: 'short' })).toBe('3:30 AM');
  });

  it('also rules formatters that were made before it was known, and those that change with a move', () => {
    setPhoneZone(undefined);
    const early = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
    const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
    const tokyo = new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'Asia/Tokyo' });
    const native = early.format(at);
    setPhoneZone('America/Jamaica');
    expect(early.format(at)).toMatch(/^Dec 21, 2026, 10:30.PM$/);
    expect(day.format(at)).toBe('Dec 21');
    expect(tokyo.format(at)).toBe('22');
    setPhoneZone('Pacific/Auckland');
    expect(early.format(at)).toMatch(/^Dec 22, 2026, 4:30.PM$/);
    setPhoneZone(undefined);
    expect(early.format(at)).toBe(native);
  });

  it('reads and sets local times', () => {
    setPhoneZone('Asia/Tokyo');
    expect(new Date(2026, 0, 2, 9).getTime()).toBe(Date.UTC(2026, 0, 2, 0));
    expect(new Date('2026-01-02T09:00').getTime()).toBe(Date.UTC(2026, 0, 2, 0));
    expect(Date.parse('Jan 2, 2026 09:00')).toBe(Date.UTC(2026, 0, 2, 0));
    expect(new Date('2026-01-02').getTime()).toBe(Date.UTC(2026, 0, 2));
    expect(new Date('2026-01-02T09:00:00Z').getTime()).toBe(Date.UTC(2026, 0, 2, 9));
    expect(new Date('2026-01-02T09:00:00+01:00').getTime()).toBe(Date.UTC(2026, 0, 2, 8));
    const date = new Date(at);
    date.setHours(0, 0, 0, 0);
    expect(date.getTime()).toBe(Date.UTC(2026, 11, 21, 15));
    date.setMonth(date.getMonth() + 1, 1);
    expect(date.getTime()).toBe(Date.UTC(2026, 11, 31, 15));
  });

  it('changes with the seasons', () => {
    setPhoneZone('America/New_York');
    expect(new Date(2026, 6, 1, 12).getTime()).toBe(Date.UTC(2026, 6, 1, 16));
    expect(new Date(2026, 0, 1, 12).getTime()).toBe(Date.UTC(2026, 0, 1, 17));
    // 2:30 does not exist on this day; clocks show 3:30.
    expect(new Date(2026, 2, 8, 2, 30).getHours()).toBe(3);
  });

  it('leaves dates as they are otherwise', () => {
    setPhoneZone('Asia/Tokyo');
    const date = new Date();
    expect(date).toBeInstanceOf(Date);
    expect(Object.prototype.toString.call(date)).toBe('[object Date]');
    expect(Math.abs(Date.now() - date.getTime())).toBeLessThan(1000);
    expect(new Date(date).getTime()).toBe(date.getTime());
    expect(new Date(NaN).getHours()).toBeNaN();
    expect(JSON.parse(JSON.stringify({ date }))).toEqual({ date: date.toISOString() });
    setPhoneZone('Not/AZone');
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(own);
    expect(new Date(2026, 0, 1).getHours()).toBe(0);
  });
});
