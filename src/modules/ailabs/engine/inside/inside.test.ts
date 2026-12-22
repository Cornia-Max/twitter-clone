import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { holdings } from '@/world/holdings';
import { includedIn, menuOf, modelFor, PRODUCTS } from '../chat/products';
import { NO_RULES, productOf, products, rulesOf } from '../chat/rules';
import { liveModels, modelById, race } from '../race/state';
import { declareIncident, incidentsOf, startStatus, statusBook, troubleAt, updateIncident } from '../status';
import { carryOutAll, inPlainWords } from './change';
import { chairOf } from './lab';
import { callOff, nameProblem, planLaunch, shelve, suggestion, takeOut } from './launch';
import { changeOf } from './orders';
import { asModel, inside, internalById } from './state';
import type { LabModel } from '@/contracts/race';
import type { InternalModel } from './state';

const model = (id: string, name: string, price: number, labId = 'anthropic'): LabModel => ({
  id,
  labId,
  name,
  releasedAt: clock.now() - 20 * DAY,
  capability: {
    reasoning: 80,
    coding: 80,
    math: 80,
    knowledge: 80,
    writing: 80,
    chat: 80,
    safety: 80,
    multilingual: 80
  },
  contextLength: 200_000,
  inputPerMUsd: price / 5,
  outputPerMUsd: price,
  openWeights: false,
  blurb: '',
  provenance: 'mirrored'
});
const base = (): string => liveModels().find(({ labId }) => labId === 'anthropic')!.id;
const sit = (domain: string, name: string): void =>
  holdings.set((s) => {
    s.items[`org:${domain}`] = {
      companyId: `org:${domain}`,
      name,
      domain,
      share: 0.0001,
      costCents: 0,
      since: clock.now(),
      control: true
    };
  });
const ID = 'internal/anthropic/tern-1';
const put = (more: Partial<InternalModel> = {}): void =>
  inside.set((s) => {
    s.models[ID] = {
      id: ID,
      labId: 'anthropic',
      codename: 'Tern',
      purpose: 'Long documents.',
      keeper: { name: 'Ada Quill', title: 'Product manager' },
      manner: 'Dry.',
      better: 'Reads slowly.',
      odd: 'Counts things.',
      rough: [],
      candidate: {
        labId: 'anthropic',
        basedOn: base(),
        readyAt: clock.now(),
        gain: 2,
        seed: 's1',
        name: 'X'
      },
      at: clock.now(),
      state: 'inside',
      ...more
    } as InternalModel;
  });

beforeEach(() => {
  race.set((s) => {
    s.real = [
      model('anthropic/claude-haiku-5.5', 'Claude Haiku 5.5', 0.5),
      model('anthropic/claude-sonnet-5.6', 'Claude Sonnet 5.6', 10),
      model('anthropic/claude-opus-5.6', 'Claude Opus 5.6', 20),
      model('openai/gpt-6', 'GPT-6', 20, 'openai')
    ];
  });
  sit('anthropic.com', 'Anthropic');
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const slice of [race, holdings, products, inside, statusBook]) slice.reset();
});

describe('who is in charge', () => {
  it('knows the lab of a company and of its parent, and nobody else', () => {
    expect(chairOf('anthropic')?.name).toBe('Anthropic');
    expect(chairOf('openai')).toBeUndefined();
    sit('abc.xyz', 'Alphabet');
    expect(chairOf('google')?.name).toBe('Alphabet');
    holdings.set((s) => void (s.items['org:anthropic.com'].control = false));
    expect(chairOf('anthropic')).toBeUndefined();
  });
});

describe('internal models', () => {
  it('can be picked only while the player runs the lab', () => {
    put();
    expect(modelFor('claude', ID, 1)?.id).toBe(ID);
    holdings.set((s) => void (s.items = {}));
    expect(modelFor('claude', ID, 1)?.id).toBe('anthropic/claude-haiku-5.5');
  });
  it('never stands on the public menu', () => {
    put();
    expect(menuOf('claude').some(({ id }) => id === ID)).toBe(false);
    expect(asModel(internalById(ID)!)?.provenance).toBe('simulated');
  });
});

describe('letting one out', () => {
  const plan = (over = {}): string | null =>
    planLaunch(ID, { ...suggestion(internalById(ID)!), name: 'Claude Heron', ...over });
  it('refuses a name that is taken or empty, and a price that makes no sense', () => {
    put();
    expect(nameProblem(' ', 'anthropic')).toBeTruthy();
    expect(nameProblem(modelById(base())!.name, 'anthropic')).toBeTruthy();
    expect(plan({ inputPerMUsd: 0 })).toBeTruthy();
    expect(plan({ inputPerMUsd: 20, outputPerMUsd: 10 })).toBeTruthy();
    expect(internalById(ID)?.state).toBe('inside');
  });
  it('is planned for a day, and can be called off', () => {
    put();
    expect(plan({ at: clock.now() + 3 * DAY })).toBeNull();
    expect(internalById(ID)).toMatchObject({ state: 'planned', launch: { name: 'Claude Heron' } });
    callOff(ID);
    expect(internalById(ID)?.state).toBe('inside');
    expect(internalById(ID)?.launch).toBeUndefined();
  });
  it('is shelved for good, until somebody thinks again', () => {
    put();
    shelve(ID, 'too odd');
    expect(internalById(ID)?.state).toBe('never');
    takeOut(ID);
    expect(internalById(ID)?.state).toBe('inside');
  });
});

describe('decisions about the products', () => {
  it('changes a price where people see it, once', () => {
    const { id, monthlyCents, yearlyCents } = PRODUCTS.claude.plans.find((plan) => plan.monthlyCents > 0)!;
    const change = { kind: 'price' as const, planId: id, monthlyCents: monthlyCents / 2 };
    expect(carryOutAll('anthropic', [change])).toHaveLength(1);
    const now = productOf('claude').plans.find((plan) => plan.id === id)!;
    expect(now.monthlyCents).toBe(monthlyCents / 2);
    if (yearlyCents) expect(now.yearlyCents).toBeLessThan(yearlyCents);
    expect(carryOutAll('anthropic', [change])).toHaveLength(0);
  });
  it('does nothing for somebody who does not run the lab', () => {
    holdings.set((s) => void (s.items = {}));
    expect(carryOutAll('anthropic', [{ kind: 'banner', text: 'Hello' }])).toEqual([]);
    expect(rulesOf('claude')).toBe(NO_RULES);
  });
  it('takes a model from a plan and off the menu', () => {
    const id = menuOf('claude')[0].id;
    const free = productOf('claude').plans[0];
    carryOutAll('anthropic', [{ kind: 'model_plans', modelId: id, planIds: [free.id] }]);
    expect(includedIn('claude', free).some((model) => model.id === id)).toBe(true);
    carryOutAll('anthropic', [{ kind: 'model_plans', modelId: id, planIds: [] }]);
    expect(menuOf('claude').some((model) => model.id === id)).toBe(false);
    expect(modelById(id)?.retiredAt).toBeUndefined();
  });
  it('leaves the other plans what they have when a model goes', () => {
    const free = { id: 'free', reach: 1 };
    const ids = (): string[] => includedIn('claude', free).map(({ id }) => id);
    expect(ids()).toEqual(['anthropic/claude-haiku-5.5']);
    carryOutAll('anthropic', [{ kind: 'retire', modelId: 'anthropic/claude-haiku-5.5' }]);
    expect(ids()).toEqual([]);
    expect(modelFor('claude', undefined, 1, 'free')).toBeDefined();
  });
  it('cannot touch the models of somebody else', () => {
    const other = liveModels().find(({ labId }) => labId !== 'anthropic')!;
    expect(inPlainWords('anthropic', { kind: 'retire', modelId: other.id })).toBe('');
  });
  it('lets only changes through that mean something', () => {
    const empty = { planId: null, modelId: null, number: null, second: null, text: null, items: null };
    expect(changeOf('anthropic', { ...empty, kind: 'price', planId: 'nonsense', number: 5 })).toBeNull();
    expect(changeOf('anthropic', { ...empty, kind: 'feature_off', text: 'search' })).toEqual({
      kind: 'feature',
      feature: 'search',
      on: false
    });
    expect(changeOf('anthropic', { ...empty, kind: 'accent', text: 'javascript:1' })).toBeNull();
  });
});

describe('the status page', () => {
  it('fails while an incident is open, less when it is watched, and not after it', () => {
    startStatus();
    const id = declareIncident('status.claude.com', {
      title: 'Chats do not load',
      impact: 'critical',
      components: ['claude.ai'],
      text: 'We are looking into it.'
    })!;
    expect(troubleAt('anthropic', /claude\.ai/)?.failing).toBeGreaterThan(0.9);
    // Nobody closed it: it goes on for as long as that takes.
    expect(incidentsOf('status.claude.com', 2, clock.now() + 5 * DAY).some((entry) => entry.id === id)).toBe(
      true
    );
    updateIncident(id, 'monitoring', 'Better.');
    expect(statusBook.get().caused[0].failing).toBeLessThan(0.1);
    updateIncident(id, 'resolved', 'Over.');
    expect(statusBook.get().caused[0].to).toBeLessThanOrEqual(clock.now());
    updateIncident(id, 'resolved', 'Again.');
    expect(statusBook.get().caused[0].updates).toHaveLength(3);
  });
});
