import { describe, expect, it } from 'vitest';
import {
  cardProblems,
  libraryOf,
  pipelineOf,
  readCard,
  relationOf,
  setMeta,
  splitCard,
  tagsOf
} from './card';
import { parseYaml } from './yaml';

const CARD = `---
language:
- en
- de  # also German
license: apache-2.0
tags: [chat, "a, b"]
base_model: Qwen/Qwen3-8B
datasets:
  - HuggingFaceH4/ultrachat_200k
extra_gated_prompt: |
  First line
    indented

  Last line
model-index:
- name: tiny
  results:
  - task:
      type: text-generation
    dataset:
      name: GSM8K
      type: gsm8k
    metrics:
    - type: accuracy
      value: 41.5
      name: 5-shot
---
# Tiny

See https://arxiv.org/abs/2505.09388.
`;

describe('yaml', () => {
  it('reads what people write', () => {
    expect(
      parseYaml(
        `a: 1\nb: "x: y"\nc:\n  d: true\n  e: [1, two, {f: 3}]\ng:\n- h: 1\n  i: 2\n- j\nk: 1.10\nl: 'it''s'`
      )
    ).toEqual({
      a: 1,
      b: 'x: y',
      c: { d: true, e: [1, 'two', { f: 3 }] },
      g: [{ h: 1, i: 2 }, 'j'],
      k: '1.10',
      l: "it's"
    });
  });
  it('survives nonsense', () => {
    for (const text of ['', '\t\t', '- - -', ':::', 'a: [1, 2', '   x\n y\nz: 1', 'a: |', '"unclosed: 1'])
      expect(() => parseYaml(text), text).not.toThrow();
  });
});

describe('model card', () => {
  it('reads the header', () => {
    const meta = readCard(CARD);
    expect(meta).toMatchObject({
      license: 'apache-2.0',
      languages: ['en', 'de'],
      tags: ['chat', 'a, b'],
      baseModels: ['Qwen/Qwen3-8B'],
      datasets: ['HuggingFaceH4/ultrachat_200k'],
      arxiv: ['2505.09388'],
      gatedPrompt: 'First line\n  indented\n\nLast line'
    });
    expect(meta.results).toEqual([
      { task: 'text-generation', dataset: 'GSM8K', metric: '5-shot', value: '41.5' }
    ]);
  });

  it('treats a card without a header as plain text', () => {
    expect(splitCard('# Hi\n---\nno').yaml).toBeNull();
    expect(readCard('# Hi').license).toBeUndefined();
    expect(splitCard('---\n---\nx')).toEqual({ yaml: '', body: 'x' });
  });

  it('changes one key and nothing else', () => {
    const next = setMeta(CARD, { license: 'mit', tags: ['one'], pipeline_tag: 'text-generation' });
    expect(next).toContain('- de  # also German');
    expect(readCard(next)).toMatchObject({ license: 'mit', tags: ['one'], pipeline: 'text-generation' });
    expect(readCard(next).results).toHaveLength(1);
    expect(splitCard(next).body).toBe(splitCard(CARD).body);
    expect(readCard(setMeta(next, { license: null, language: [] }))).toMatchObject({
      license: undefined,
      languages: []
    });
    expect(setMeta('# Hi\n', { license: 'mit' })).toBe('---\nlicense: mit\n---\n\n# Hi\n');
  });

  it('refuses what the Hub refuses', () => {
    const licences = ['mit', 'other'];
    expect(cardProblems('---\nlicense: MIT\n---\n', 'model', licences)).toEqual([]);
    expect(cardProblems('---\nlicense: wtf\n---\n', 'model', licences)[0]).toContain(
      '"license" must be one of'
    );
    expect(cardProblems('---\nlicense: other\n---\n', 'model', licences)[0]).toContain('license_name');
    expect(cardProblems('---\nsdk: php\ncolorFrom: teal\n---\n', 'space', licences)).toHaveLength(2);
  });

  it('works out library, task and relation from the files', () => {
    const files = (...paths: string[]) => paths.map((path) => ({ path, size: 1, sha: 'x' }));
    const bare = readCard('');
    expect(libraryOf(bare, files('config.json', 'model.safetensors'))).toBe('transformers');
    expect(libraryOf(bare, files('adapter_config.json', 'adapter_model.safetensors'))).toBe('peft');
    expect(libraryOf(bare, files('x-Q4_K_M.gguf'))).toBe('gguf');
    expect(pipelineOf(bare, { architecture: 'Qwen3ForCausalLM' })).toBe('text-generation');
    const meta = readCard(CARD);
    expect(relationOf(meta, files('model.safetensors'))).toBe('finetune');
    expect(relationOf(meta, files('m.gguf'))).toBe('quantized');
    expect(tagsOf('model', meta, files('config.json', 'model.safetensors'), { modelType: 'qwen3' })).toEqual(
      expect.arrayContaining([
        'transformers',
        'safetensors',
        'qwen3',
        'en',
        'license:apache-2.0',
        'base_model:finetune:Qwen/Qwen3-8B',
        'arxiv:2505.09388'
      ])
    );
  });
});
