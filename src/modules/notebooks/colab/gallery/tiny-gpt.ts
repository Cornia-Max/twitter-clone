import { makeNotebook } from './make';
import type { Example } from './make';

const file = (): ReturnType<typeof makeNotebook> =>
  makeNotebook(
    'gpt',
    [
      [
        'text',
        `
# Train a tiny GPT from scratch

A complete character-level language model in about a hundred lines: data, tokenizer, transformer, training loop, sampling. Nothing is hidden in a library, so you can change every part and see what happens.

It is small on purpose. It learns to spell and to imitate the shape of the text, not to know anything.
`
      ],
      [
        'code',
        `
import math, time, urllib.request
import torch
import torch.nn as nn
import torch.nn.functional as F

torch.manual_seed(1337)
device = 'cuda' if torch.cuda.is_available() else 'cpu'
print('torch', torch.__version__, 'on', device)
`
      ],
      [
        'text',
        `
## 1. Data

Tiny Shakespeare: 1.1 MB of plays in one text file. We use the first part of it to keep the epochs short. Any other text works too: upload one under **Files** and change \`text\`.
`
      ],
      [
        'code',
        `
url = 'https://raw.githubusercontent.com/karpathy/char-rnn/master/data/tinyshakespeare/input.txt'
text = urllib.request.urlopen(url).read().decode()[:120_000]

print(f'{len(text):,} characters')
print(text[:200])
`
      ],
      [
        'text',
        `
## 2. Tokenizer

One token per character. The model only ever sees the numbers.
`
      ],
      [
        'code',
        `
chars = sorted(set(text))
vocab_size = len(chars)
to_id = {c: i for i, c in enumerate(chars)}
encode = lambda s: [to_id[c] for c in s]
decode = lambda ids: ''.join(chars[i] for i in ids)

data = torch.tensor(encode(text), dtype=torch.long)
split = int(0.9 * len(data))
train_data, val_data = data[:split], data[split:]
print(vocab_size, 'characters:', repr(''.join(chars)))
print(encode('hello'), '->', decode(encode('hello')))
`
      ],
      [
        'code',
        `
block_size = 32   # how many characters the model looks back
batch_size = 16

def get_batch(source):
    starts = torch.randint(len(source) - block_size - 1, (batch_size,)).tolist()
    x = torch.stack([source[i:i + block_size] for i in starts])
    y = torch.stack([source[i + 1:i + block_size + 1] for i in starts])
    return x.to(device), y.to(device)

x, y = get_batch(train_data)
print('input ', repr(decode(x[0].tolist())))
print('target', repr(decode(y[0].tolist())))
`
      ],
      [
        'text',
        `
## 3. The model

Every block lets each position look at the ones before it (attention) and then think about what it found (MLP). Both add their result to the stream that runs through the network.
`
      ],
      [
        'code',
        `
n_embd, n_head, n_layer, dropout = 64, 4, 2, 0.0

class SelfAttention(nn.Module):
    def __init__(self):
        super().__init__()
        self.qkv = nn.Linear(n_embd, 3 * n_embd, bias=False)
        self.proj = nn.Linear(n_embd, n_embd)
        self.register_buffer('mask', torch.tril(torch.ones(block_size, block_size)))

    def forward(self, x):
        B, T, C = x.shape
        q, k, v = self.qkv(x).split(n_embd, dim=2)
        q, k, v = (t.view(B, T, n_head, C // n_head).transpose(1, 2) for t in (q, k, v))
        scores = (q @ k.transpose(-2, -1)) / math.sqrt(k.size(-1))
        scores = scores.masked_fill(self.mask[:T, :T] == 0, float('-inf'))
        out = F.softmax(scores, dim=-1) @ v
        return self.proj(out.transpose(1, 2).contiguous().view(B, T, C))

class Block(nn.Module):
    def __init__(self):
        super().__init__()
        self.ln1, self.attn = nn.LayerNorm(n_embd), SelfAttention()
        self.ln2 = nn.LayerNorm(n_embd)
        self.mlp = nn.Sequential(nn.Linear(n_embd, 4 * n_embd), nn.GELU(), nn.Linear(4 * n_embd, n_embd))

    def forward(self, x):
        x = x + self.attn(self.ln1(x))
        return x + self.mlp(self.ln2(x))

class TinyGPT(nn.Module):
    def __init__(self):
        super().__init__()
        self.tokens = nn.Embedding(vocab_size, n_embd)
        self.positions = nn.Embedding(block_size, n_embd)
        self.blocks = nn.Sequential(*[Block() for _ in range(n_layer)])
        self.ln = nn.LayerNorm(n_embd)
        self.head = nn.Linear(n_embd, vocab_size)

    def forward(self, ids, targets=None):
        x = self.tokens(ids) + self.positions(torch.arange(ids.size(1), device=ids.device))
        logits = self.head(self.ln(self.blocks(x)))
        if targets is None:
            return logits, None
        return logits, F.cross_entropy(logits.view(-1, vocab_size), targets.view(-1))

    @torch.no_grad()
    def generate(self, ids, count, temperature=0.8):
        for _ in range(count):
            logits, _ = self(ids[:, -block_size:])
            probs = F.softmax(logits[:, -1, :] / temperature, dim=-1)
            ids = torch.cat([ids, torch.multinomial(probs, 1)], dim=1)
        return ids

model = TinyGPT().to(device)
print(f'{sum(p.numel() for p in model.parameters()):,} parameters')
print(f'a model that guesses evenly has loss {math.log(vocab_size):.2f}')
`
      ],
      [
        'text',
        `
## 4. Train

Watch both numbers. When \`train\` keeps falling and \`val\` starts to rise, the model has begun to memorise. The cell can be stopped at any time and run again: it goes on where it was.
`
      ],
      [
        'code',
        `
optimizer = torch.optim.AdamW(model.parameters(), lr=3e-3)
history = []

@torch.no_grad()
def measure(source, batches=8):
    model.eval()
    loss = sum(model(*get_batch(source))[1].item() for _ in range(batches)) / batches
    model.train()
    return loss
`
      ],
      [
        'code',
        `
steps = 300
started = time.time()

for step in range(1, steps + 1):
    _, loss = model(*get_batch(train_data))
    optimizer.zero_grad()
    loss.backward()
    optimizer.step()
    print(f'\\rstep {step}/{steps}  loss {loss.item():.3f}  {time.time() - started:.0f}s', end='')
    if step % 50 == 0:
        history.append((step, measure(train_data), measure(val_data)))
        print(f'\\rstep {step:4d}  train {history[-1][1]:.3f}  val {history[-1][2]:.3f}        ')
`
      ],
      [
        'code',
        `
import matplotlib.pyplot as plt

done, train, val = zip(*history)
plt.figure(figsize=(6, 3.2))
plt.plot(done, train, label='train')
plt.plot(done, val, label='val')
plt.xlabel('step'); plt.ylabel('loss'); plt.legend(); plt.grid(alpha=.3)
plt.show()
`
      ],
      ['text', '## 5. Sample\n\nHigher temperature means braver and more often wrong.'],
      [
        'code',
        `
start = torch.tensor([encode('\\n')], device=device)
print(decode(model.generate(start, 300)[0].tolist()))
`
      ],
      [
        'text',
        `
## 6. Keep it

\`/content\` disappears with the runtime. Save to Drive to keep the weights.
`
      ],
      [
        'code',
        `
torch.save({'model': model.state_dict(), 'chars': chars}, 'tiny-gpt.pt')
!ls -lh tiny-gpt.pt

# from google.colab import drive
# drive.mount('/content/drive')
# !cp tiny-gpt.pt "/content/drive/MyDrive/"
`
      ],
      [
        'text',
        `
**Things to try:** more \`steps\`; \`n_layer = 4\`; a longer \`block_size\`; \`lr=3e-2\` to see training fall apart; your own text file. The next notebook, [Evaluate a model](/notebooks/evaluate.ipynb), measures whether a change really helped.
`
      ]
    ],
    'T4'
  );

export const tinyGpt: Example = {
  id: 'tiny-gpt',
  title: 'Train a tiny GPT from scratch.ipynb',
  summary: 'Tokenizer, transformer, training loop and sampling in plain PyTorch',
  file
};
