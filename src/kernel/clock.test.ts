import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE, SECOND, WEEK } from './clock';

const START = Date.UTC(2026, 11, 22, 12);
const pass = (ms: number): void => void vi.setSystemTime(Date.now() + ms);

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['Date'] });
  clock.resetOffset();
});
afterEach(() => {
  clock.resetOffset();
  vi.useRealTimers();
});

describe('the clock', () => {
  it('is the real one until somebody changes it', () => {
    pass(HOUR);
    expect(clock.now()).toBe(START + HOUR);
    expect(clock.ahead()).toBe(0);
    expect(clock.history()).toHaveLength(0);
  });

  it('runs faster and slower without a jump', () => {
    clock.setSpeed(60);
    expect(clock.now()).toBe(START);
    pass(SECOND);
    expect(clock.now()).toBe(START + MINUTE);
    clock.setSpeed(10);
    pass(SECOND);
    expect(clock.now()).toBe(START + MINUTE + 10 * SECOND);
    clock.setSpeed(1);
    pass(MINUTE);
    expect(clock.now()).toBe(START + MINUTE + 10 * SECOND + MINUTE);
  });

  it('stands still while it is moved by hand', () => {
    clock.setSpeed(0);
    pass(10 * SECOND);
    expect(clock.now()).toBe(START);
    clock.advance(DAY);
    pass(10 * SECOND);
    expect(clock.now()).toBe(START + DAY);
    clock.setSpeed(1);
    pass(SECOND);
    expect(clock.now()).toBe(START + DAY + SECOND);
  });

  it('counts the time a sleeping computer slept as it really was', () => {
    clock.setSpeed(60);
    for (let i = 0; i < 60; i++) {
      pass(SECOND);
      clock.touch();
    }
    expect(clock.now()).toBe(START + HOUR);
    pass(8 * HOUR);
    const woke = clock.now();
    expect(woke - START - HOUR).toBeLessThan(8 * HOUR + 6 * MINUTE);
    clock.touch();
    pass(SECOND);
    expect(clock.now() - woke).toBe(MINUTE);
  });

  it('goes on where a saved world was, in real time', () => {
    clock.setSpeed(60);
    pass(3 * SECOND);
    clock.touch();
    const saved = structuredClone(clock.history());
    const reached = clock.now();
    clock.resetOffset();
    pass(DAY);
    clock.restore(saved, reached);
    expect(clock.speed()).toBe(1);
    expect(clock.now() - reached).toBeGreaterThanOrEqual(DAY - 10 * SECOND);
    expect(clock.now() - reached).toBeLessThan(DAY + 6 * MINUTE);
  });

  it('is where a skip was when the page was closed in the middle of it', () => {
    clock.setSpeed(0);
    clock.advance(3 * DAY);
    const saved = structuredClone(clock.history());
    clock.resetOffset();
    pass(HOUR);
    clock.restore(saved, START + 3 * DAY);
    expect(clock.now()).toBe(START + 3 * DAY + HOUR);
  });

  it('never goes back once a world runs, whatever the device says', () => {
    clock.restore([], 0);
    pass(HOUR);
    const reached = clock.now();
    pass(-6 * HOUR);
    expect(clock.now()).toBe(reached);
    pass(MINUTE);
    expect(clock.now()).toBe(reached + MINUTE);
    // Not at the next start either.
    clock.restore([], reached + MINUTE);
    expect(clock.now()).toBe(reached + MINUTE);
  });

  it('stands still for a twitch of the device clock and forgets about it', () => {
    clock.restore([], 0);
    pass(HOUR);
    clock.now();
    pass(-500);
    expect(clock.now()).toBe(START + HOUR);
    pass(SECOND);
    expect(clock.now()).toBe(START + HOUR + 500);
    expect(clock.history()).toHaveLength(0);
  });

  it('survives a damaged history', () => {
    clock.restore([{ real: NaN, world: 1, speed: 1 }, null as never], START);
    expect(clock.now()).toBe(START);
  });
});

describe('real dates in this world', () => {
  it('leaves them alone in a world that never skipped', () => {
    expect(clock.fromReal(START - WEEK)).toBe(START - WEEK);
    expect(clock.fromReal(START + HOUR)).toBe(START + HOUR);
  });

  it('keeps what was before a skip and makes what came after as old as it is', () => {
    pass(HOUR);
    clock.advance(WEEK);
    pass(HOUR);
    expect(clock.fromReal(START)).toBe(START);
    expect(clock.fromReal(START + HOUR - 1)).toBe(START + HOUR - 1);
    const posted = Date.now() - 10 * MINUTE;
    expect(clock.now() - clock.fromReal(posted)).toBe(10 * MINUTE);
  });

  it('follows every stretch, also fast ones, and never leaves the order', () => {
    clock.advance(WEEK);
    pass(HOUR);
    clock.setSpeed(60);
    for (let i = 0; i < 600; i++) {
      pass(SECOND);
      clock.touch();
    }
    clock.setSpeed(1);
    pass(HOUR);
    clock.advance(DAY);
    pass(MINUTE);
    const inFast = START + HOUR + 5 * MINUTE;
    expect(clock.fromReal(inFast)).toBe(START + WEEK + HOUR + 5 * HOUR);
    let before = -Infinity;
    for (let real = START - DAY; real <= Date.now(); real += 37 * SECOND) {
      const world = clock.fromReal(real);
      expect(world).toBeGreaterThanOrEqual(before);
      expect(world).toBeLessThanOrEqual(clock.now());
      before = world;
    }
  });

  it('puts what is still to come as far ahead as it is', () => {
    clock.advance(WEEK);
    expect(clock.fromReal(Date.now() + 2 * HOUR)).toBe(clock.now() + 2 * HOUR);
  });

  it('forgets the oldest changes and stays in order', () => {
    for (let i = 0; i < 900; i++) {
      pass(MINUTE);
      clock.advance(MINUTE);
    }
    expect(clock.history().length).toBeLessThanOrEqual(400);
    expect(clock.now() - Date.now()).toBe(900 * MINUTE);
    expect(clock.fromReal(START)).toBe(START);
    expect(clock.fromReal(Date.now() - 10 * MINUTE)).toBeLessThanOrEqual(clock.now());
  });
});
