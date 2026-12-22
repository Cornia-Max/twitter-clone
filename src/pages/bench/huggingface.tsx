import google from '@/modules/google/module';
import runtime from '@/modules/runtime/module';
import web from '@/modules/web/module';
import compute from '@/modules/compute/module';
import huggingface from '@/modules/huggingface/module';
import { signUp, confirmEmail } from '@/modules/huggingface/engine/account';
import { proposeChange } from '@/modules/huggingface/engine/community';
import { commit, createRepo, settled, setGated } from '@/modules/huggingface/engine/repos';
import { launch } from '@/modules/huggingface/engine/growth';
import { commits, hub, repos, threads } from '@/modules/huggingface/engine/state';
import { openThread, addEvent } from '@/modules/huggingface/engine/threads';
import { createToken } from '@/modules/huggingface/engine/tokens';
import { clock, DAY } from '@/kernel/clock';
import { Bench, devHandle } from '@/os/bench';
import { accountsOf } from '@/world/accounts';
import { secrets } from '@/world/settings';
import type { Person } from '@/modules/huggingface/engine/types';

const CARD = `---
license: apache-2.0
language:
- en
- 'no'
base_model: Qwen/Qwen3-8B
pipeline_tag: text-generation
library_name: transformers
tags:
- finance
datasets:
- secondself/kvittering
---

# Kvittering 8B

A finetune of [Qwen3-8B](https://huggingface.co/Qwen/Qwen3-8B) that reads Norwegian and English receipts and answers with JSON.

## Usage

\`\`\`python
from transformers import pipeline
pipe = pipeline("text-generation", model="secondself/kvittering-8b")
\`\`\`

## Training

LoRA, rank 16, on 4 200 receipts written for this purpose, then merged. See [config.json](config.json).

| Epochs | Learning rate | Batch |
|---|---|---|
| 3 | 2e-4 | 8 |

## Limits

Handwritten totals are often wrong. It has not been evaluated on public benchmarks.
`;
const CONFIG = JSON.stringify(
  {
    architectures: ['Qwen3ForCausalLM'],
    model_type: 'qwen3',
    hidden_size: 4096,
    num_hidden_layers: 36,
    vocab_size: 151936,
    max_position_embeddings: 40960,
    torch_dtype: 'bfloat16'
  },
  null,
  2
);
const ROWS = Array.from({ length: 240 }, (_, i) => {
  const shop = ['Kiwi', 'Rema 1000', 'Coop Extra', 'Narvesen'][i % 4];
  return JSON.stringify({
    text: `${shop} ${1 + (i % 28)}.03.2026 SUM ${(39.9 + i * 3.1).toFixed(2)} NOK`,
    store: shop,
    total: Number((39.9 + i * 3.1).toFixed(2)),
    items: 1 + (i % 9)
  });
}).join('\n');

/**
 * Signed in as "secondself" with a few repos. ?fresh starts without an account, ?unconfirmed with a new one,
 * ?nokey without a Claude key.
 */
async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  Object.assign(devHandle, {
    hub,
    repos,
    threads,
    commits,
    secrets,
    commitTo: commit,
    confirmEmail,
    setGated,
    createToken
  });
  if (params.has('nokey')) secrets.set((s) => void (s.anthropicKey = ''));
  if (params.has('fresh') || accountsOf('huggingface').length) return;
  const account = await signUp({
    email: 'second.self@gmail.com',
    password: 'bench-2026',
    username: 'secondself',
    fullName: 'Second Self'
  });
  if (params.has('unconfirmed')) return;
  confirmEmail(String(accountsOf('huggingface').find(({ id }) => id === account.id)?.data?.confirmToken));
  const now = clock.now();
  createToken({ owner: 'secondself', name: 'laptop', role: 'write' });

  const model = createRepo({
    id: 'secondself/kvittering-8b',
    type: 'model',
    license: 'apache-2.0',
    at: now - 9 * DAY
  });
  const data = createRepo({
    id: 'secondself/kvittering',
    type: 'dataset',
    license: 'cc-by-4.0',
    at: now - 10 * DAY
  });
  const space = createRepo({
    id: 'secondself/receipt-reader',
    type: 'space',
    license: 'mit',
    space: {
      sdk: 'static',
      emoji: '🧾',
      colorFrom: 'yellow',
      colorTo: 'pink',
      short: 'Paste a receipt, get JSON'
    },
    at: now - 3 * DAY
  });
  if (!model.ok || !data.ok || !space.ok) return;
  await commit(model.repo.key, {
    title: 'Upload Qwen3ForCausalLM',
    at: now - 8 * DAY,
    quiet: true,
    add: [
      { path: 'config.json', content: CONFIG },
      { path: 'model-00001-of-00002.safetensors', content: '', size: 9_900_000_000 },
      { path: 'model-00002-of-00002.safetensors', content: '', size: 6_481_470_720 },
      { path: 'tokenizer.json', content: '{"version":"1.0"}', size: 11_422_654 },
      {
        path: 'tokenizer_config.json',
        content: '{"chat_template": "{% for m in messages %}{{ m.content }}{% endfor %}"}'
      }
    ]
  });
  await commit(model.repo.key, {
    title: 'Update README.md',
    at: now - 8 * DAY + 600_000,
    quiet: true,
    add: [{ path: 'README.md', content: CARD }]
  });
  await commit(data.repo.key, {
    title: 'Add training split',
    at: now - 9 * DAY,
    quiet: true,
    add: [
      { path: 'data/train.jsonl', content: ROWS },
      { path: 'data/test.jsonl', content: ROWS.split('\n').slice(0, 24).join('\n') }
    ]
  });
  await settled(space.repo.key);
  const other: Person = { name: 'nordlys-ml', provenance: 'fictional' };
  openThread({
    key: model.repo.key,
    title: 'Chat template ignores the system prompt',
    text: 'I tried it with a system message and it is not used at all.\n\n```python\nmessages = [{"role": "system", "content": "Answer in English"}]\n```\n\nIs that on purpose?',
    author: other,
    at: now - 5 * DAY
  });
  const record = repos.get().byKey[model.repo.key];
  const pull = await proposeChange(record, other, {
    title: 'Fix the learning rate in the card',
    text: 'The config says 1e-4, the table says 2e-4.',
    path: 'README.md',
    content: CARD.replace('2e-4', '1e-4'),
    at: now - 2 * DAY
  });
  if (pull)
    addEvent(pull.id, {
      kind: 'comment',
      author: { name: 'tuva-kvist', provenance: 'fictional' },
      text: 'Good catch.',
      at: now - DAY
    });
  repos.set((s) => {
    const repo = s.byKey[model.repo.key];
    repo.growth = launch(
      repo.growth,
      { interest: 0.6, card: 0.7, reputation: 3, billions: 8, hasFiles: true, type: 'model' },
      now - 8 * DAY
    );
  });
}

export default function HuggingFaceBench(): React.JSX.Element {
  return <Bench modules={[runtime, web, compute, huggingface, google]} seed={seed} />;
}
