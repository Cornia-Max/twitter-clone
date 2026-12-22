import { expect, it } from 'vitest';
import { readCard } from '../../engine/card';
import { stringify } from './yaml-out';

it('parsed card data survives the way through our reader', () => {
  const meta = readCard(
    `---\n${stringify({
      license: 'apache-2.0',
      language: ['en', 'no'],
      base_model: ['Qwen/Qwen3-8B-Base'],
      pipeline_tag: 'text-generation',
      extra_gated_fields: { 'Full name': 'text', Country: 'country' },
      extra_gated_prompt: 'Line one\n"Line": two',
      tags: [],
      'model-index': [
        {
          name: 'x',
          results: [
            { task: { type: 'mcq' }, dataset: { name: 'MMLU' }, metrics: [{ type: 'accuracy', value: 71.5 }] }
          ]
        }
      ]
    })}---\n`
  );
  expect(meta).toMatchObject({
    license: 'apache-2.0',
    languages: ['en', 'no'],
    baseModels: ['Qwen/Qwen3-8B-Base'],
    pipeline: 'text-generation',
    gatedPrompt: 'Line one\n"Line": two'
  });
  expect(meta.gatedFields).toEqual(['Full name', 'Country']);
  expect(meta.results[0]).toMatchObject({ dataset: 'MMLU', metric: 'accuracy', value: '71.5' });
});
