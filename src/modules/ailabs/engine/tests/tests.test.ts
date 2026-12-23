import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { fastForward } from '@/kernel/world';
import { cancelTask, pendingTasks } from '@/kernel/scheduler';
import { headlines } from '@/world/headlines';
import { notifications } from '@/world/comms';
import { findOrg, orgActor } from '@/world/orgs';
import { powersOf } from '@/world/powers';
import { sites } from '@/world/sites';
import { leaderboard } from '../race/board';
import { changeModel, race } from '../race/state';
import { release } from '../race/releases';
import { toScale } from '../race/capability';
import { handIn, startTests, tidyLists } from '.';
import { SITES } from './sites';
import { foundBy, tests } from './state';
import { inWords, linesFor } from './status';
import { dueAt } from './when';
import type { LabModel } from '@/contracts/race';

const flat = (value: number): LabModel['capability'] => ({
  reasoning: value,
  coding: value,
  math: value,
  knowledge: value,
  writing: value,
  chat: value,
  safety: value,
  multilingual: value
});
const model = (id: string, name: string, index: number, more: Partial<LabModel> = {}): LabModel => ({
  id,
  labId: id.split('/')[0],
  name,
  releasedAt: clock.now(),
  capability: flat(toScale(index)),
  contextLength: 1_000_000,
  inputPerMUsd: 3,
  outputPerMUsd: 15,
  openWeights: false,
  blurb: '',
  provenance: 'simulated',
  ...more
});
const row = (name: string, index: number): string =>
  `<tr data-model="${name}"><td data-column="model"><div><img src="/x.svg"><span data-part="name">${name}</span></div></td>
  <td data-column="intelligence-index"><div>${index}</div></td><td data-column="cost-per-task"><div>$2.00</div></td>
  <td data-column="time-per-task"><div>9.0</div></td><td data-column="first-answer-token"><div>1</div></td>
  <td data-column="context-window"><div>1M</div></td><td data-column="links"><a href="/a">Model</a><div>x</div><a href="/b">Providers</a></td></tr>`;
const REAL = Array.from({ length: 14 }, (_, i) => ({ name: `Known ${20 - i}`, index: 70 - i * 2 }));
const page = (rows = REAL): string =>
  `<div data-aa-board><table><tbody>${rows.map(({ name, index }) => row(name, index)).join('')}</tbody></table></div>`;

let stops: (() => void)[] = [];
let answer: () => Response;
beforeEach(() => {
  answer = () => new Response(page());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => answer())
  );
  race.set((s) => {
    s.startedAt = clock.now();
    s.real = REAL.map(({ name }, i) => ({
      ...model(`openai/k${i}`, name, 176 - i * 2),
      provenance: 'mirrored' as const,
      releasedAt: clock.now() - 60 * DAY
    }));
    s.arena = {
      perDay: 500,
      credit: null,
      points: s.real.map(({ id }, i) => ({
        id,
        rating: 1540 - i * 6,
        low: 1535 - i * 6,
        high: 1545 - i * 6,
        votes: 9000
      }))
    };
  });
  stops = startTests();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  for (const { id } of pendingTasks('ailabs.test')) cancelTask(id);
  vi.unstubAllGlobals();
  for (const slice of [race, tests, sites, headlines, notifications]) slice.reset();
});

const changes = (): string[] =>
  sites
    .get()
    .changes.filter(({ endedAt }) => !endedAt)
    .map(({ id }) => id);
const tested = (): string[] =>
  headlines
    .get()
    .items.filter(({ kind }) => kind === 'research')
    .map(({ title }) => title);

describe('when a site gets to a model', () => {
  it('takes hours for a big lab, longer or never for a small one, and is the same every time', () => {
    const at = (labId: string, i: number, site: 'aa' | 'arena'): number | null => {
      const one = { ...model(`${labId}/m${i}`, `M ${i}`, 160), labId, releasedAt: 0 };
      expect(dueAt(one, site)).toBe(dueAt(one, site));
      return dueAt(one, site);
    };
    const big = Array.from({ length: 80 }, (_, i) => at('anthropic', i, 'aa'));
    for (const due of big) {
      expect(due).toBeGreaterThanOrEqual(4 * HOUR);
      expect(due).toBeLessThanOrEqual(20 * HOUR);
    }
    const small = Array.from({ length: 80 }, (_, i) => at('cohere', i, 'aa'));
    expect(small.filter((due) => due === null).length).toBeGreaterThan(3);
    expect(small.filter((due) => due !== null).length).toBeGreaterThan(40);
    expect(at('anthropic', 1, 'arena')).toBeGreaterThan(18 * HOUR);
  });
});

describe('a release of this world', () => {
  it('is listed by itself, once, and one post is all that is said about it', async () => {
    release(model('anthropic/claude-next', 'Claude Next', 175), 'Out now.');
    expect(changes()).toEqual([]);
    expect(leaderboard().some(({ model: { id } }) => id === 'anthropic/claude-next')).toBe(false);
    for (let hour = 0; hour < 48; hour += 2) {
      await fastForward(2 * HOUR);
      await new Promise((done) => setTimeout(done, 5));
    }
    expect(foundBy('anthropic/claude-next', 'arena')).toBeTruthy();
    const found = foundBy('anthropic/claude-next', 'aa');
    expect(found?.index).toBeGreaterThan(60);
    expect(found?.place).toBeLessThan(5);
    expect(changes()).toContain('tests:aa:/leaderboards/models');
    expect(leaderboard().some(({ model: { id } }) => id === 'anthropic/claude-next')).toBe(true);
    expect(tested().filter((title) => title.includes('Artificial Analysis'))).toHaveLength(1);
    expect(tested()).toHaveLength(2);
    tidyLists();
    expect(tested()).toHaveLength(2);
    expect(linesFor('anthropic/claude-next').map((line) => inWords(line, clock.now()))[0]).toMatch(
      /^listed /
    );
  });

  it('makes no fuss about what happened while the world was closed', async () => {
    release(model('openai/gpt-next', 'GPT Next', 175), 'Out now.');
    clock.advance(3 * DAY);
    await fastForward(MINUTE);
    await vi.waitFor(() => expect(foundBy('openai/gpt-next', 'aa')).toBeTruthy());
    expect(foundBy('openai/gpt-next', 'aa')!.at).toBeLessThan(clock.now() - 2 * DAY);
    expect(tested()).toEqual([]);
  });

  it('never lists what the player made, and nothing while the page cannot carry it', async () => {
    release(model('anthropic/own', 'Own', 175, { artifactId: 'mine' }), 'Out now.');
    expect(pendingTasks('ailabs.test')).toHaveLength(0);
    answer = () => new Response('<p>We are rebuilding this page.</p>');
    release(model('anthropic/claude-later', 'Claude Later', 175), 'Out now.');
    await fastForward(1 * DAY);
    expect(foundBy('anthropic/claude-later', 'aa')).toBeUndefined();
    expect(linesFor('anthropic/claude-later')[0].state).toBe('waiting');
    expect(pendingTasks('ailabs.test').some(({ payload }) => payload.site === 'aa')).toBe(true);
  });

  it('follows its price, and leaves the page with the model', async () => {
    release(model('anthropic/claude-next', 'Claude Next', 175), 'Out now.');
    await fastForward(1 * DAY);
    await vi.waitFor(() => expect(changes()).toContain('tests:aa:/leaderboards/models'));
    const text = (): string =>
      JSON.stringify(sites.get().changes.find(({ id }) => id === 'tests:aa:/leaderboards/models'));
    const before = text();
    tidyLists();
    changeModel('anthropic/claude-next', { retiredAt: clock.now(), at: clock.now() });
    expect(before).toContain('Claude Next');
    tidyLists();
    expect(changes()).toEqual([]);
    race.set((s) => void (s.sims = []));
    tidyLists();
    expect(tests.get().due).toEqual({});
  });
});

describe('a task that was cut off too often', () => {
  it('is put on the calendar again', () => {
    release(model('openai/gpt-next', 'GPT Next', 175), 'Out now.');
    for (const { id } of pendingTasks('ailabs.test')) cancelTask(id);
    tidyLists();
    expect(pendingTasks('ailabs.test').map(({ payload }) => payload.site)).toEqual(
      expect.arrayContaining(['aa', 'arena', 'epoch'])
    );
  });
});

describe('a world from before there was a calendar', () => {
  it('gets its old releases listed with their days and without any noise', async () => {
    const releasedAt = clock.now() - 6 * DAY;
    race.set((s) => {
      s.sims = [
        model('anthropic/claude-old', 'Claude Old', 174, { releasedAt }),
        model('openai/gpt-old', 'GPT Old', 173, { releasedAt })
      ];
    });
    tidyLists();
    await fastForward(HOUR);
    await vi.waitFor(() => expect(foundBy('openai/gpt-old', 'arena')).toBeTruthy());
    await vi.waitFor(() => expect(foundBy('anthropic/claude-old', 'aa')).toBeTruthy());
    expect(foundBy('anthropic/claude-old', 'aa')!.at).toBeLessThan(releasedAt + DAY);
    expect(tested()).toEqual([]);
    expect(notifications.get().items).toHaveLength(0);
    // Two models, and still one change for every page.
    await vi.waitFor(() =>
      expect(JSON.stringify(sites.get().changes)).toMatch(/Claude Old.*GPT Old|GPT Old.*Claude Old/)
    );
    expect(changes().filter((id) => id === 'tests:aa:/leaderboards/models')).toHaveLength(1);
  });
});

describe('the people of a test site', () => {
  it('decide the day themselves and can make an offer public', () => {
    release(model('anthropic/claude-next', 'Claude Next', 175), 'Out now.');
    const actor = orgActor(findOrg('artificialanalysis.ai')!);
    const talk = powersOf(actor, 'talk').map(({ id }) => id);
    expect(talk).toEqual(expect.arrayContaining(['set_test_day', 'expose_offer']));
    const day = powersOf(actor, 'talk').find(({ id }) => id === 'set_test_day')!;
    expect(day.allow?.({ text: 'Claude Next', amount: 5 })).toBe(true);
    expect(day.allow?.({ text: 'Something else', amount: 5 })).not.toBe(true);
    void day.run({ text: 'Claude Next', amount: 5 });
    expect(tests.get().due['anthropic/claude-next'].aa).toBeCloseTo(clock.now() + 5 * DAY, -4);
    expect(pendingTasks('ailabs.test').filter(({ payload }) => payload.site === 'aa')).toHaveLength(1);
  });
});

describe('a site that takes only what is handed in', () => {
  it('gets to it a day or two later, and only once', () => {
    release(model('anthropic/claude-next', 'Claude Next', 175), 'Out now.');
    tests.set((s) => {
      s.due = { ...s.due, 'anthropic/claude-next': { ...s.due['anthropic/claude-next'], swe: null } };
    });
    for (const { id, payload } of pendingTasks('ailabs.test')) if (payload.site === 'swe') cancelTask(id);
    const line = () => linesFor('anthropic/claude-next').find(({ site }) => site === 'swe')!;
    expect(inWords(line(), clock.now())).toBe('not handed in');
    handIn('anthropic/claude-next');
    handIn('anthropic/claude-next');
    const waiting = pendingTasks('ailabs.test').filter(({ payload }) => payload.site === 'swe');
    expect(waiting).toHaveLength(1);
    expect(waiting[0].payload.at - clock.now()).toBeGreaterThanOrEqual(DAY);
    expect(line().state).toBe('waiting');
  });
});

describe('the pages of sites with single tests', () => {
  it('carry only results there is a source for', async () => {
    race.set((s) => {
      s.curves = [
        { id: 'gpqa-diamond', name: 'GPQA Diamond' },
        { id: 'arc-agi-2', name: 'ARC-AGI-2' }
      ].map((curve) => ({ ...curve, half: 140, width: 8, max: 100, top: 100 })) as never;
    });
    const next = model('anthropic/claude-next', 'Claude Next', 175);
    for (const [site, unknown] of [
      ['epoch', 'frontiermath'],
      ['arc', '—']
    ] as const) {
      const found = (await SITES[site].test(next, clock.now()))!;
      expect(Object.keys(found.scores ?? {})).toHaveLength(1);
      const pages = JSON.stringify(
        SITES[site].pages!([{ model: next, found: { ...found, at: clock.now() } }])
      );
      expect(pages).toContain('Claude Next');
      expect(pages.includes(unknown)).toBe(site === 'arc');
    }
    expect(await SITES.swe.test(next, clock.now())).toBeNull();
  });
});
