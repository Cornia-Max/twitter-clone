import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, runDueTasks, unfinishedTasks } from '@/kernel/scheduler';
import { headlines } from '@/world/headlines';
import { holdings } from '@/world/holdings';
import { answers, felt, startAnswers, whoFeels } from '../race/answer-back';
import { fitted, launchChart, resultsChart, wrapped } from '../race/chart';
import { dollars, priceField } from '../race/price';
import { comparedWith } from '../race/rows';
import { liveModels, modelById, race } from '../race/state';
import { contextOf } from '../chat/persona';
import { behaviour, keyOf, showFew, startTrials, toldNow, putIn } from './behaviour';
import { chatAppOf, everydayModel, madeForOne } from './app';
import { castInside } from './cast';
import { startLaunches } from './launch';
import { chatsOf, fetchChats, messages, moreDue, readChat, writing } from './messages';
import { inside, wanted, wantedOf } from './state';
import { table } from './table';
import { people, usersOf } from './users';
import {
  cardsOf,
  emptyPlan,
  movePlan,
  namesFor,
  planById,
  planProblem,
  putOnLineup,
  serve,
  speakUp,
  startsOf,
  startWanted,
  takeBack,
  talkOver,
  unsaidOf,
  whereIs
} from './wanted';
import { writersFor } from './writers';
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

  it('looks for another model when the one a plan waited for went out under another name', async () => {
    vi.spyOn(brain, 'json').mockRejectedValue(new (await import('@/brain')).BrainError('no_key', 'x'));
    inside.set((s) => void (s.models = {}));
    plan('Claude Later', 3);
    await castInside(LAB);
    serve(LAB);
    const waited = wantedOf(LAB)[0].candidate!;
    const other = { ...drawer('Heron', waited.basedOn), candidate: waited, state: 'out' as const };
    inside.set((s) => void (s.models[other.id] = other));
    await pass((waited.readyAt - now) / DAY + 0.001);
    const next = wantedOf(LAB)[0].candidate!;
    expect(next.seed).not.toBe(waited.seed);
    await pass((next.readyAt - now) / DAY + 0.001);
    expect(cardsOf(LAB).find(({ name }) => name === 'Claude Later')?.model).toBeTruthy();
  });

  it('tells the staff the day that stands on the card when nothing is free before it', async () => {
    const asked: string[] = [];
    const { BrainError } = await import('@/brain');
    vi.spyOn(brain, 'json').mockImplementation(((ask: { task: string; prompt: string }) => {
      if (ask.task !== 'ailabs.inside.wanted') return Promise.reject(new BrainError('network', 'x'));
      asked.push(ask.prompt);
      return Promise.resolve({
        fits: 'none',
        says: [{ name: 'Mina Roth', title: 'Sales', text: 'So late?' }]
      });
    }) as never);
    inside.set((s) => void (s.models = {}));
    plan('Claude Law', 3);
    await talkOver(LAB, wantedOf(LAB)[0].id);
    const [card] = cardsOf(LAB);
    expect(card.at).toBeGreaterThan(now + 4 * DAY);
    expect(asked[0]).toContain(`Claude Law, on ${new Date(card.at).toDateString()}. The head asked for`);
  });

  it('finds its model later on when nothing is free', async () => {
    vi.spyOn(brain, 'json').mockRejectedValue(new (await import('@/brain')).BrainError('no_key', 'x'));
    inside.set((s) => void (s.models = {}));
    plan('Claude Law', 3);
    await castInside(LAB);
    serve(LAB);
    const [idea] = wantedOf(LAB);
    expect(idea.candidate).toBeTruthy();
    await pass((idea.candidate!.readyAt - now) / DAY + 0.001);
    expect(wantedOf(LAB)).toHaveLength(0);
    // Not in the middle of the night on which it was ready: on the morning after, as the card said.
    const bound = cardsOf(LAB).find(({ name }) => name === 'Claude Law')!;
    expect(new Date(bound.at).getHours()).toBe(9);
    expect(bound.notBefore).toBeUndefined();
    await pass(1.1);
    expect(liveModels().some(({ name }) => name === 'Claude Law')).toBe(true);
  });

  it('lets the form go on when the plan finds its model in the middle of a change', () => {
    plan('Claude Law', 3);
    const [{ id }] = wantedOf(LAB);
    wanted.set((s) => {
      const form = { ...planById(id)!, name: 'Claude Counsel' };
      s.drafts[LAB] = { about: id, form, input: '5', output: '25' };
    });
    serve(LAB);
    const model = whereIs(id);
    expect(model).toMatch(/^internal/);
    expect(planById(id)?.name).toBe('Claude Law');
    const draft = wanted.get().drafts[LAB];
    expect(draft).toMatchObject({ about: model, form: { name: 'Claude Counsel' } });
    // The page still knows it by the plan it was opened for.
    expect(putOnLineup(LAB, draft.form, id)).toBeNull();
    expect(cardsOf(LAB).map(({ name }) => name)).toEqual(['Claude Counsel']);
    takeBack(id);
    expect(cardsOf(LAB)).toHaveLength(0);
  });

  it('hears what people say to every plan, also to one put in while they talk, and again after a failure', async () => {
    const { BrainError } = await import('@/brain');
    const json = vi.spyOn(brain, 'json').mockRejectedValue(new BrainError('no_key', 'x'));
    plan('Claude Quick', 10, 5);
    plan('Claude Law', 3);
    const [law, quick] = wantedOf(LAB).map(({ id }) => id);
    await talkOver(LAB, quick);
    expect(unsaidOf(LAB)).toEqual([quick]);
    json.mockImplementation(((ask: { prompt: string }) =>
      Promise.resolve({
        fits: 'none',
        says: [{ name: 'Ada', title: 'Sales', text: /<the_plan>\n([^,]+)/.exec(ask.prompt)![1] }]
      })) as never);
    const talk = speakUp(LAB);
    await talkOver(LAB, law);
    await talk;
    expect(table.get().said.map(({ text }) => text)).toEqual(['Claude Quick', 'Claude Law']);
    expect(unsaidOf(LAB)).toEqual([]);
  });

  it('leaves a model that is promised to one plan alone when another one looks for its own', () => {
    inside.set((s) => void (s.models = {}));
    plan('Claude Later', 60);
    serve(LAB);
    const promised = wantedOf(LAB)[0].candidate!;
    plan('Claude Sooner', 3);
    // It has come out of the drawer while the first plan was not looking.
    const one = { ...drawer('Heron', promised.basedOn), candidate: promised };
    inside.set((s) => void (s.models[one.id] = one));
    serve(LAB);
    expect(cardsOf(LAB).find(({ model }) => model)?.name).toBe('Claude Later');
  });

  it('keeps a model of the right class for a plan that waits', () => {
    inside.set((s) => void (s.models = {}));
    for (let i = 0; i < 4; i++) plan(`Claude Large ${i + 1}`, 3 + i, 25);
    serve(LAB);
    expect(wantedOf(LAB).map(({ candidate }) => candidate?.basedOn)).toEqual(Array(4).fill('anthropic/opus'));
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

  /** Claude answers every line of the facts it was given. */
  const writes = (ask: { prompt: string }, more = {}): { chats: object[] } => ({
    chats: [...ask.prompt.matchAll(/^(c\d): (.*)$/gm)].map(([, ref, facts]) => ({
      ref,
      name: `Luc ${ref} ${now}`,
      picture: 'man',
      handle: `luc${ref}`,
      work: 'Baker',
      city: 'Lyon, France',
      voice: 'short',
      language: 'French',
      opening: 'Bonjour, ma pâte ne lève pas',
      about: 'Wants to save a dough.',
      special: '',
      feels: 'mixed',
      refused: '',
      ...(facts.includes('refused') && {
        opening: 'secret words',
        refused: 'Wanted something harmful; the assistant declined.'
      }),
      ...more
    }))
  });

  it('brings messages in bunches, keeps no word of a forbidden one, and lets people come back', async () => {
    let answer = (ask: { prompt: string }): object => writes(ask);
    vi.spyOn(brain, 'json').mockImplementation(((ask: { prompt: string }) =>
      Promise.resolve(answer(ask))) as never);
    expect(moreDue(LAB)).toBe(true);
    await fetchChats(LAB);
    const all = chatsOf(LAB, messages.get().chats);
    expect(all).toHaveLength(8);
    expect(JSON.stringify([messages.get(), people.get()])).not.toContain('secret words');
    expect(moreDue(LAB)).toBe(false);
    answer = () => ({ turns: [{ by: 'it', text: 'Chaud ?' }] });
    for (const { id, refused } of all.slice(0, 8)) {
      await readChat(id);
      expect(messages.get().chats.find((one) => one.id === id)?.turns?.length).toBe(refused ? undefined : 2);
    }
    // Two weeks without a look: they are spread over the time, and somebody from before is among them.
    now += 13 * DAY;
    answer = writes;
    await fetchChats(LAB);
    const fresh = chatsOf(LAB, messages.get().chats).filter(({ at }) => at > now - 13 * DAY);
    expect(fresh).toHaveLength(6);
    expect(Math.min(...fresh.map(({ at }) => at))).toBeLessThan(now - DAY);
    const met = usersOf(LAB, people.get().users);
    expect(met.length).toBeLessThanOrEqual(14);
    expect(new Set(met.map(({ name }) => name)).size).toBe(met.length);
  });

  it('shows a chat while the rest of it is still being written', async () => {
    let answer = (ask: { prompt: string }): object => writes(ask);
    type Ask = { prompt: string; onText?: (soFar: string) => void };
    const seen: string[][] = [];
    let id = '';
    const look = (): unknown => seen.push((writing.get().by[id] ?? []).map(({ text }) => text));
    vi.spyOn(brain, 'json').mockImplementation(((ask: Ask) => {
      if (ask.onText)
        for (const soFar of [
          '{"tu',
          '{"turns":[{"by":"it","text":"Is it wa',
          '{"turns":[{"by":"it","text":"Is it warm?"},{"by":"th'
        ]) {
          ask.onText(soFar);
          look();
        }
      return Promise.resolve(answer(ask));
    }) as never);
    await fetchChats(LAB);
    id = messages.get().chats.find(({ refused }) => !refused)!.id;
    answer = () => ({
      turns: [
        { by: 'it', text: 'Is it warm?' },
        { by: 'them', text: 'Yes.' }
      ]
    });
    await readChat(id);
    const first = 'Bonjour, ma pâte ne lève pas';
    expect(seen).toEqual([[], [first, 'Is it wa'], [first, 'Is it warm?']]);
    expect(writing.get().by).toEqual({});
    expect(messages.get().chats.find((one) => one.id === id)?.turns).toHaveLength(3);
  });

  it('writes under a chat only a model that was out and is meant for it', async () => {
    const law = { ...real('anthropic/law', 'Claude Law', 25, 0.1), provenance: 'simulated' } as LabModel;
    race.set((s) => void (s.sims = [law]));
    inside.set((s) => {
      s.models.law = {
        ...drawer('law', 'anthropic/opus'),
        state: 'out',
        releasedAs: law.id,
        launch: {
          ...emptyPlan(LAB),
          name: 'Claude Law',
          purpose: 'Contracts for law firms.',
          decidedAt: now,
          against: []
        }
      };
    });
    expect(madeForOne(LAB).map(({ model }) => model.name)).toEqual(['Claude Law']);
    for (const plan of ['free', 'pro', 'max'])
      expect(everydayModel(LAB, plan, now)?.id).not.toBe('anthropic/law');
    vi.spyOn(brain, 'json').mockImplementation(((ask: { prompt: string }) =>
      Promise.resolve(writes(ask, { special: 'Claude Law' }))) as never);
    await fetchChats(LAB);
    const made = new Map(liveModels().map(({ id, releasedAt }) => [id, releasedAt]));
    for (const { modelId, at } of chatsOf(LAB, messages.get().chats))
      expect(made.get(modelId!)).toBeLessThanOrEqual(at);
  });

  it('gives a lab without a chat app in this phone the one people know it by', () => {
    expect(chatAppOf('mistral')).toMatchObject({ name: 'Le Chat' });
    expect(chatAppOf('mistral').product).toBeUndefined();
    expect(chatAppOf('cohere').name).toContain('Cohere');
    race.set((s) => {
      s.real.push(
        real('mistral/large', 'Mistral Large 4', 2, 30),
        real('mistral/nano', 'Mistral Nano 4', 0.2, 30)
      );
    });
    expect(everydayModel('mistral', 'paid', now)?.id).toBe('mistral/large');
    expect(everydayModel('mistral', 'free', now)?.id).toBe('mistral/nano');
  });

  it('throws the dice anew for every bunch', () => {
    const app = chatAppOf(LAB);
    const cards = [1, 2, 3].map((n) =>
      writersFor(`x${n}`, 8, { app, now, since: 10 * DAY, back: [] }).map(({ topic, plan, card }) => ({
        topic,
        plan: plan.name,
        words: Number(/about (\d+) words/.exec(card)?.[1])
      }))
    );
    const shape = (list: { topic: string }[]): string => list.map(({ topic }) => topic).join();
    expect(new Set(cards.map(shape)).size).toBe(3);
    const words = cards.flat().flatMap((one) => (one.words ? [one.words] : []));
    expect(Math.max(...words) / Math.min(...words)).toBeGreaterThan(8);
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

  it('draws no chart in which the new model stands lowest everywhere', () => {
    const made = (id: string, name: string, days: number, hle: number, swe: number): LabModel =>
      ({
        ...real(id, name, 10, days),
        provenance: 'simulated',
        results: [
          { test: 'HLE', score: hle, at: now, by: 'x' },
          { test: 'SWE', score: swe, at: now, by: 'x' }
        ]
      }) as LabModel;
    const own = made('mistral/new', 'Mistral 6', 0, 30, 40);
    const shown = (sims: LabModel[]): string | undefined => {
      race.set((s) => void (s.sims = [own, ...sims]));
      return launchChart(own)?.alt;
    };
    const strong = made('openai/top', 'GPT-7', 3, 60, 80);
    const even = made('google/even', 'Gemini 5', 9, 20, 60);
    expect(shown([strong])).toBeUndefined();
    expect(shown([strong, even])).toMatch(/Mistral 6.*Gemini 5/);
    expect(shown([strong, even])).not.toContain('GPT-7');
    expect(shown([{ ...even, labId: 'openai' }])).toContain('Gemini 5');
  });

  it('spreads who answers over the rivals', () => {
    const count = (): number =>
      Array.from({ length: 200 }, () => whoFeels(modelById('anthropic/opus')!)).filter(
        (one) => one === 'openai'
      ).length;
    const before = count();
    answers.set((s) => {
      const said = { labId: LAB, byLab: 'openai', at: now, kind: 'post' as const, text: 'x', modelId: 'y' };
      s.items = [1, 2, 3].map((n) => ({ ...said, id: `a${n}` }));
    });
    expect(count()).toBeLessThan(before / 2);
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
