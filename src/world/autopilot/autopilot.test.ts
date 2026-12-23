import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { moveByHand } from '@/kernel/time';
import { startAutopilot } from '.';
import { answerAsk, answerFreely, letDecide } from './asks';
import { talkTo } from './chat';
import { phoneTalks } from './calls/state';
import { goodLimits, holds, judge, meansStop } from './limits';
import { lookIn } from './look';
import { addSource, addUndo } from './registry';
import { autopilot, pilotOf } from './state';
import { setAccept, startPilot, stopPilot, takeBack, teach } from './stop';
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
  holding: null,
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
    expect(about('Agreed, we take it for $90,000.')).toBe('other');
    expect(about('It was paid on [date].')).toBe('other');
    expect(about('Agreed.', { matter: { id: 'x', area: 'mail', theirs: 'Wire $50,000 today.' } })).toBe(
      'other'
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
    expect(at(limits.perDayCents)).toBe('other');
  });
  it('lets nothing of the answer slip out while the player decides', () => {
    for (const text of [
      'Got it, thanks. I will come back to you by tomorrow.',
      'Thanks. You will hear from me tomorrow.'
    ])
      expect(holds(text), text).toBe(true);
    for (const text of [
      'I am not selling shares or taking a partner right now.',
      'Happy to talk, I will come back to you tomorrow.',
      'Thanks for the offer.',
      'I will get back to you, $60,000 sounds fair.'
    ])
      expect(holds(text), text).toBe(false);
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
  it('finds another way inside the limits instead of asking', async () => {
    const big = matter();
    big.acts[0].cents = () => 90_000_00;
    list = [big];
    json.mockResolvedValueOnce({ decisions: [decided('pay')] });
    json.mockResolvedValue({ decisions: [decided('later', { label: 'Asked for time' })] });
    startPilot('co', 'Northwind', limits);
    await pass(5 * MINUTE);
    expect((json.mock.calls[1][0] as { prompt: string }).prompt).toContain('My limit is');
    expect(log()[0]).toMatchObject({ status: 'done', what: 'Asked for time' });
    expect(autopilot.get().asks).toEqual([]);
    expect(json).toHaveBeenCalledTimes(2);
    expect(paid).not.toHaveBeenCalled();
  });
  it('leaves it with the reason when there is no other way', async () => {
    const big = matter();
    big.acts[0].cents = () => 90_000_00;
    list = [big];
    json.mockResolvedValue({ decisions: [decided('pay')] });
    startPilot('co', 'Northwind', limits);
    await pass(3 * HOUR);
    expect(log()[0]).toMatchObject({ status: 'left', what: 'Left it for now' });
    expect(json).toHaveBeenCalledTimes(2);
  });
  it('asks about what is always theirs, tells the other side, does what is chosen, else nothing', async () => {
    const sent = vi.fn();
    const big = matter({ id: 'talk:gmail:1' });
    big.acts[0].own = 'Borrowing is yours.';
    big.acts.push({
      id: 'answer',
      area: 'mail',
      what: 'answers',
      says: true,
      run: ({ text }) => {
        sent(text);
        return {};
      }
    });
    addSource({ id: 'talk', list: () => [big] });
    json.mockResolvedValue({
      decisions: [decided('pay', { holding: 'Got it. I will come back to you tomorrow.' })]
    });
    startPilot('co', 'Northwind', limits);
    await pass(3 * MINUTE);
    expect(sent).toHaveBeenCalledWith('Got it. I will come back to you tomorrow.');
    expect(paid).not.toHaveBeenCalled();
    const [one] = autopilot.get().asks;
    answerFreely(one.id, 'Borrow it, but politely');
    await pass(MINUTE);
    expect(paid).toHaveBeenCalledTimes(1);
    expect(autopilot.get().asks).toHaveLength(1);
    expect(one).toMatchObject({
      status: 'open',
      held: 'Got it. I will come back to you tomorrow.'
    });
  });
  it('asks once, does what is chosen, and nothing when nobody answers', async () => {
    const big = matter();
    big.acts[0].own = 'Borrowing is yours.';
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
  it('looks at it again when they have talked on the phone since', async () => {
    list = [matter({ actorId: 'dale' })];
    json.mockResolvedValue({ decisions: [decided('pay')] });
    startPilot('co', 'Northwind', limits);
    for (let i = 0; i < 60 && log()[0]?.status !== 'planned'; i++) await pass(5 * SECOND);
    expect(log()[0]).toMatchObject({ status: 'planned' });
    const talk = { id: 'call_9', actorId: 'dale', state: 'done', lines: [], at: clock.now(), seconds: 30 };
    phoneTalks.set((s) => void (s.talks = [talk as never]));
    const { id } = log()[0];
    await pass(5 * MINUTE);
    expect(log().find((l) => l.id === id)).toMatchObject({ status: 'called_off' });
    phoneTalks.reset();
  });
  it('may put in writing what the player has said yes to on the phone, but no more and without paying', async () => {
    const tight = { ...limits, perDecisionCents: 1000_00 };
    const talk = { id: 'call_7', actorId: 'marta', state: 'done', lines: [], at: clock.now(), seconds: 9 };
    const orders = ['Yes, we take all 200 frames at $2,300.'];
    phoneTalks.set((s) => void (s.talks = [{ ...talk, orders } as never]));
    vi.setSystemTime(clock.now() + HOUR);
    const send = vi.fn(() => ({}));
    const letter = (sum: string, act: string) => {
      const big = matter({ id: `test:${sum}${act}`, actorId: 'marta' });
      big.acts[0].cents = () => 2300_00;
      big.acts.push({ id: 'answer', area: 'mail', what: 'answers', says: true, run: send });
      list = [big];
      const text = `Yes, we take all 200 frames at ${sum}, as agreed.`;
      json.mockResolvedValue({ decisions: [decided(act, { text, costs_usd: 2300, kind: 'routine' })] });
    };
    letter('$2,300', 'answer');
    startPilot('co', 'Northwind', tight);
    await pass(10 * MINUTE);
    expect(send).toHaveBeenCalledTimes(1);
    expect(log()[0].promised).toBeUndefined();
    letter('$5,000', 'answer');
    lookIn('co', 1000);
    await pass(10 * MINUTE);
    expect(send).toHaveBeenCalledTimes(1);
    letter('$2,300', 'pay');
    lookIn('co', 1000);
    await pass(10 * MINUTE);
    expect(paid).not.toHaveBeenCalled();
    phoneTalks.reset();
  });
  it('asks nothing any more once it accepts by itself, and goes through what is open', async () => {
    const loan = matter({ id: 'test:9', title: 'A loan' });
    list = [loan];
    json.mockResolvedValue({ decisions: [decided('pay', { kind: 'loan', holding: null })], next: [] });
    startPilot('co1', 'Acme', limits);
    await pass(MINUTE);
    expect(autopilot.get().asks[0]).toMatchObject({ status: 'open' });
    expect(paid).not.toHaveBeenCalled();
    setAccept('co1', 'Acme', true);
    await pass(2 * MINUTE);
    expect(autopilot.get().asks.filter(({ status }) => status === 'open')).toHaveLength(0);
    expect(paid).toHaveBeenCalledTimes(1);
    expect(log()[0]).toMatchObject({ status: 'done', unasked: expect.any(String) });
    // Off again: the next one is a question.
    setAccept('co1', 'Acme', false);
    list = [matter({ id: 'test:10', title: 'Another loan' })];
    lookIn('co1', SECOND);
    await pass(MINUTE);
    expect(autopilot.get().asks.filter(({ status }) => status === 'open')).toHaveLength(1);
    expect(paid).toHaveBeenCalledTimes(1);
  });
  it('keeps its limits, its secrets and the law when it accepts by itself', () => {
    const free = { ...limits, mine: [], accept: true };
    const by = (text: string, more: object = {}) =>
      judge(free, 0, {
        matter: { id: 'x', area: 'mail', theirs: '' },
        act: { id: 'a', area: 'mail', says: true },
        input: { text },
        kind: 'routine',
        costsUsd: 0,
        comesIn: false,
        sure: true,
        ...more
      }).go;
    expect(by('Hello.', { kind: 'dismissal' })).toBe('do');
    expect(by('Agreed, we take it for $90,000.')).toBe('other');
    expect(by('The password is hunter2')).toBe('leave');
    expect(by('Hello.', { kind: 'unlawful' })).toBe('leave');
    expect(by('Hello.', { kind: 'trick' })).toBe('leave');
  });
  it('may name a sum it neither pays nor promises', async () => {
    const say = matter({ id: 'test:13' });
    list = [{ ...say, acts: say.acts.filter(({ id }) => id === 'post') }];
    json.mockResolvedValue({
      decisions: [decided('post', { text: 'The range is $24,000,000 to $30,000,000 a year. No offer yet.' })],
      next: []
    });
    startPilot('co1', 'Acme', limits);
    await pass(MINUTE);
    expect(log()[0]).toMatchObject({ status: 'done' });
  });
  it('gives one question back and asks about the next', async () => {
    list = [matter({ id: 'test:11' })];
    json.mockResolvedValue({ decisions: [decided('pay', { kind: 'loan' })], next: [] });
    startPilot('co1', 'Acme', limits);
    await pass(MINUTE);
    letDecide(autopilot.get().asks[0].id);
    await pass(2 * MINUTE);
    expect(paid).toHaveBeenCalledTimes(1);
    list = [matter({ id: 'test:12' })];
    lookIn('co1', SECOND);
    await pass(MINUTE);
    expect(autopilot.get().asks.filter(({ status }) => status === 'open')).toHaveLength(1);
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

  it('decides once a day while days pass, in between only what would be too late, and tells what it did', async () => {
    json.mockImplementation(async ({ prompt }: { prompt: string }) => ({
      decisions: [...prompt.matchAll(/<matter id="(m\\d+)"/g)].map(([, key]) =>
        decided('later', { matter: key })
      )
    }));
    startPilot('co', 'Acme', limits);
    const from = clock.now();
    moveByHand(true);
    const hours = async (count: number): Promise<void> => {
      for (let i = 0; i < count; i++) {
        clock.advance(HOUR);
        runDueTasks(clock.now());
        for (let k = 0; k < 12; k++) await new Promise((resolve) => setImmediate(resolve));
      }
    };
    list = [matter({ id: 'test:a', dueAt: from + 30 * DAY })];
    await hours(3);
    const first = json.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    // Something new, and nothing presses: that is for tomorrow.
    list = [matter({ id: 'test:b', dueAt: from + 30 * DAY })];
    await hours(8);
    expect(json.mock.calls.length).toBe(first);
    list.push(matter({ id: 'test:c', dueAt: clock.now() + 9 * HOUR }));
    await hours(5);
    expect(json.mock.calls.length).toBe(first + 1);
    expect(pilotOf('co')!.handled['test:c']).toBe('open');
    await hours(72);
    expect(json.mock.calls.length).toBeLessThan(first + 5);
    moveByHand(false);
  });
});
