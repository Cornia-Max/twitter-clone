import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { service } from '@/kernel/services';
import { os } from '@/os/api';
import { actors, rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { player } from '@/world/player';
import { callKind } from '@/world/ringing';
import { decline, pickUp, pressKey, startCalls } from './calls';
import { calls, callNow } from './state';
import { tried } from './callers';
import type { Player } from '@/contracts/identity';
import type * as Voice from '@/world/voice';

/* The phone rings. No Claude is behind these: what is said is not what is looked at here. */
vi.mock('@/brain', () => ({
  brain: { json: () => new Promise(() => undefined) },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
vi.mock('@/world/voice', async (actual) => ({
  ...(await actual<typeof Voice>()),
  openEar: () => undefined
}));

let stops: (() => void)[] = [];
const start = (): void => void (stops = startCalls());
const stop = (): void => stops.splice(0).forEach((end) => end());
const pass = async (ms: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
  runDueTasks(clock.now());
  await vi.advanceTimersByTimeAsync(0);
};
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 5, 3, 18) });
  for (const slice of [calls, callNow, player, actors, os]) slice.reset();
  player.set(
    (s) =>
      void (s.me = {
        firstName: 'Alex',
        lastName: 'Rivera',
        phone: '(415) 555-0142',
        home: { city: 'San Francisco', country: 'United States', timezone: 'America/Los_Angeles' },
        setupComplete: true
      } as Player)
  );
  rememberActor({ ...persona('ann'), id: 'ann', name: 'Ann Lee' });
  start();
});
afterEach(() => {
  stop();
  callNow.set((s) => void (s.call = null));
  vi.useRealTimers();
});
const last = () => calls.get().log[0];

it('a page that is closed while it rings is a missed call, and what was at stake hears of it', async () => {
  const over = vi.fn();
  callKind('test.held', { over });
  service('calls').ring({
    actorId: 'ann',
    situation: 'The payment.',
    matter: { kind: 'test.held', ref: 'p1' }
  });
  expect(callNow.get().call?.phase).toBe('incoming');
  expect(last()).toMatchObject({ rings: true });
  // The page is gone, with everything that was not saved.
  stop();
  callNow.set((s) => void (s.call = null));
  start();
  await pass(5000);
  expect(last()).toMatchObject({ outcome: 'missed' });
  expect(last().rings).toBeUndefined();
  expect(over).toHaveBeenCalledWith('p1', expect.objectContaining({ met: false, actorId: 'ann' }));
  expect(tried('ann')).toContain('The payment.');
});

it('who rings while there is no signal is told about when it is back', async () => {
  os.set((s) => void (s.quick.airplane = true));
  service('calls').ring({ actorId: 'ann', situation: 'The dog is in your garden.' });
  expect(callNow.get().call).toBeNull();
  expect(calls.get().log).toHaveLength(0);
  await pass(MINUTE);
  os.set((s) => void (s.quick.airplane = false));
  await pass(1000);
  expect(last()).toMatchObject({ outcome: 'missed', actorId: 'ann' });
  expect(calls.get().unreached).toEqual([]);
});

it('a machine plays its own words and understands keys', async () => {
  const heard: unknown[] = [];
  callKind('test.machine', {
    quiet: true,
    recording: (_, what) => {
      heard.push(what);
      return what === 'start' ? { says: ['Press 1 or 2.'] } : { says: ['Goodbye.'], over: true };
    }
  });
  service('calls').ring({
    actorId: 'ann',
    situation: 'x',
    spam: true,
    matter: { kind: 'test.machine', ref: 'm' }
  });
  pickUp();
  await pass(6000);
  expect(heard).toEqual(['start']);
  expect(callNow.get().call?.lines.map(({ text }) => text)).toContain('Press 1 or 2.');
  pressKey('2');
  await pass(20_000);
  expect(heard[1]).toEqual({ said: 'Keypad: 2' });
  expect(callNow.get().call?.phase ?? 'ended').toBe('ended');
});

it('two at the same moment are both heard: the agreed one waits behind the other', async () => {
  rememberActor({ ...persona('bob'), id: 'bob', name: 'Bob Ray' });
  service('calls').ring({ actorId: 'ann', situation: 'x' });
  service('calls').ring({ actorId: 'bob', situation: 'As agreed.', expected: true });
  expect(callNow.get().waiting?.input.actorId).toBe('bob');
  decline("I'll call you later.");
  await pass(4000);
  expect(callNow.get().call).toMatchObject({ phase: 'incoming', party: 'actor:bob' });
  // Whoever got a message instead leaves none on the machine.
  await pass(HOUR);
  expect(calls.get().voicemails.filter(({ actorId }) => actorId === 'ann')).toEqual([]);
});
