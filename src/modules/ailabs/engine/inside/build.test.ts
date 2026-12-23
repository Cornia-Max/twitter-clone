import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks, unfinishedTasks } from '@/kernel/scheduler';
import { hands, startJob } from '@/world/hands';
import { holdings } from '@/world/holdings';
import { headlines } from '@/world/headlines';
import { sites } from '@/world/sites';
import {
  again,
  drop,
  hold,
  leftAsItWas,
  notesUrl,
  otherDate,
  readWanted,
  releaseNow,
  startBuilding,
  takeOn,
  tryEarly
} from './build';
import { featureById, featureLines, features, inApp } from './features';

const built = {
  icon: 'sparkles',
  behaviour: 'You ask one question at a time and never give the solution away before the third try.',
  says: '',
  html: '',
  bug: 'It forgets the count after a table.',
  repair: 'The count is kept in the chat.',
  release: 'Exam mode asks you questions. It is in the plus menu.',
  help: 'Tap plus and switch it on.',
  post: 'Claude can now quiz you.',
  note: 'You can try it now.'
};
const WANTED = readWanted('"Exam mode" | menu | asks questions until it sits | long answers get shorter')!;

vi.mock('./crew', async (original) => ({
  ...(await original()),
  buildersOf: () => [{ actorId: 'hq:kim', name: 'Kim Ode', title: 'Front end' }]
}));
vi.mock('@/brain', async (original) => ({ ...(await original()), brainAvailable: () => true }));

describe('something new for the app', () => {
  let stop: (() => void)[] = [];
  let now = 0;
  const pass = async (days: number): Promise<void> => {
    now += days * DAY;
    runDueTasks(now);
    await vi.waitFor(() => expect(unfinishedTasks()).toBe(0));
  };
  beforeEach(() => {
    for (const slice of [features, holdings, headlines, sites]) slice.reset();
    now = clock.now();
    vi.spyOn(clock, 'now').mockImplementation(() => now);
    vi.spyOn(brain, 'json').mockResolvedValue(built as never);
    holdings.set((s) => {
      s.items['org:anthropic.com'] = {
        companyId: 'org:anthropic.com',
        name: 'Anthropic',
        domain: 'anthropic.com',
        share: 0.0005,
        costCents: 0,
        since: now - DAY,
        control: true
      };
    });
    stop = startBuilding();
  });
  afterEach(() => {
    for (const end of stop) end();
    vi.restoreAllMocks();
  });

  it('reads what an engineer writes down, and nothing half', () => {
    expect(WANTED).toMatchObject({ name: 'Exam mode', spot: 'menu', price: 'long answers get shorter' });
    expect(readWanted('Exam mode | settings | asks')).toMatchObject({ spot: 'switch' });
    expect(readWanted('Exam mode | somewhere | asks')).toBeNull();
    expect(readWanted('just do it')).toBeNull();
    expect(readWanted()).toBeNull();
  });

  it('takes days, can be tried early by the head, and is there for everybody on its day', async () => {
    const id = takeOn('anthropic', 'hq:kim', WANTED, 4);
    expect(inApp('anthropic')).toEqual([]);
    await pass(1.5);
    expect(featureById(id)?.stage).toBe('preview');
    expect(inApp('anthropic')).toEqual([]);
    tryEarly(id, true);
    expect(featureLines('anthropic', [id]).join()).toContain(built.behaviour);
    expect(featureLines('anthropic', []).join()).not.toContain(built.behaviour);
    await pass(1.6);
    expect(featureById(id)?.repaired).toBe(true);
    await pass(1);
    expect(featureById(id)?.stage).toBe('out');
    expect(featureLines('anthropic', [id]).join()).not.toContain(built.bug);
    expect(headlines.get().items[0].title).toContain('Exam mode');
    expect(Object.values(sites.get().pages).find(({ url }) => url === notesUrl('anthropic'))?.body).toContain(
      'Exam mode'
    );
  });

  it('goes out with its fault when the head does not wait for the review', async () => {
    const id = takeOn('anthropic', 'hq:kim', WANTED, 4);
    await pass(1.5);
    releaseNow(id);
    await pass(0.01);
    expect(featureById(id)).toMatchObject({ stage: 'out', repaired: false });
    expect(featureLines('anthropic', [id]).join()).toContain(built.bug);
    drop(id);
    expect(inApp('anthropic')).toEqual([]);
  });

  it('waits for the word of the head when told to', async () => {
    const id = takeOn('anthropic', 'hq:kim', WANTED, 4);
    await pass(1.5);
    hold(id, true);
    await pass(10);
    expect(featureById(id)?.stage).toBe('preview');
    hold(id, false);
    await pass(0.01);
    expect(featureById(id)?.stage).toBe('out');
  });

  it('moves to where the head wants it, and only then', async () => {
    const id = takeOn('anthropic', 'hq:kim', { ...WANTED, spot: 'switch' }, 4);
    again(id, 'answers: shorter ones', 1, now);
    expect(featureById(id)?.spot).toBe('switch');
    again(id, 'menu: beside the message box, as agreed', 1, now);
    expect(featureById(id)).toMatchObject({ spot: 'menu', stage: 'building' });
    await pass(2);
    expect(featureById(id)?.stage).toBe('preview');
  });

  it('comes out on the new day when the engineer gives it one', async () => {
    const id = takeOn('anthropic', 'hq:kim', WANTED, 6);
    otherDate(id, 1, now);
    await pass(0.4);
    expect(featureById(id)?.stage).toBe('preview');
    otherDate(id, 3, now);
    await pass(2.5);
    expect(featureById(id)).toMatchObject({ stage: 'preview', repaired: true });
    await pass(0.6);
    expect(featureById(id)?.stage).toBe('out');
  });

  it('does not let a new day stay a promise', () => {
    // Whoever does not build here is not asked about it.
    expect(leftAsItWas('hq:nobody', ['Exam mode is ready tomorrow.'], ['at_computer'])).toBeUndefined();
    takeOn('anthropic', 'hq:kim', WANTED, 6);
    expect(leftAsItWas('hq:kim', ['Exam mode is ready tomorrow.'], ['at_computer'])).toContain(
      'change_feature'
    );
    expect(leftAsItWas('hq:kim', ['Exam mode is ready tomorrow.'], ['change_feature'])).toBeUndefined();
    expect(leftAsItWas('hq:kim', ['Send me the repo for Exam mode first.'], [])).toContain('at work');
    expect(leftAsItWas('hq:kim', ['Exam mode is nearly there.'], [])).toBeUndefined();
    expect(leftAsItWas('hq:kim', ['*Exam mode is already out*, since 11.'], [])).toContain('is not out');
    expect(leftAsItWas('hq:kim', ['Exam mode is out tomorrow.'], [])).toBeUndefined();
    expect(leftAsItWas('hq:kim', ['I will look at the logs.'], ['at_computer'])).toBeUndefined();
  });

  it('does not wait at a computer for the code of the app', () => {
    takeOn('anthropic', 'hq:kim', WANTED, 6);
    const job = startJob({ actorId: 'hq:kim', goal: 'Build Exam mode as a switch in Claude' });
    hands.set((s) => void (s.jobs[job.id].status = 'asking'));
    stop.push(...startBuilding());
    expect(hands.get().jobs[job.id].status).toBe('gave_up');
  });
});
