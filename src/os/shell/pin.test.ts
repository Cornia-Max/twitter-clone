import { beforeEach, expect, it } from 'vitest';
import { player } from '@/world/player';
import { forgetPin, lockoutAfter, pinState, tryPin } from './pin';
import type { Player } from '@/contracts/identity';

beforeEach(() => {
  pinState.reset();
  player.set((s) => void (s.me = { firstName: 'A', pin: '2468' } as Player));
});

it('throttles like Android', () => {
  expect([1, 4, 5, 9, 10, 11, 30].map(lockoutAfter)).toEqual([
    0, 0, 30_000, 30_000, 60_000, 120_000, 3_600_000
  ]);
});

it('blocks after five wrong tries, even for the right PIN, and opens afterwards', () => {
  const now = 1_000_000;
  for (let i = 0; i < 5; i += 1) expect(tryPin('0000', now)).toBe('wrong');
  expect(tryPin('2468', now + 1000)).toBe('blocked');
  expect(tryPin('2468', now + 31_000)).toBe('ok');
  expect(pinState.get()).toEqual({ wrong: 0, blockedUntil: 0 });
});

it('can be removed', () => {
  forgetPin();
  expect(player.get().me?.pin).toBeUndefined();
});
