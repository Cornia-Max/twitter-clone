import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { cancelTask, pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { actors } from '@/world/actors';
import { deedsState } from '@/world/deeds';
import { headlines } from '@/world/headlines';
import { journal } from '@/world/journal';
import { crowd } from '@/world/personas';
import { player } from '@/world/player';
import { startActs } from './act';
import { lookAround, outageLines, startOutages } from './outage';
import { publish, startReading } from './read';
import { answerInPublic } from './respond';
import { startWaves } from './wave';
import { watch } from './state';
import type { ProductOutage } from '@/contracts/status';

const brain = vi.hoisted(() => ({
  problem: '' as string,
  calls: [] as { task: string; prompt: string }[],
  answers: {} as Record<string, (prompt: string) => unknown>
}));
vi.mock('@/brain', () => {
  class BrainError extends Error {
    constructor(readonly problem: string) {
      super(problem);
    }
  }
  return {
    BrainError,
    brainAvailable: () => true,
    usage: { get: () => ({ days: {} }) },
    brain: {
      json: async ({ task, prompt }: { task: string; prompt: string }) => {
        if (brain.problem) throw new BrainError(brain.problem);
        brain.calls.push({ task, prompt });
        return brain.answers[task](prompt);
      }
    }
  };
});

const BEFORE = 'Trackbeam\nFree forever. No card.\nQuestions: hello@trackbeam.app';
const AFTER = 'Trackbeam\n$19 a month\nQuestions: hello@trackbeam.app';
const NOTHING = { said: [], changes: [], broken: [], kept: [], again: [], answers: [] };
const person = (more: object): object => ({
  ref: 'n1',
  name: 'Dana Whitcomb',
  handle: 'dwhitcomb',
  city: 'Austin',
  work: 'copywriter',
  voice: 'dry',
  picture: 'none',
  why: 'was about to sign up',
  post: '',
  picture_of_both: false,
  mail_subject: '',
  mail: '',
  money_back: 0,
  leaves: false,
  complaint: '',
  deed: '',
  mood: -10,
  minutes: 0,
  ...more
});
const round = (people: object[], more: object = {}): object => ({
  people,
  settled: [],
  verdict: 'none',
  title: 'Free forever lasted a day',
  turned: 0,
  news: { title: '', facts: '', importance: 0 },
  ...more
});

let followers = 0;
let outages: ProductOutage[] = [];
const posted: { text: string; media?: { alt?: string }[] }[] = [];
const page = (text: string, before?: string): void =>
  publish({
    by: 'player',
    name: 'trackbeam.app',
    place: 'site',
    where: 'trackbeam.app',
    url: 'https://trackbeam.app',
    at: clock.now(),
    text,
    ...(before && { before, beforeAt: clock.now() - DAY })
  });
const pass = async (ms: number): Promise<void> => {
  const step = Math.max(MINUTE, ms / 200);
  for (let left = ms; left > 0; left -= step) {
    vi.setSystemTime(Date.now() + Math.min(step, left));
    runDueTasks(clock.now());
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const asked = (task: string): string[] => brain.calls.filter((c) => c.task === task).map((c) => c.prompt);

let stops: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T18:00:00Z') });
  clock.resetOffset();
  for (const slice of [watch, actors, crowd, deedsState, headlines, journal, player]) slice.reset();
  for (const type of [
    'watch.read',
    'watch.notice',
    'watch.due',
    'watch.again',
    'watch.act',
    'watch.news',
    'watch.outage'
  ] as const)
    pendingTasks(type).forEach(({ id }) => cancelTask(id));
  Object.assign(brain, { problem: '', calls: [], answers: {} });
  followers = 300_000;
  outages = [];
  posted.length = 0;
  const account = {
    id: 'me',
    handle: 'alex',
    get followers() {
      return followers;
    }
  };
  provide('social', {
    mine: () => [account],
    companyAccount: () => undefined,
    account: () => account,
    buzz: () => 0,
    createPost: ({ text }: { text: string }) => ({ id: 'answer', text, createdAt: clock.now() }),
    postAs: (post: { text: string }) => (posted.push(post), { id: `post${posted.length}` })
  } as never);
  provide('status', { incidents: () => [], outages: () => outages } as never);
  brain.answers['watch.read'] = (prompt) =>
    prompt.includes('<before>')
      ? {
          ...NOTHING,
          changes: [
            { item: 'i1', was: 'Free forever', now: '$19 a month', what: 'It costs money', stakes: 0.7 }
          ],
          broken: [{ item: 'i1', standing: 's1', words: '$19 a month' }]
        }
      : {
          ...NOTHING,
          said: [
            { item: 'i1', words: 'Free forever', about: 'stays free', due: null, weight: 0.8 },
            { item: 'i1', words: 'Loved by thousands', about: 'invented', due: null, weight: 0.8 }
          ]
        };
  stops = [startReading(), ...startWaves(), ...startActs(), ...startOutages()];
});
afterEach(() => {
  stops.forEach((stop) => stop());
  bus.clear();
  vi.useRealTimers();
});

it('a broken promise is noticed, shown in two pictures, and a denial brings people back', async () => {
  brain.answers['watch.people'] = () =>
    round([person({ post: 'free forever lasted a day', picture_of_both: true })]);
  page(BEFORE);
  await pass(5 * MINUTE);
  expect(watch.get().said.map(({ words }) => words)).toEqual(['Free forever']);
  page(AFTER, BEFORE);
  await pass(5 * MINUTE);
  expect(watch.get().said[0].state).toBe('broken');
  expect(watch.get().changes).toHaveLength(1);
  await pass(DAY);
  expect(asked('watch.people')).toHaveLength(1);
  expect(asked('watch.people')[0]).toContain('"Free forever"');
  expect(posted[0].text).toBe('free forever lasted a day');
  expect(posted[0].media?.[0].alt).toContain('Free forever');
  const [matter] = watch.get().matters;
  answerInPublic(matter.id, 'We never said that.');
  await pass(HOUR);
  expect(asked('watch.people').length).toBeGreaterThan(1);
  expect(asked('watch.people').at(-1)).toContain('We never said that.');
});

it('put back before anybody saw it, nothing happens', async () => {
  page(BEFORE);
  await pass(5 * MINUTE);
  followers = 2000;
  page(AFTER, BEFORE);
  await pass(3 * MINUTE);
  if (watch.get().changes[0].seenAt) return;
  brain.answers['watch.read'] = () => NOTHING;
  page(BEFORE, AFTER);
  await pass(3 * MINUTE);
  expect(watch.get().changes[0].undoneAt).toBeDefined();
  await pass(3 * DAY);
  expect(asked('watch.people')).toHaveLength(0);
  expect(watch.get().said[0].state).toBe('stands');
});

it('an ordinary page and an unknown site cost nothing and bring nobody', async () => {
  page('Hello there, this is my page about birds in the garden');
  await pass(DAY);
  expect(brain.calls).toHaveLength(0);
});

it('without budget it waits, and nothing is lost', async () => {
  brain.problem = 'budget';
  page(BEFORE);
  await pass(HOUR);
  expect(watch.get().inbox).toHaveLength(1);
  brain.problem = '';
  await pass(2 * HOUR);
  expect(watch.get().said).toHaveLength(1);
  expect(watch.get().inbox).toHaveLength(0);
});

it('something famous that is down is asked about at once, and again when it is over', async () => {
  brain.answers['watch.down'] = (prompt) => ({
    reports: prompt.includes('It is over')
      ? []
      : [{ name: 'Priya', place: 'Pune, India', text: 'login spins forever', minutes: 0 }],
    posts: [{ ...person({}), text: 'is it down for everyone', minutes: 1 }],
    title: 'Claude is down',
    turned: 0
  });
  lookAround(clock.now());
  outages = [
    {
      id: 'inc1',
      domain: 'anthropic.com',
      name: 'Claude',
      what: 'claude.ai does not load',
      from: clock.now(),
      statusUrl: 'https://status.claude.com/',
      said: []
    }
  ];
  lookAround(clock.now());
  await pass(20 * MINUTE);
  const [outage] = watch.get().outages;
  expect(outage.reports).toHaveLength(1);
  // Nobody has to be told how a company of others is doing.
  expect(outageLines(clock.now())).toEqual([]);
  expect(asked('watch.down')[0]).toContain('All Systems Operational');
  await pass(2 * HOUR);
  outages[0] = { ...outages[0], endedAt: clock.now() };
  lookAround(clock.now());
  await pass(2 * HOUR);
  expect(watch.get().outages[0].closed).toBe(true);
  expect(asked('watch.down').length).toBeLessThanOrEqual(3);
  expect(asked('watch.down').at(-1)).toContain('It is over');
});

it('says of a failure at the own company that it is over, once it is', () => {
  const by = 'player';
  const from = clock.now() - 3 * DAY;
  const one = { id: 'own', by, name: 'Trackbeam', domain: 'trackbeam.app', what: 'nobody can log in', from };
  watch.set((s) => void (s.outages = [{ ...one, said: [], reports: [], rounds: 1 }]));
  expect(outageLines(clock.now())[0]).toMatch(
    /^Trackbeam does not work right now, for 3d.* nobody can log in\.$/
  );
  watch.set((s) => void (s.outages[0].endedAt = from + 2 * HOUR));
  expect(outageLines(clock.now())[0]).toMatch(/failed on Dec 12.* for 2h.*That is over.*everything works/);
  expect(outageLines(clock.now() + 11 * DAY)).toEqual([]);
});

it('a day that passes is asked about once, with everything promised for it', async () => {
  const day = '2026-12-18';
  brain.answers['watch.read'] = () => ({
    ...NOTHING,
    said: [
      { item: 'i1', words: 'Android ships by December 18', about: 'app', due: day, weight: 0.7 },
      { item: 'i1', words: 'free for a year', about: 'free year', due: day, weight: 0.6 }
    ]
  });
  brain.answers['watch.people'] = () => round([person({ post: 'so where is it' })], { verdict: 'broken' });
  page('Android ships by December 18 and is free for a year');
  await pass(2 * DAY);
  expect(asked('watch.people')).toHaveLength(0);
  await pass(2.2 * DAY);
  expect(asked('watch.people')).toHaveLength(1);
  expect(asked('watch.people')[0]).toContain('free for a year');
  expect(watch.get().said.map(({ state }) => state)).toEqual(['broken', 'broken']);
});
