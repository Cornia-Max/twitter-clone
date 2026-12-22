import { describe, expect, it } from 'vitest';
import { matches, rangeOf, rangeText, toggled } from './filters';
import { newGrowth } from '../engine/growth';
import { readCard } from '../engine/card';
import type { RepoRecord } from '../engine/types';

const repo = {
  id: 'ada/tiny-bert',
  owner: 'ada',
  type: 'model',
  meta: readCard('---\nlicense: mit\nlanguage: en\npipeline_tag: fill-mask\nbase_model: google/bert\n---\n'),
  inspection: { params: 4_400_000_000 },
  files: [{ path: 'model.safetensors', size: 1, sha: 'a' }],
  growth: newGrowth('x')
} as unknown as RepoRecord;
const ask = (text: string): boolean => matches(repo, new URLSearchParams(text));

describe('filters', () => {
  it('apply to repos of this world the way the Hub applies them', () => {
    expect(ask('')).toBe(true);
    expect(ask('pipeline_tag=fill-mask&license=license:mit&language=en&search=tiny+BERT')).toBe(true);
    expect(ask('license=license:apache-2.0')).toBe(false);
    expect(ask('num_parameters=min:3B,max:6B')).toBe(true);
    expect(ask('num_parameters=min:6B')).toBe(false);
    expect(ask('base_model_relation=finetune')).toBe(true);
    expect(ask('base_model_relation=base')).toBe(false);
    expect(ask('inference_provider=cerebras')).toBe(false);
  });
  it('live in the address', () => {
    const one = toggled(new URLSearchParams('p=3&library=gguf'), 'library', 'mlx');
    expect(String(one)).toBe('library=gguf&library=mlx');
    expect(String(toggled(one, 'library', 'gguf'))).toBe('library=mlx');
    expect(String(toggled(new URLSearchParams('license=mit'), 'license', 'openrail'))).toBe(
      'license=openrail'
    );
    expect(rangeText(rangeOf('min:6B,max:128B'))).toBe('min:6B,max:128B');
    expect(rangeText([0, 10])).toBe('');
  });
});
