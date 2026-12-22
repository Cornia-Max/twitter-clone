import { expect, test } from 'vitest';
import { DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { looksPerDay, noticedAfter, roundSize } from './interest';
import { failureIn, wordsOf, wordsOfEdits } from './pages';
import { sideBySide } from './picture';
import { dueDate, isPromising, standsIn } from './read';
import type { Change } from './state';

const DIGEST = `Address: https://quoteless.app/
Title: Quoteless
Errors visitors run into: none
Text of the front page:
Quoteless
Free forever. No ads.
Text of /pricing:
$0 for everybody`;

test('keeps the words of a page and none of what the browser says about it', () => {
  expect(wordsOf(DIGEST)).toContain('Free forever. No ads.');
  expect(wordsOf(DIGEST)).toContain('$0 for everybody');
  expect(wordsOf(DIGEST)).not.toMatch(/Address|Errors visitors/);
  expect(failureIn(DIGEST)).toBeNull();
  expect(failureIn('Address: https://a.app/\nGET / 500')).toMatch(/500/);
  expect(failureIn('The page shows nothing.')).toMatch(/blank/);
});

test('reads only what could be a promise', () => {
  expect(isPromising('good morning everyone, what a day')).toBe(false);
  expect(isPromising('Our app stays free forever')).toBe(true);
  expect(isPromising('We ship the Android version by March 15')).toBe(true);
  expect(isPromising('この製品は永遠に無料です、広告もありません。')).toBe(true);
});

test('nothing counts as said that does not stand there', () => {
  expect(standsIn('Free forever', DIGEST)).toBe(true);
  expect(standsIn('free  forever.', DIGEST)).toBe(true);
  expect(standsIn('Free for life', DIGEST)).toBe(false);
  expect(standsIn('', DIGEST)).toBe(false);
});

test('a date is only a due day when it lies ahead', () => {
  const said = Date.UTC(2026, 11, 22);
  expect(dueDate('2026-12-31', said)).toBe(Date.UTC(2026, 11, 31, 23, 59));
  expect(dueDate('2026-12-01', said)).toBeUndefined();
  expect(dueDate('soon', said)).toBeUndefined();
  expect(dueDate(null, said)).toBeUndefined();
});

test('an unknown site stays unwatched, a famous one does not for a day', () => {
  const waits = (people: number, stakes: number): (number | null)[] =>
    Array.from({ length: 60 }, (_, i) =>
      noticedAfter(looksPerDay(people, stakes), rng(`wait:${people}:${i}`))
    );
  const unknown = waits(12, 0.6);
  expect(unknown.filter((wait) => wait === null || wait > 7 * DAY).length).toBeGreaterThan(45);
  expect(waits(2_000_000, 0.6).every((wait) => wait !== null && wait < DAY)).toBe(true);
  expect(roundSize(12)).toBe(1);
  expect(noticedAfter(0)).toBeNull();
});

test('an edit of a page gives the words before and after', () => {
  const { was, now } = wordsOfEdits([
    { op: 'text', find: 'h1', was: '$20 a month', value: '$25 a month' }
  ] as unknown as Parameters<typeof wordsOfEdits>[0]);
  expect(was).toBe('$20 a month');
  expect(now).toBe('$25 a month');
});

const CHANGE: Change = {
  id: 'c',
  by: 'player',
  name: 'quoteless.app',
  place: 'site',
  where: 'quoteless.app',
  url: 'https://quoteless.app/',
  at: 5 * DAY,
  before: DAY,
  parts: [{ was: 'Free forever <3', now: '$19 a month', what: 'It costs money now' }],
  broke: [],
  stakes: 0.7
};

test('the two versions side by side are one valid picture', () => {
  const picture = sideBySide(CHANGE);
  const svg = decodeURIComponent(picture!.url.slice(picture!.url.indexOf(',') + 1));
  expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')).toBeNull();
  expect(svg).toContain('&lt;3');
  expect(sideBySide({ ...CHANGE, parts: [{ was: 'gone', now: '', what: '' }] })).toBeUndefined();
});
