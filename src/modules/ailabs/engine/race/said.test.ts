import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { headlines } from '@/world/headlines';
import { onArena } from './board';
import { SITES } from '../tests/sites';
import { labNamed, said, unsaid } from './said';
import { liveModels, modelById, race } from './state';
import type { LabModel, SaidModel } from '@/contracts/race';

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
const old: LabModel = {
  id: 'deepseek/deepseek-v4.1',
  labId: 'deepseek',
  name: 'DeepSeek V4.1',
  releasedAt: clock.now() - 60 * DAY,
  capability: flat(3),
  contextLength: 128_000,
  inputPerMUsd: 0.3,
  outputPerMUsd: 1.2,
  openWeights: true,
  blurb: '',
  provenance: 'mirrored'
};
const v5: SaidModel = {
  maker: 'DeepSeek',
  name: 'DeepSeek V5',
  what: 'released',
  contextLength: 1_000_000,
  inputPerMUsd: 0.3,
  outputPerMUsd: 1.2,
  openWeights: true,
  license: 'mit',
  blurb: 'A language model with open weights.'
};
const how = (): Parameters<typeof said>[1] => ({
  facts: 'DeepSeek released DeepSeek V5.',
  at: clock.now(),
  size: 0.4
});

beforeEach(() => race.set((s) => void Object.assign(s, { real: [old], startedAt: 1 })));
afterEach(() => {
  race.reset();
  headlines.reset();
});

describe('a model that is out because the story says so', () => {
  it('finds the lab however it is called', () => {
    for (const name of ['DeepSeek', 'deepseek ai', 'deepseek.com'])
      expect(labNamed(name)?.id).toBe('deepseek');
    expect(labNamed('Google DeepMind')?.id).toBe('google');
    expect(labNamed('Alibaba')?.id).toBe('qwen');
    expect(labNamed('Smith & Sons Bakery')).toBeUndefined();
  });

  it('is on the market with the facts of the story and without a result', () => {
    const released: LabModel[] = [];
    const stop = bus.on('race.release', (model) => released.push(model));
    const id = said(v5, how());
    stop();
    expect(headlines.get().items.map((one) => one.id)).toEqual([id]);
    expect(released).toHaveLength(1);
    const model = modelById('deepseek/deepseek-v5')!;
    expect(model).toMatchObject({
      contextLength: 1e6,
      inputPerMUsd: 0.3,
      outputPerMUsd: 1.2,
      license: 'mit'
    });
    expect(model.results).toBeUndefined();
    expect(onArena(model)).toBe(false);
  });

  it('is brought out once, and goes when the story goes', () => {
    said(v5, how());
    expect(said({ ...v5, inputPerMUsd: 0.2 }, how())).toBe('');
    expect(headlines.get().items).toHaveLength(1);
    expect(modelById('deepseek/deepseek-v5')?.inputPerMUsd).toBe(0.2);
    unsaid([v5]);
    expect(modelById('deepseek/deepseek-v5')).toBeUndefined();
    // A real model never goes with a story.
    unsaid([{ ...v5, name: 'DeepSeek V4.1' }]);
    expect(modelById(old.id)).toBeDefined();
  });

  it('makes no news when it has been so for long', () => {
    expect(said(v5, { ...how(), quiet: true })).toBe('');
    expect(headlines.get().items).toHaveLength(0);
    expect(liveModels().map(({ name }) => name)).toContain('DeepSeek V5');
  });

  it('stands on the list of Artificial Analysis without a number', () => {
    said(v5, how());
    const model = modelById('deepseek/deepseek-v5')!;
    const pages = SITES.aa.pages!([{ model, found: { at: clock.now() } }] as never);
    const all = JSON.stringify(pages);
    expect(all).toContain('DeepSeek V5');
    expect(all).toContain('not evaluated yet');
    expect(all).not.toMatch(/undefined|NaN/);
  });
});
