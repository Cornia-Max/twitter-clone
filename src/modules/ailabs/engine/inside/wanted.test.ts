import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, runDueTasks, unfinishedTasks } from '@/kernel/scheduler';
import { headlines } from '@/world/headlines';
import { holdings } from '@/world/holdings';
import { answers, felt, startAnswers } from '../race/answer-back';
import { fitted, resultsChart, wrapped } from '../race/chart';
import { dollars, priceField } from '../race/price';
import { comparedWith } from '../race/rows';
import { liveModels, modelById, race } from '../race/state';
import { contextOf } from '../chat/persona';
import { behaviour, keyOf, showFew, startTrials, toldNow, putIn } from './behaviour';
import { castInside } from './cast';
import { startLaunches } from './launch';
import { chatsOf, fetchChats, messages, moreDue, readChat } from './messages';
import { inside, wanted, wantedOf } from './state';
import { table } from './table';
import { people, usersOf } from './users';
import {
  cardsOf,
  emptyPlan,
  movePlan,
  namesFor,
  planProblem,
  putOnLineup,
  serve,
  startsOf,
  startWanted,
  takeBack
} from './wanted';
import type { Compared } from '../race/rows';
import type { LabModel } from '@/contracts/race';
import type { InternalModel } from './state';

const LAB = 'anthropic';
let now = 0;
const real = (id: string, name: string, price: number, days: number, level = 80): LabModel => ({
  id,
  labId: id.split('/')[0],
  name,
  releasedAt: now - days * DAY,
  capability: {
    reasoning: level,
    coding: level,
    math: level,
    knowledge: level,
    writing: level,
    chat: level,
    safety: level,
    multilingual: level
  },
  contextLength: 200_000,
  inputPerMUsd: price / 5,
  outputPerMUsd: price,
  openWeights: false,
  blurb: '',
  provenance: 'mirrored'
});
const drawer = (id: string, basedOn: string, readyIn = 0): InternalModel =>
  ({
    id: `internal/${LAB}/${id}`,
    labId: LAB,
    codename: id,
    purpose: 'Long documents.',
    keeper: { name: 'Ada Quill', title: 'Product manager' },
    manner: 'Dry.',
    better: 'Reads slowly.',
    odd: 'Counts things.',
    rough: [],
    candidate: { labId: LAB, basedOn, readyAt: now + readyIn * DAY, gain: 2, seed: id, name: 'X' },
    at: now,
    state: 'inside'
  }) as unknown as InternalModel;

const told = (model: LabModel): string =>
  contextOf(
    'claude',
    { prefs: { on: [] } } as never,
    { messages: {}, leaf: null } as never,
    model,
    undefined
  );

describe('a new model on the line-up', () => {
  let stop: (() => void)[] = [];
  beforeEach(() => {
    vi.restoreAllMocks();
    for (const slice of [
      holdings,
      headlines,
      inside,
      table,
      people,
      race,
      wanted,
      behaviour,
      messages,
      answers
    ])
      slice.reset();
    now = clock.now();
    vi.spyOn(clock, 'now').mockImplementation(() => now);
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
    race.set((s) => {
      s.startedAt = now - DAY;
      s.realAt = now;
      s.real = [
        real('anthropic/opus', 'Claude Opus 5.6', 25, 20, 90),
        real('anthropic/haiku', 'Claude Haiku 5.5', 5, 30, 70),
        real('openai/big', 'GPT-6', 30, 15, 90),
        real('google/pro', 'Gemini 4 Pro', 12, 40, 88)
      ];
    });
    inside.set((s) => {
      for (const one of [drawer('Tern', 'anthropic/opus'), drawer('Finch', 'anthropic/haiku')])
        s.models[one.id] = one;
      s.castAt[LAB] = now;
    });
    stop = [startLaunches(), ...startWanted(), startTrials(), ...startAnswers()];
  });
  afterEach(() => {
    for (const end of stop) end();
    vi.restoreAllMocks();
  });
  const pass = async (days: number): Promise<void> => {
    now += days * DAY;
    runDueTasks(now);
    await vi.waitFor(() => expect(unfinishedTasks()).toBe(0));
  };
  const plan = (name: string, days: number, price = 25): string | null =>
    putOnLineup(LAB, {
      ...emptyPlan(LAB),
      name,
      purpose: 'Contracts for law firms.',
      at: now + days * DAY,
      inputPerMUsd: price / 5,
      outputPerMUsd: price
    });

  it('goes on with the names of the lab, and never offers one that is taken', () => {
    const starts = startsOf(LAB);
    expect(namesFor(LAB, starts[0])).toEqual(['Claude Opus 5.7', 'Claude Opus 6', 'Claude Opus 5.8']);
    expect(plan('Claude Opus 5.7', 5)).toBeNull();
    expect(namesFor(LAB, starts[0])).not.toContain('Claude Opus 5.7');
    expect(
      namesFor(
        LAB,
        starts.find(({ id }) => id === 'law')!
      )[0]
    ).toBe('Claude Law');
  });

  it('says at once what does not work', () => {
    const base = { ...emptyPlan(LAB), name: 'Claude Law', purpose: 'For lawyers.' };
    expect(planProblem(LAB, base)).toBeNull();
    expect(planProblem(LAB, { ...base, name: 'x'.repeat(60) })).toMatch(/too long/);
    expect(planProblem(LAB, { ...base, inputPerMUsd: 0 })).toMatch(/price/);
    expect(planProblem(LAB, { ...base, outputPerMUsd: NaN })).toMatch(/price/);
    expect(planProblem(LAB, { ...base, at: now - 2 * DAY })).toMatch(/passed/);
    expect(planProblem(LAB, { ...base, name: 'GPT-6' })).not.toBeNull();
  });

  it('gives a plan the free model of its class; the third waits, and says until when', () => {
    expect(plan('Claude Quick', 10, 5)).toBeNull();
    expect(plan('Claude Law', 3)).toBeNull();
    expect(plan('Claude Third', 40)).toBeNull();
    serve(LAB);
    const cards = cardsOf(LAB);
    expect(cards.map(({ name, model }) => [name, model?.codename])).toEqual([
      ['Claude Law', 'Tern'],
      ['Claude Quick', 'Finch'],
      ['Claude Third', undefined]
    ]);
    expect(cards.map(({ standing }) => standing)).toEqual(['ready', 'ready', 'idea']);
    expect(cards[2].notBefore).toBeGreaterThan(now);
    expect(pendingTasks('ailabs.wanted')).toHaveLength(1);
    // One that is taken back leaves its model to whoever waits.
    takeBack(cards[0].id);
    serve(LAB);
    expect(cardsOf(LAB).find(({ name }) => name === 'Claude Third')?.model?.codename).toBe('Tern');
  });

  it('keeps to the day a waiting plan was told, even when a model turns up earlier', () => {
    plan('Claude Quick', 10, 5);
    plan('Claude Law', 3);
    plan('Claude Third', 1);
    serve(LAB);
    const waiting = cardsOf(LAB).find(({ standing }) => standing === 'idea')!;
    takeBack(cardsOf(LAB).find(({ model }) => model?.codename === 'Tern')!.id);
    serve(LAB);
    const bound = cardsOf(LAB).find(({ name }) => name === waiting.name)!;
    expect(bound.model).toBeTruthy();
    expect(bound.at).toBe(waiting.at);
  });

  it('comes out on its day under its name, also without Claude, and somebody feels it', async () => {
    vi.spyOn(brain, 'json').mockRejectedValue(new (await import('@/brain')).BrainError('no_key', 'x'));
    plan('Claude Law', 3);
    serve(LAB);
    const [card] = cardsOf(LAB);
    expect(movePlan(card.id, now + 4 * DAY)).toBeNull();
    await pass(4.1);
    const out = liveModels().find(({ name }) => name === 'Claude Law');
    expect(out?.blurb).toContain('law firms');
    expect(cardsOf(LAB)[0].standing).toBe('out');
    expect(pendingTasks('ailabs.answer')).toHaveLength(1);
    expect(told(out!)).toContain('Contracts for law firms.');
  });

  it('finds its model later on when nothing is free', async () => {
    vi.spyOn(brain, 'json').mockRejectedValue(new (await import('@/brain')).BrainError('no_key', 'x'));
    inside.set((s) => void (s.models = {}));
    plan('Claude Law', 3);
    await castInside(LAB);
    serve(LAB);
    const [idea] = wantedOf(LAB);
    expect(idea.candidate).toBeTruthy();
    await pass((idea.candidate!.readyAt - now) / DAY + 0.1);
    await pass(0.1);
    expect(wantedOf(LAB)).toHaveLength(0);
    expect(liveModels().some(({ name }) => name === 'Claude Law')).toBe(true);
  });

  it('keeps every version of what a model is told, before and after its release', async () => {
    const id = `internal/${LAB}/Tern`;
    await putIn(id, 'Four sentences at most.');
    expect(toldNow(id)).toBe('Four sentences at most.');
    expect(behaviour.get().versions[id].map(({ text }) => text)).toEqual(['Dry.', 'Four sentences at most.']);
    plan('Claude Law', 1);
    serve(LAB);
    vi.spyOn(brain, 'json').mockRejectedValue(new (await import('@/brain')).BrainError('no_key', 'x'));
    await pass(1.1);
    const out = liveModels().find(({ name }) => name === 'Claude Law')!;
    expect(keyOf(out.id)).toBe(id);
    expect(told(out)).toContain('Four sentences at most.');
  });

  it('brings back what a few people said when their days are over', async () => {
    vi.spyOn(brain, 'json').mockResolvedValue({
      people: [{ name: 'Noor', who: 'Nurse, Ohio', text: 'It is so short now.', feels: 'mixed' }],
      keeper: { name: 'Ada', title: 'Product', text: 'Keep it. Let it ask back.' }
    });
    showFew(`app:${LAB}`, 'Short.', 2);
    await pass(1);
    expect(behaviour.get().trials[`app:${LAB}`].heard).toBeUndefined();
    await pass(1.1);
    expect(behaviour.get().trials[`app:${LAB}`].heard?.[0].name).toBe('Noor');
  });

  it('brings messages in bunches, keeps no word of a forbidden one, and lets people come back', async () => {
    const one = (name: string, more = {}): object => ({
      name,
      again: '',
      picture: 'none',
      handle: name,
      work: 'Baker',
      city: 'Lyon, France',
      voice: 'short',
      plan: 'Free',
      language: 'French',
      opening: 'Bonjour, ma pâte ne lève pas',
      about: 'Wants to save a dough.',
      topic: 'trouble',
      how: 'shared',
      feels: 'mixed',
      refused: '',
      ...more
    });
    const json = vi.spyOn(brain, 'json').mockResolvedValue({
      chats: [
        one('Luc'),
        one('Pim', { opening: 'secret words', refused: 'Wanted something harmful; the assistant declined.' })
      ]
    });
    expect(moreDue(LAB)).toBe(true);
    await fetchChats(LAB);
    const [first, second] = chatsOf(LAB, messages.get().chats).sort(
      (a, b) => Number(!!a.refused) - Number(!!b.refused)
    );
    expect(JSON.stringify([messages.get(), people.get()])).not.toContain('secret words');
    expect(moreDue(LAB)).toBe(false);
    json.mockResolvedValue({ turns: [{ by: 'it', text: 'Chaud ?' }] });
    await readChat(second.id);
    expect(messages.get().chats.find(({ id }) => id === second.id)?.turns).toBeUndefined();
    await readChat(first.id);
    expect(messages.get().chats.find(({ id }) => id === first.id)?.turns).toHaveLength(2);
    now += 3 * DAY;
    json.mockResolvedValue({ chats: [one('Luc', { again: 'Luc', opening: 'Merci !' })] });
    await fetchChats(LAB);
    expect(usersOf(LAB, people.get().users)).toHaveLength(2);
    expect(chatsOf(LAB, messages.get().chats).filter(({ userId }) => userId === first.userId)).toHaveLength(
      2
    );
  });

  const inChart = (name: string, results: Record<string, number>, must?: boolean): Compared => ({
    name,
    labId: name,
    must,
    results: Object.entries(results).map(([test, score]) => ({ test, score }))
  });

  it('draws only the tests they share, and one alone large', () => {
    const chart = resultsChart({
      brand: 'openai',
      models: [
        inChart('GPT-7', { HLE: 60, GPQA: 91, Chess: 40, AIME: 99 }),
        inChart('Claude Law', { HLE: 55.5 }, true)
      ]
    });
    expect(chart.alt).toBe('Bar chart in percent. GPT-7: HLE 60. Claude Law: HLE 55.5');
    expect(chart.height).toBeLessThan(chart.width!);
    expect(wrapped('Claude Opus 5.6', 11)).toEqual(['Claude Opus', '5.6']);
  });

  it('has one gap at most in a chart, and none where that leaves a hole', () => {
    const gpt = inChart('GPT-7', { a: 1, b: 2, c: 3, d: 4 });
    const three = fitted([gpt, inChart('Claude Law', { a: 5, b: 6, c: 7 }, true)]);
    expect(three.tests).toEqual(['a', 'b', 'c', 'd']);
    expect(fitted([gpt, inChart('Claude Law', { a: 5, b: 6 }, true)]).tests).toEqual(['a', 'b']);
  });

  it('rather leaves out another model than the one the chart is about', () => {
    const { models, tests } = fitted([
      inChart('GPT-7', { a: 1, b: 2, c: 3, d: 4 }),
      inChart('GPT-6', { b: 2, c: 3, d: 4 }),
      inChart('Claude Law', { a: 5 }, true)
    ]);
    expect(models.map(({ name }) => name)).toEqual(['GPT-7', 'Claude Law']);
    expect(tests).toEqual(['a']);
    // Nobody to compare with: the new one alone, with what it has.
    expect(fitted([inChart('A', { a: 1 }), inChart('B', { b: 1 })])).toMatchObject({ tests: ['a'] });
    expect(fitted([inChart('A', {})]).tests).toEqual([]);
  });

  it('prints prices as price lists do', () => {
    expect([0.1, 0.5, 4, 0.075, 0.042, 1.25].map(dollars)).toEqual([
      '$0.10',
      '$0.50',
      '$4.00',
      '$0.075',
      '$0.042',
      '$1.25'
    ]);
    expect(Number(priceField(0.3))).toBe(0.3);
  });

  it('puts the newest model of the player into the chart of a rival', () => {
    const results = [{ test: 'HLE', score: 50, at: now, by: 'Anthropic', provenance: 'simulated' as const }];
    race.set((s) => {
      s.sims = [
        { ...real('anthropic/law', 'Claude Law', 25, 1), provenance: 'simulated', results } as LabModel,
        {
          ...real('openai/next', 'GPT-7', 30, 0),
          provenance: 'simulated',
          results: results.map((one) => ({ ...one, by: 'OpenAI' }))
        } as LabModel
      ];
    });
    expect(comparedWith(modelById('openai/next')!).map(({ name }) => name)).toEqual(['Claude Law']);
  });

  it('lets a rival answer with a price', async () => {
    const json = vi.spyOn(brain, 'json').mockResolvedValue({
      thinking: '',
      does: 'price',
      text: 'Now at $20.',
      chart: false,
      model: 'openai/big',
      price_out: 20
    });
    race.set((s) => void (s.real = s.real.filter(({ labId }) => labId !== 'google')));
    felt({ labId: LAB, modelId: 'anthropic/opus', why: 'price' });
    now += 30 * HOUR;
    json
      .mockResolvedValueOnce(await json({} as never))
      .mockResolvedValue({ name: 'Ada', title: 'Sales', text: 'Of course they do.' });
    await pass(0);
    expect(modelById('openai/big')?.outputPerMUsd).toBe(20);
    expect(answers.get().items[0]).toMatchObject({ kind: 'price', byLab: 'openai', text: 'Now at $20.' });
  });
});
