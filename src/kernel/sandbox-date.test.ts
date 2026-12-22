import { afterEach, expect, test } from 'vitest';
import { clock, DAY } from './clock';
import { sandboxDate } from './sandbox-date';

afterEach(() => clock.resetOffset());

test('nothing is touched while both calendars agree', () => {
  expect(sandboxDate()).toBe('');
});

test('code of this world sees the date of this world', () => {
  clock.advance(40 * DAY);
  const run = (code: string): unknown =>
    new Function(
      `const g = {}; ((globalThis) => {${sandboxDate()}})(g); return ((Date) => ${code})(g.Date)`
    )();
  // The real constructor is shared with this test: put it back.
  try {
    expect(Math.abs((run('Date.now()') as number) - clock.now())).toBeLessThan(50);
    expect(Math.abs((run('+new Date()') as number) - clock.now())).toBeLessThan(50);
    expect(run("new Date('2030-01-02T00:00:00Z').toISOString()")).toBe('2030-01-02T00:00:00.000Z');
    expect(run('new Date() instanceof Date && new Date().constructor === Date')).toBe(true);
    expect(run('Date.UTC(2030, 0, 2)')).toBe(Date.UTC(2030, 0, 2));
    expect(run('typeof Date()')).toBe('string');
  } finally {
    Date.prototype.constructor = Date;
  }
});
