import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { startAutopilot } from '.';
import { answerAsk } from './asks';
import { talkTo } from './chat';
import { goodLimits, judge, meansStop } from './limits';
import { addSource, addUndo } from './registry';
import { autopilot, pilotOf } from './state';
import { startPilot, stopPilot, takeBack, teach } from './stop';
import type { Matter } from './types';

const { json } = vi.hoisted(() => ({ json: vi.fn() }));
vi.mock('@/brain', async (original) => ({
  ...(await original<object>()),
  brain: { json },
  brainAvailable: () => true
}));

const limits = { ...goodLimits(100_000_00), aim: 'Stay out of debt' };
const paid = vi.fn();
const undone = vi.fn(() => true);
let list: Matter[] = [];
const matter = (more: Partial<Matter> = {}): Matter => ({
  id: 'test:1',
  area: 'bills',
  title: 'Hetzner',
  at: clock.now(),
  stamp: 'open',
  facts: 'An invoice over $120.',
  theirs: '',
  app: 'bank',
  path: '/',
  acts: [
    {
      id: 'pay',
      area: 'bills',
      what: 'pays it',
      cents: () => 120_00,
      run: (_, on) => {
        if (!on()) throw new Error('Called off.');
        paid();
        return {};
      }
    },
    { id: 'later', area: 'bills', what: 'waits', run: () => ({}) },
    {
      id: 'post',
      area: 'posts',
      what: 'posts',
      says: true,
      run: () => ({ undo: { kind: 'test', ref: 'x' } })
    }
  ],
  ...more
});
const decided = (act: string, more: object = {}): object => ({
  matter: 'm1',
  act,
  label: 'Paid it',
  why: 'It is due.',
  text: null,
  usd: null,
  pick: null,
  papers: [],
  kind: 'routine',
  costs_usd: 0,
  comes_in: false,
  sure: 'sure',
  careful: null,
  ...more
});

/** Lets the world go on, thought by thought. */
async function pass(ms: number): Promise<void> {
  const until = clock.now() + ms;
  while (clock.now() < until) {
    vi.setSystemTime(Math.min(until, clock.now() + 5 * SECOND));
    await runDueTasks(clock.now());
    await new Promise((resolve) => setImmediate(resolve));
  }
}
const log = () => autopilot.get().log;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-04T15:00:00Z'));
  autopilot.reset();
  json.mockReset();
  paid.mockClear();
  undone.mockClear();
  list = [];
  startAutopilot();
  addSource({ id: 'test', list: () => list });
  addUndo('test', () => true, undone);
});

describe('limits', () => {
  const pilot = { ...limits, mine: [] };
  const act = { id: 'a', area: 'mail' as const, what: '', says: true };
  const about = (text: string, more: object = {}) =>
    judge(pilot, 0, {
      matter: { id: 'x', area: 'mail', theirs: '' },
      act,
      input: { text },
      kind: 'routine',
      costsUsd: 0,
      comesIn: false,
      sure: true,
      ...more
    }).go;

  it('lets it answer and stops it where money or law begins', () => {
    expect(about('Thank you, we are looking into it.')).toBe('do');
    expect(about('Agreed, we take it for $90,000.')).toBe('ask');
    expect(about('Agreed.', { matter: { id: 'x', area: 'mail', theirs: 'Wire $50,000 today.' } })).toBe(
      'ask'
    );
    expect(about('We accept full liability for this.')).toBe('ask');
    expect(
      about('See you.', { matter: { id: 'x', area: 'mail', theirs: 'We will see you in court.' } })
    ).toBe('ask');
    expect(about('Hello.', { kind: 'dismissal' })).toBe('ask');
    expect(about('Hello.', { kind: 'trick' })).toBe('leave');
    expect(about('The password is hunter2')).toBe('leave');
    expect(about('Send it in bitcoin.')).toBe('leave');
  });
  it('counts what was spent that day', () => {
    const pay = { id: 'p', area: 'bills' as const, what: '', cents: () => limits.perDecisionCents };
    const at = (spent: number) =>
      judge(pilot, spent, {
        matter: { id: 'x', area: 'bills' },
        act: pay,
        input: {},
        kind: 'routine',
        costsUsd: 0,
        comesIn: false,
        sure: true
      }).go;
    expect(at(0)).toBe('do');
    expect(at(limits.perDayCents)).toBe('ask');
  });
  it('understands stop, and only stop', () => {
    for (const text of [
      'stop',
      'STOP!!',
      'pls stop',
      'please stop now',
      'ok stop it',
      'turn it off',
      'no no stop'
    ])
      expect(meansStop(text), text).toBe(true);
    for (const text of [
      'stop answering Dana',
      'did the leak stop yesterday when they came',
      'how much did you spend'
    ])
      expect(meansStop(text), text).toBe(false);
  });
});

describe('at work', () => {
  it('decides, waits a moment, does it once and writes it down', async () => {
    list = [matter()];
    json.mockResolvedValue({ decisions: [decided('pay')] });
    startPilot('co', 'Northwind', limits);
    await pass(10 * SECOND);
    expect(log()[0]).toMatchObject({ status: 'planned', cents: 120_00 });
    expect(paid).not.toHaveBeenCalled();
    await pass(2 * MINUTE);
    expect(log()[0].status).toBe('done');
    await pass(5 * HOUR);
    expect(paid).toHaveBeenCalledTimes(1);
    expect(json).toHaveBeenCalledTimes(1);
  });
  it('stops at once and does not catch up on what was called off', async () => {
    list = [matter()];
    json.mockResolvedValue({ decisions: [decided('pay')] });
    startPilot('co', 'Northwind', limits);
    await pass(10 * SECOND);
    expect(stopPilot('co')).toContain('called off');
    await pass(HOUR);
    expect(paid).not.toHaveBeenCalled();
    startPilot('co', 'Northwind', limits);
    await pass(HOUR);
    expect(paid).not.toHaveBeenCalled();
  });
  it('throws away what it was still thinking about when it was stopped', async () => {
    list = [matter()];
    let answer: (value: object) => void = () => undefined;
    json.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    startPilot('co', 'Northwind', limits);
    vi.setSystemTime(clock.now() + 5 * SECOND);
    void runDueTasks(clock.now());
    await vi.waitFor(() => expect(json).toHaveBeenCalled());
    stopPilot('co');
    answer({ decisions: [decided('pay')] });
    await pass(10 * MINUTE);
    expect(log()).toEqual([]);
    expect(paid).not.toHaveBeenCalled();
  });
  it('asks above the limit, does what is chosen, and nothing when nobody answers', async () => {
    const big = matter();
    big.acts[0].cents = () => 90_000_00;
    list = [big, { ...big, id: 'test:2', acts: big.acts }];
    json.mockResolvedValue({ decisions: [decided('pay'), decided('pay', { matter: 'm2' })] });
    startPilot('co', 'Northwind', limits);
    await pass(10 * MINUTE);
    const [a, b] = autopilot.get().asks;
    expect([a.status, b.status]).toEqual(['open', 'open']);
    expect(paid).not.toHaveBeenCalled();
    await answerAsk(a.id, 'would');
    await pass(MINUTE);
    expect(paid).toHaveBeenCalledTimes(1);
    await pass(DAY + HOUR);
    expect(autopilot.get().asks.find(({ id }) => id === b.id)?.status).toBe('lapsed');
    expect(paid).toHaveBeenCalledTimes(1);
  });
  it('takes back, learns the rule and decides once more', async () => {
    list = [matter()];
    json.mockResolvedValueOnce({
      decisions: [decided('post', { text: 'We are growing.', label: 'Posted' })]
    });
    json.mockResolvedValue({ decisions: [decided('later')] });
    startPilot('co', 'Northwind', limits);
    await pass(3 * MINUTE);
    expect(log()[0].status).toBe('done');
    expect(teach(log()[0].id, 'No posts about growth')).toBe('again');
    expect(undone).toHaveBeenCalledTimes(1);
    expect(pilotOf('co')?.rules[0].text).toBe('No posts about growth');
    await pass(MINUTE);
    expect((json.mock.calls[1][0] as { prompt: string }).prompt).toContain('No posts about growth');
    expect(takeBack('nothing')).toBe(false);
  });
  it('hears "stop" in its chat without asking anybody', async () => {
    startPilot('co', 'Northwind', limits);
    await talkTo('co', 'stop');
    expect(pilotOf('co')?.on).toBe(false);
    expect(json).not.toHaveBeenCalled();
    expect(autopilot.get().chat.co.at(-1)?.text).toContain('Stopped');
  });
});
