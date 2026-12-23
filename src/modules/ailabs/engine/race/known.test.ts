import { describe, expect, it } from 'vitest';
import { knownModels, leaderboardLines, mentioned, near } from './known';
import type { LabModel } from '@/contracts/race';

const model = (labId: string, name: string, releasedAt: string, blurb = ''): LabModel => ({
  id: `${labId}/${name.toLowerCase().replace(/ /g, '-')}`,
  labId,
  name,
  releasedAt: Date.parse(releasedAt),
  capability: { reasoning: 50, coding: 50, math: 50, writing: 50, knowledge: 50, speed: 50 } as never,
  contextLength: 1_000_000,
  inputPerMUsd: 10,
  outputPerMUsd: 50,
  openWeights: false,
  blurb,
  provenance: 'mirrored'
});

const MODELS = [
  model('anthropic', 'Claude Opus 5.6', '2026-12-21'),
  model('anthropic', 'Claude Fable 5.2', '2026-11-09'),
  model('anthropic', 'Claude Mythos 5.2', '2026-11-08', 'The same model as Claude Fable 5.2.'),
  model('anthropic', 'Claude Mythos 5.1', '2026-10-29', 'The same model as Claude Fable 5.1.'),
  model('anthropic', 'Claude Mythos 5', '2026-10-29', 'The same model as Claude Fable 5.'),
  model('openai', 'GPT-6.2 Astra', '2026-12-01'),
  model('google', 'Gemini 3.5 Flash', '2026-08-01'),
  model('amazon', 'Nova Pro', '2026-02-01'),
  model('bytedance', 'Seed-2.0-Lite', '2026-03-01')
];

const names = (text: string): string[] => mentioned(text, MODELS).models.map(({ name }) => name);

describe('what somebody knows about AI models', () => {
  it('finds a model by its name and version, the one that was asked for first', () => {
    expect(names('Do you still sell Claude Mythos 5.1 to partners?')[0]).toBe('Claude Mythos 5.1');
    expect(names('We want to resell claude mythos 5')[0]).toBe('Claude Mythos 5');
    expect(names('gpt-6.2 is out')).toEqual([]);
    expect(names('Is Astra any good?')).toEqual(['GPT-6.2 Astra']);
  });

  it('also when it is misspelled', () => {
    expect(names('tell me about Claudee myhos')).toContain('Claude Mythos 5.2');
    expect(names('is there a claid mytos 5.1')[0]).toBe('Claude Mythos 5.1');
    expect(near('sonet', 'sonnet')).toBe(true);
    expect(near('months', 'mythos')).toBe(false);
  });

  it('says what the maker sells today when only the maker is named', () => {
    const facts = knownModels('To: partnerships@anthropic.com\nWhich models do you have?', MODELS);
    expect(facts).toContain(
      "Anthropic's models today, newest first: Claude Opus 5.6 (December 2026), Claude Fable 5.2"
    );
    expect(facts).toContain('Claude Mythos 5.1 (October 2026)');
  });

  it('leaves everything else alone', () => {
    expect(knownModels('Dinner at eight? Bring the nova scotia salmon.', MODELS)).toBe('');
    expect(names('Run it with seed 0, then with seed 12.')).toEqual([]);
    expect(names('is seed 2.0 lite cheap?')).toEqual(['Seed-2.0-Lite']);
    expect(knownModels('My power has been out for 5 hours.', MODELS)).toBe('');
  });

  it('gives date, price and what it is in one line each', () => {
    expect(knownModels('mythos 5.1?', MODELS).split('\n')[0]).toBe(
      '- Claude Mythos 5.1 (Anthropic): out since October 2026, $10.00 in and $50.00 out per million tokens, 1M tokens of context. The same model as Claude Fable 5.1.'
    );
  });
});

describe('published results', () => {
  const real = [
    { name: 'Claude Opus 5.6', index: 65 },
    ...Array.from({ length: 12 }, (_, i) => ({ name: `Model ${i}`, index: 60 - i })),
    { name: 'Claude Mythos 5.1', index: 41 }
  ];
  it('name the best and those that were asked for', () => {
    const wanted = MODELS.filter(({ name }) => /mythos 5\.1/i.test(name));
    const line = leaderboardLines(wanted, MODELS, real);
    expect(line).toContain('Claude Opus 5.6 65');
    expect(line).toContain('Claude Mythos 5.1 41');
    expect(line).not.toContain('Model 11');
  });
  it('are left out when nobody could read them', () => {
    expect(leaderboardLines(MODELS, MODELS, [])).toBe('');
  });
});
