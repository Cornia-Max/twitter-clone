import { beforeEach, describe, expect, it } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { libraryOf, readCard } from '../card';
import { packagesOf } from '../endpoints/packages';
import { isCode, isUnexplained, unexplained } from './need';
import type { RepoRecord } from '../types';

const VOLUME = 'loading-test';
async function repo(files: Record<string, string>): Promise<RepoRecord> {
  for (const [path, text] of Object.entries(files)) await vfs.write(VOLUME, `/${path}`, text);
  return {
    volume: VOLUME,
    files: Object.entries(files).map(([path, text]) => ({ path, size: text.length, sha: 'x' }))
  } as RepoRecord;
}

describe('weights without a word about how they are built', () => {
  beforeEach(() => vfs.removeVolume(VOLUME));

  it('says what is missing before anything is started', async () => {
    expect(await unexplained(await repo({ 'pytorch_model.bin': 'x', 'train.py': 'x' }))).toContain(
      'no config.json'
    );
    expect(
      await unexplained(
        await repo({ 'model.safetensors': 'x', 'config.json': '{"architecture":"Helix","dim":64}' })
      )
    ).toContain('no model_type');
    expect(await unexplained(await repo({ 'model.safetensors': 'x', 'config.json': '{' }))).toContain(
      'valid JSON'
    );
  });

  it('leaves alone what can be loaded', async () => {
    const weights = { 'model.safetensors': 'x' };
    expect(await unexplained(await repo({ ...weights, 'config.json': '{"model_type":"gpt2"}' }))).toBeNull();
    expect(await unexplained(await repo({ ...weights, 'handler.py': 'x' }))).toBeNull();
    expect(await unexplained(await repo({ ...weights, 'adapter_config.json': '{}' }))).toBeNull();
    expect(await unexplained(await repo({ 'model.gguf': 'x' }))).toBeNull();
    expect(await unexplained(await repo({ 'model.joblib': 'x' }))).toBeNull();
  });

  it('knows the words of transformers for it', () => {
    expect(
      isUnexplained('ValueError: Unrecognized model in /repository. Should have a `model_type` key')
    ).toBe(true);
    expect(
      isUnexplained(
        'The checkpoint you are trying to load has model type `helix` but Transformers does not recognize this architecture.'
      )
    ).toBe(true);
    expect(isUnexplained('CUDA out of memory')).toBe(false);
  });

  it('does not call it a Transformers model', () => {
    const files = ['config.json', 'model.safetensors'].map((path) => ({ path }));
    expect(libraryOf(readCard(''), files, {})).toBeUndefined();
    expect(libraryOf(readCard(''), files, { modelType: 'llama' })).toBe('transformers');
  });

  it('reads scripts, but not what was written for transformers, and installs what they need', () => {
    expect(
      ['train.py', 'run.sh', 'modeling_helix.py', 'model.bin'].filter((path) => isCode({ path, size: 9 }))
    ).toEqual(['train.py', 'run.sh']);
    expect(packagesOf(['import torch\nfrom einops import rearrange\nimport tiktoken'])).toEqual([
      'einops',
      'tiktoken'
    ]);
  });
});
