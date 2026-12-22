import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { actors } from './actors';
import { sms } from './comms';
import { leavesNumber, wishForCall } from './phone-number';
import { readArrangement, ringing, ringPlayer, startRinging } from './ringing';
import type { Actor } from '@/contracts/actors';
import type { IncomingCall } from '@/contracts/system';

vi.mock('@/brain', () => ({ brain: {}, brainAvailable: () => true, BrainError: class extends Error {} }));

const rung: IncomingCall[] = [];
let busy = false;
let talked = false;
provide('calls', {
  ring: (input) => void rung.push(input),
  busy: () => busy,
  talkedSince: () => talked,
  dial: () => null
});

const ann = (id = 'ann'): Actor => ({
  id,
  kind: 'persona',
  name: 'Ann Lee',
  real: false,
  simulatable: true,
  handles: {},
  interests: [],
  voice: '',
  traits: {
    warmth: 0.5,
    skepticism: 0.5,
    humor: 0.5,
    generosity: 0.5,
    techSavvy: 0.5,
    temper: 0.5,
    activity: 0.5
  },
  reach: 10,
  relation: { sentiment: 0, familiarity: 0, notes: [] }
});

let stops: (() => void)[] = [];
/** Noon in UTC, where somebody without a home lives. */
const NOON = Date.UTC(2026, 5, 3, 12);
const live = async (ms: number): Promise<void> => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    vi.setSystemTime(Date.now() + MINUTE);
    runDueTasks(clock.now());
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOON);
  rung.length = 0;
  busy = talked = false;
  ringing.reset();
  sms.reset();
  actors.set((s) => {
    for (const id of ['ann', 'b', 'c', 'd', 'e']) s.byId[id] = ann(id);
  });
  stops = startRinging();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  vi.useRealTimers();
});

it('hears the wish to be rung, and the opposite', () => {
  for (const text of [
    'Please call me about it now',
    'I would rather talk than write.',
    'give me a ring tonight'
  ])
    expect(wishForCall(text)).toContain('PHONED');
  for (const text of ["Don't call me again", 'They call it a cluster', 'I called you yesterday'])
    expect(wishForCall(text)).toBe('');
});

describe('an arrangement', () => {
  it('takes them for the caller unless it says that the player rings', () => {
    const text = 'When: 2026-06-04 10:30\nWho: Daniel, account desk\nAbout: papers\nWhy: go through the list';
    expect(readArrangement(text, NOON)?.playerRings).toBeUndefined();
    // A small model fills in every line it is shown, and then the phone stayed silent after "I am calling you".
    for (const line of ['Caller: Alex Rivera', 'Player rings: no', 'Player rings: Alex'])
      expect(readArrangement(`${text}\n${line}`, NOON)).toMatchObject({ why: 'go through the list' });
    for (const line of ['Caller: Alex Rivera', 'Player rings: no', 'Player rings: Alex'])
      expect(readArrangement(`${text}\n${line}`, NOON)?.playerRings).toBeUndefined();
    expect(readArrangement(`${text}\nPlayer rings: yes`, NOON)).toMatchObject({
      why: 'go through the list',
      playerRings: true
    });
  });

  it('is read from what a small model writes', () => {
    expect(
      readArrangement(
        'When: now\nWho: Dana, account manager\nAbout: 1,024 H100s\nWhy: Wants to know the start date.'
      )
    ).toMatchObject({
      now: true,
      who: { name: 'Dana', role: 'account manager' },
      about: '1,024 H100s',
      why: 'Wants to know the start date.'
    });
    expect(readArrangement('When: in 20 minutes; About: rent; Why: late again')?.at).toBe(NOON + 20 * MINUTE);
    expect(readArrangement('When: 2026-06-04 10:00\nAbout: x\nWhy: y')?.at).toBe(Date.UTC(2026, 5, 4, 10));
    expect(readArrangement('When: 2026-06-04 3:30 pm\nWhy: y')?.at).toBe(Date.UTC(2026, 5, 4, 15, 30));
    expect(readArrangement('When: cancel')?.at).toBeNull();
    expect(readArrangement('When: some day\nWhy: y')).toBeNull();
  });
});

describe('a number that is left', () => {
  it('is one that somebody can be reached at', () => {
    expect(leavesNumber('Call me at +1 (876) 555-0134 please', '')).toBe(true);
    expect(leavesNumber('Alex Rivera\nPhone: 876.555.0134', '')).toBe(true);
    expect(leavesNumber('my cell is 8765550134', '8765550134')).toBe(true);
    expect(leavesNumber('We need 1024 GPUs for $2,400,000 from 2026-07-01', '')).toBe(false);
    expect(leavesNumber('invoice 20260701-4432', '')).toBe(false);
  });
});

describe('the phone', () => {
  it('rings within the minute, by day', async () => {
    ringPlayer({ actorId: 'ann', why: 'the dog' });
    await live(2 * MINUTE);
    expect(rung).toHaveLength(1);
    expect(rung[0].situation).toContain('the dog');
  });
  it('stays silent at night, unless it was agreed or cannot wait', async () => {
    vi.setSystemTime(NOON + 14 * HOUR);
    ringPlayer({ actorId: 'ann', why: 'the dog' });
    ringPlayer({ actorId: 'b', why: 'fire', urgent: true });
    ringPlayer({ actorId: 'c', why: 'as agreed', expected: true });
    await live(5 * MINUTE);
    expect(rung.map(({ actorId }) => actorId).sort()).toEqual(['b', 'c']);
    await live(8 * HOUR);
    expect(rung.map(({ actorId }) => actorId)).toContain('ann');
  });
  it('waits while the player talks to somebody else', async () => {
    busy = true;
    ringPlayer({ actorId: 'ann', why: 'the dog' });
    await live(5 * MINUTE);
    expect(rung).toHaveLength(0);
    busy = false;
    await live(9 * MINUTE);
    expect(rung).toHaveLength(1);
  });
  it('does not ring all day long for somebody unknown', async () => {
    for (const actorId of ['ann', 'b', 'c', 'd', 'e']) ringPlayer({ actorId, why: 'selling' });
    await live(3 * MINUTE);
    expect(rung).toHaveLength(3);
  });
  it('asks where the player was, but only when they did not ring', async () => {
    ringPlayer({ actorId: 'ann', why: 'the job', at: NOON + HOUR, expected: true, playerRings: true });
    await live(HOUR + 5 * MINUTE);
    expect(rung).toHaveLength(0);
    await live(10 * MINUTE);
    expect(rung[0].situation).toContain('nothing came');
    talked = true;
    ringPlayer({ actorId: 'b', why: 'x', at: Date.now() + HOUR, expected: true, playerRings: true });
    await live(2 * HOUR);
    expect(rung).toHaveLength(1);
  });
  it('keeps only the newest arrangement with somebody', async () => {
    ringPlayer({ actorId: 'ann', why: 'at ten', at: NOON + HOUR, expected: true });
    ringPlayer({ actorId: 'ann', why: 'at eleven', at: NOON + 2 * HOUR, expected: true });
    await live(4 * HOUR);
    expect(rung.map(({ situation }) => situation.slice(0, 9))).toEqual(['at eleven']);
  });
});
