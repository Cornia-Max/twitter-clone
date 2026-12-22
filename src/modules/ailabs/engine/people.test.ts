import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { journal, recall } from '@/world/journal';
import { persona } from '@/world/personas';
import { powersOf } from '@/world/powers';
import { others, startPeople } from './people';
import { race } from './race/state';
import type { Actor } from '@/contracts/actors';
import type { LabModel } from '@/contracts/race';

const { json, text } = vi.hoisted(() => ({ json: vi.fn(), text: vi.fn() }));
vi.mock('@/brain', () => ({
  brain: { json, text },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

const model = (name: string, labId: string, level: number, daysAgo: number): LabModel => ({
  id: `${labId}/${name}`,
  labId,
  name,
  releasedAt: clock.now() - daysAgo * DAY,
  capability: {
    reasoning: level,
    coding: level + 5,
    math: level,
    knowledge: level,
    writing: level,
    chat: level,
    safety: level,
    multilingual: level
  },
  contextLength: 1e6,
  inputPerMUsd: 2,
  outputPerMUsd: 10,
  openWeights: false,
  blurb: '',
  provenance: 'simulated'
});
const PAGE =
  '<title>Tide clock</title>Here it is.\n<artifact id="tide" type="html" title="Tide clock"><h1>Tide</h1></artifact>';

const postAs = vi.fn();
let ann: Actor;
let stops: (() => void)[] = [];
const settle = async (): Promise<void> => {
  clock.advance(HOUR);
  runDueTasks(clock.now());
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const use = (words: string): string | Promise<string> => {
  const power = powersOf(ann, 'alone').find(({ id }) => id === 'use_ai_model');
  if (!power) throw new Error('nothing to use');
  expect(power.allow?.({ text: words })).toBe(true);
  return power.run({ text: words });
};

beforeEach(() => {
  provide('social', { postAs } as never);
  ann = rememberActor({ ...persona('ann'), name: 'Ann Lee' });
  ann = rememberActor({ ...ann, traits: { ...ann.traits, techSavvy: 0.8 } });
  race.set((s) => {
    s.sims = [model('Claude Opus 7', 'anthropic', 90, 2), model('GPT-9 Sol', 'openai', 85, 60)];
  });
  text.mockResolvedValue(PAGE);
  stops = startPeople();
});
afterEach(() => {
  for (const stop of stops) stop();
  for (const slice of [race, others, journal]) slice.reset();
  vi.clearAllMocks();
});

it('gives people a page that others can open, and says so on X', async () => {
  json.mockResolvedValue({
    found: 'The clock is an hour off for my harbour.',
    opensNext: 'Claude Opus 7',
    post: 'made a tide clock. it is an hour off'
  });
  expect(use('Claude Opus 7: make me a tide clock for Oban')).toBe('');
  expect(pendingTasks('ailabs.session')).toHaveLength(1);
  await settle();
  const [chat] = Object.values(others.get().shared);
  expect(chat).toMatchObject({ title: 'Tide clock', productId: 'claude', by: 'Ann Lee', leaf: 'answer' });
  expect(chat.messages.answer.text).toContain('<h1>Tide</h1>');
  expect(postAs.mock.calls[0][0]).toMatchObject({
    text: 'made a tide clock. it is an hour off',
    url: `https://claude.ai/share/${chat.id}`
  });
  expect(others.get().habits[ann.id].modelId).toBe('anthropic/Claude Opus 7');
  expect(recall().join()).toContain('an hour off');
});

it('keeps to itself what nobody wants to tell, and remembers who went back to what', async () => {
  others.set((s) => {
    s.habits[ann.id] = { modelId: 'anthropic/Claude Opus 7', since: 0, found: 'Good at code.' };
  });
  json.mockResolvedValue({ found: 'Quick, and it fits.', opensNext: 'GPT-9 Sol', post: '' });
  await use('GPT-9 Sol: rewrite this mail to my landlord');
  await settle();
  expect(others.get().shared).toEqual({});
  expect(postAs).not.toHaveBeenCalled();
  expect(recall().join()).not.toContain('landlord');
  expect(recall({ actorId: ann.id }).join()).toContain('From now on they open GPT-9 Sol first.');
  expect(powersOf(ann, 'alone').some(({ id }) => id === 'use_ai_model')).toBe(false);
});
