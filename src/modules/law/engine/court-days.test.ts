import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { player } from '@/world/player';
import { startCalendar } from '@/modules/basics/engine/calendar/calendar';
import { courtDay, isShut } from './docket';

const at = (text: string): number => Date.parse(text);
const day = (time: number, timeZone: string): string =>
  new Date(time).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone });

beforeAll(async () => {
  await player.ready;
  startCalendar();
});
const liveIn = (countryCode: string, timezone: string): void =>
  player.set((s) => {
    s.me = { ...s.me, home: { ...s.me?.home, countryCode, timezone } } as never;
  });

describe('the days a court is open', () => {
  beforeEach(() => void vi.useFakeTimers({ now: at('2026-12-23T12:00:00Z'), toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  it('moves a hearing off Christmas and the weekend after it', () => {
    liveIn('JM', 'America/Jamaica');
    expect(day(courtDay(at('2026-12-25T15:00:00Z'), 10, 'America/Jamaica'), 'America/Jamaica')).toMatch(
      /^Dec 2[89], 2026, 10:00/
    );
    expect(isShut(at('2026-12-25T15:00:00Z'))).toBe(true);
    expect(isShut(at('2026-12-23T15:00:00Z'))).toBe(false);
  });

  it('knows the holidays of the country, not only the American ones', () => {
    liveIn('DE', 'Europe/Berlin');
    // The Day of German Unity 2028 is a Tuesday; Thanksgiving is a Thursday like any other there.
    expect(isShut(at('2028-10-03T10:00:00Z'))).toBe(true);
    expect(isShut(at('2026-11-26T10:00:00Z'))).toBe(false);
    liveIn('US', 'America/New_York');
    expect(isShut(at('2026-11-26T15:00:00Z'))).toBe(true);
    expect(isShut(at('2028-10-03T15:00:00Z'))).toBe(false);
  });

  it('counts the day by the clock on the wall there', () => {
    liveIn('US', 'America/New_York');
    // Already the 26th in London, still Christmas in New York.
    expect(isShut(at('2028-12-26T02:00:00Z'))).toBe(true);
    expect(isShut(at('2028-12-26T15:00:00Z'))).toBe(false);
  });
});
