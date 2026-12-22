import { makeNotebook } from './make';
import type { Example } from './make';

const file = (): ReturnType<typeof makeNotebook> =>
  makeNotebook('lora', [
    [
      'text',
      `
# Fine-tune with LoRA

LoRA leaves the weights of a trained model alone and learns a small correction next to them. For a weight matrix \`W\` it adds \`B @ A\`, where \`A\` and \`B\` are thin. You train and store a few percent of the numbers.

This notebook writes LoRA by hand on a small network so that every step can be checked. \`peft\` does the same thing to large models; the last section shows how.
`
    ],
    [
      'code',
      `
import copy, math
import torch
import torch.nn as nn
import torch.nn.functional as F

torch.manual_seed(0)
print('torch', torch.__version__)
`
    ],
    [
      'text',
      `
## 1. A model that knows one thing

The base task: tell in which of four rotated bands a point lies. Then the bands move, and the model has to adapt.
`
    ],
    [
      'code',
      `
def make_data(count, shift):
    points = torch.rand(count, 2) * 2 - 1
    angle = torch.atan2(points[:, 1], points[:, 0]) + shift
    labels = ((angle / (math.pi / 2)).floor() % 4).long()
    return points, labels

class Net(nn.Module):
    def __init__(self, width=96):
        super().__init__()
        self.fc1, self.fc2, self.out = nn.Linear(2, width), nn.Linear(width, width), nn.Linear(width, 4)

    def forward(self, x):
        return self.out(F.gelu(self.fc2(F.gelu(self.fc1(x)))))

def accuracy(model, points, labels):
    with torch.no_grad():
        return (model(points).argmax(-1) == labels).float().mean().item()

def train(model, points, labels, steps, lr):
    chosen = [p for p in model.parameters() if p.requires_grad]
    optimizer = torch.optim.AdamW(chosen, lr=lr)
    for step in range(1, steps + 1):
        pick = torch.randint(len(points), (128,))
        loss = F.cross_entropy(model(points[pick]), labels[pick])
        optimizer.zero_grad(); loss.backward(); optimizer.step()
        if step % (steps // 4) == 0:
            print(f'step {step:4d}  loss {loss.item():.3f}')

base = Net()
x_old, y_old = make_data(4000, shift=0.0)
train(base, x_old, y_old, steps=400, lr=5e-3)
print(f'base model on its own task: {accuracy(base, *make_data(2000, 0.0)):.1%}')
`
    ],
    ['text', '## 2. The task changes'],
    [
      'code',
      `
shift = 0.7
x_new, y_new = make_data(600, shift)
x_test, y_test = make_data(2000, shift)
print(f'base model on the new task: {accuracy(base, x_test, y_test):.1%}')
`
    ],
    [
      'text',
      `
## 3. LoRA in twelve lines

\`B\` starts at zero, so the model begins exactly where the base model was. \`alpha / rank\` scales the correction.
`
    ],
    [
      'code',
      `
class LoRALinear(nn.Module):
    def __init__(self, layer, rank=4, alpha=8):
        super().__init__()
        self.layer = layer
        for p in self.layer.parameters():
            p.requires_grad = False
        self.A = nn.Parameter(torch.randn(rank, layer.in_features) / math.sqrt(rank))
        self.B = nn.Parameter(torch.zeros(layer.out_features, rank))
        self.scale = alpha / rank

    def forward(self, x):
        return self.layer(x) + (x @ self.A.T @ self.B.T) * self.scale

tuned = copy.deepcopy(base)
tuned.fc1 = LoRALinear(tuned.fc1)
tuned.fc2 = LoRALinear(tuned.fc2)
tuned.out = LoRALinear(tuned.out)

total = sum(p.numel() for p in tuned.parameters())
learnt = sum(p.numel() for p in tuned.parameters() if p.requires_grad)
print(f'{learnt:,} of {total:,} parameters are trained ({learnt / total:.1%})')
`
    ],
    [
      'code',
      `
train(tuned, x_new, y_new, steps=400, lr=1e-2)
print(f'with LoRA on the new task: {accuracy(tuned, x_test, y_test):.1%}')
`
    ],
    [
      'text',
      `
## 4. Compare with the alternatives

Is it better than training everything on the same 600 examples, or than starting from nothing?
`
    ],
    [
      'code',
      `
full = copy.deepcopy(base)
print('fine-tune all weights'); train(full, x_new, y_new, steps=400, lr=2e-3)
scratch = Net()
print('from scratch'); train(scratch, x_new, y_new, steps=400, lr=5e-3)

import pandas as pd
pd.DataFrame(
    [[name, accuracy(m, x_test, y_test), accuracy(m, *make_data(2000, 0.0))]
     for name, m in [('base', base), ('LoRA', tuned), ('all weights', full), ('from scratch', scratch)]],
    columns=['model', 'new task', 'old task'],
).style.format({'new task': '{:.1%}', 'old task': '{:.1%}'}).hide(axis='index')
`
    ],
    [
      'text',
      `
## 5. Merge

For serving, the correction can be added into the weights. The result is an ordinary layer and gives the same answers.
`
    ],
    [
      'code',
      `
def merge(module):
    layer = copy.deepcopy(module.layer)
    with torch.no_grad():
        layer.weight += module.scale * (module.B @ module.A)
    return layer

merged = copy.deepcopy(tuned)
for name in ['fc1', 'fc2', 'out']:
    setattr(merged, name, merge(getattr(merged, name)))
print('largest difference:', (merged(x_test) - tuned(x_test)).abs().max().item())

adapter = {k: v for k, v in tuned.state_dict().items() if k.endswith(('.A', '.B'))}
torch.save(adapter, 'adapter.pt')
torch.save(merged.state_dict(), 'merged.pt')
!ls -l *.pt
`
    ],
    [
      'text',
      `
## 6. On a language model

With \`peft\` the same idea is a few lines. This needs a GPU with enough memory and the weights of a base model, so it is here to read and to take with you:

\`\`\`python
from peft import LoraConfig, get_peft_model

config = LoraConfig(r=16, lora_alpha=32, target_modules=['q_proj', 'v_proj'], task_type='CAUSAL_LM')
model = get_peft_model(base_model, config)
model.print_trainable_parameters()
\`\`\`

**Things to try:** \`rank=1\` and \`rank=32\`; LoRA on one layer only; a \`shift\` of 3.0, where the old knowledge does not help any more.
`
    ]
  ]);

export const lora: Example = {
  id: 'lora',
  title: 'Fine-tune with LoRA.ipynb',
  summary: 'LoRA written by hand, compared with full fine-tuning, then merged',
  file
};
