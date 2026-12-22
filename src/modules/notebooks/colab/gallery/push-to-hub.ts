import { makeNotebook } from './make';
import type { Example } from './make';

const file = (): ReturnType<typeof makeNotebook> =>
  makeNotebook('hub', [
    [
      'text',
      `
# Push a model to the Hugging Face Hub

A model repository is a folder with weights, a config and a README that says what the model is. This notebook makes a small real one, writes an honest model card and uploads it.

You need a Hugging Face account and an access token with the **Write** role: [huggingface.co/settings/tokens](https://huggingface.co/settings/tokens).
`
    ],
    [
      'text',
      `
## 1. The token

Never type a token into a cell: notebooks get shared. Open **Secrets** (the key icon on the left), add one named \`HF_TOKEN\` and switch on *Notebook access*.
`
    ],
    [
      'code',
      `
import os
from google.colab import userdata

os.environ['HF_TOKEN'] = userdata.get('HF_TOKEN')
!hf auth whoami
`
    ],
    [
      'text',
      `
## 2. Something to publish

A bigram model: for every character, how likely each next character is. It fits in one matrix.
`
    ],
    [
      'code',
      `
import json, os, urllib.request
import torch

url = 'https://raw.githubusercontent.com/karpathy/char-rnn/master/data/tinyshakespeare/input.txt'
text = urllib.request.urlopen(url).read().decode()[:200_000]
chars = sorted(set(text))
to_id = {c: i for i, c in enumerate(chars)}
ids = torch.tensor([to_id[c] for c in text])

split = int(0.9 * len(ids))
train, test = ids[:split], ids[split:]
counts = torch.ones(len(chars), len(chars))
counts.index_put_((train[:-1], train[1:]), torch.ones(len(train) - 1), accumulate=True)
logits = (counts / counts.sum(1, keepdim=True)).log()

loss = -logits[test[:-1], test[1:]].mean().item()
print(f'{logits.numel():,} parameters, loss on held-out text {loss:.3f}')
`
    ],
    [
      'code',
      `
folder = 'my-bigram-model'
os.makedirs(folder, exist_ok=True)
torch.save({'logits': logits}, f'{folder}/pytorch_model.bin')
json.dump({'model_type': 'bigram', 'chars': chars}, open(f'{folder}/config.json', 'w'), indent=2)

card = f'''---
license: mit
tags:
- character-level
- educational
---

# My bigram model

Predicts the next character from the current one. Made to learn how the Hub works; it is not useful for writing.

- **Trained on:** the first {split:,} characters of Tiny Shakespeare
- **Held-out loss:** {loss:.3f} nats per character (guessing evenly gives {torch.log(torch.tensor(float(len(chars)))).item():.3f})
- **Parameters:** {logits.numel():,}
'''
open(f'{folder}/README.md', 'w').write(card)
!ls -l {folder}
`
    ],
    [
      'text',
      '## 3. Upload\n\nChoose a name for the repository. The first upload creates it, private until you change that.'
    ],
    [
      'code',
      `
repo = 'my-bigram-model'
!hf upload {repo} {folder} . --private --commit-message "First version"
`
    ],
    [
      'text',
      `
## 4. Read it back

The best check of an upload is to use it like a stranger would.
`
    ],
    [
      'code',
      `
user = !hf auth whoami
user = next(line.split()[-1] for line in user if line.strip() and not line.startswith('orgs'))
!hf download {user}/{repo} --local-dir check
again = torch.load('check/pytorch_model.bin')['logits']
print('same weights:', torch.equal(again, logits))
`
    ],
    [
      'text',
      `
Open the repository on [huggingface.co](https://huggingface.co) to see the card. Change the visibility under **Settings** when you want others to find it.
`
    ]
  ]);

export const pushToHub: Example = {
  id: 'push-to-hub',
  title: 'Push a model to the Hub.ipynb',
  summary: 'Weights, config and an honest model card in a Hugging Face repository',
  file
};
