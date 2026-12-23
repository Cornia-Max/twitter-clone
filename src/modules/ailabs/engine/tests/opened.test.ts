import { expect, it } from 'vitest';
import { correctionsFor } from './opened';
import type { LabModel } from '@/contracts/race';

const model = {
  id: 'anthropic/claude-haiku-5.5',
  labId: 'anthropic',
  name: 'Claude Haiku 5.5',
  license: 'apache-2.0'
} as LabModel;

it('corrects what the page of a model says once its weights are open, and nothing else', () => {
  const page = document.createElement('div');
  page.innerHTML = `
    <p>Proprietary <span class="grey">model</span></p>
    <p>No, Claude Haiku 5.5 is proprietary. The model weights are not publicly available.</p>
    <p>Claude Haiku 5.5 is a proprietary model and Anthropic has not disclosed the model size or parameter count.</p>
    <p>Proprietary models are compared across proprietary and open weights models.</p>`;
  const edits = correctionsFor(page, model);
  expect(edits.map(({ was }) => was)).toEqual([
    'Proprietary model',
    'No, Claude Haiku 5.5 is proprietary. The model weights are not publicly available.',
    'Claude Haiku 5.5 is a proprietary model and Anthropic has not disclosed the model size or parameter count.'
  ]);
  expect(edits[1].value).toMatch(/^Yes, Claude Haiku 5\.5 is open weights\..*Apache 2\.0/);
  // Nobody has said how large it is, here neither.
  expect(edits[2].value).toMatch(/Anthropic has not said how many parameters/);
});
