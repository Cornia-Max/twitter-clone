import { describe, expect, it } from 'vitest';
import { duringTheDay } from './desk';

const hours = (at: number, timeZone: string): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(
    at
  );
const [SF, KINGSTON, DELHI] = ['America/Los_Angeles', 'America/Jamaica', 'Asia/Kolkata'];

describe('when somebody comes to the head of a company', () => {
  it('is in working hours of the office and of the head', () => {
    // 1:50 in the night of a Wednesday in Kingston.
    const night = Date.UTC(2026, 11, 23, 6, 50);
    const at = duringTheDay(night, SF, KINGSTON);
    expect(hours(at, SF)).toBe('Wed 09:00');
    expect(hours(at, KINGSTON)).toBe('Wed 12:00');
  });
  it('goes by the office when the two never work at the same time', () => {
    expect(hours(duringTheDay(Date.UTC(2026, 11, 23, 6, 50), SF, DELHI), SF)).toBe('Wed 09:00');
  });
  it('is never on a weekend, and stays where it is when that is fine', () => {
    expect(hours(duringTheDay(Date.UTC(2026, 11, 26, 18), SF), SF)).toBe('Mon 09:00');
    const fine = Date.UTC(2026, 11, 23, 19, 10);
    expect(duringTheDay(fine, SF, KINGSTON)).toBe(fine);
  });
});
