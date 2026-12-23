import { expect, it } from 'vitest';
import { byTheirNameIn, player } from '@/world/player';
import { jobTitle } from './seat';

it('prints the job on the badge, never who gave it or when', () => {
  const job = (...said: (string | undefined)[]): string => jobTitle('Nintendo', ...said);
  expect(job('President of Nintendo')).toBe('President');
  expect(job('Representative Director and President, from today')).toBe(
    'Representative Director and President'
  );
  expect(job('Appointment of the Chief Executive')).toBe('Chief Executive');
  expect(job('Board of Nintendo, first session with the new head', 'President')).toBe('President');
  expect(job('Board')).toBe('Chief Executive Officer');
  expect(job('Head of Nintendo', undefined)).toBe('Chief Executive Officer');
  expect(job('Head Coach')).toBe('Head Coach');
  expect(job('Chair of the Board')).toBe('Chair of the Board');
  expect(jobTitle('Yahoo! (US)', 'CEO at Yahoo! (US)')).toBe('CEO at Yahoo!');
});

it('calls the player by name in everything that is written about them', () => {
  player.set(
    (s) => ({ ...s, me: { ...(s.me ?? {}), firstName: 'Ada', lastName: 'Lund', name: 'Ada Lund' } }) as never
  );
  const answer = byTheirNameIn({ lines: ['The player is the one appointed from today.'], n: 3, none: null });
  expect(answer.lines[0]).not.toMatch(/player/i);
  expect(answer).toMatchObject({ n: 3, none: null });
});
