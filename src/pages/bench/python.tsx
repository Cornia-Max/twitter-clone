import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowDown, ArrowUp, ChevronDown, Play, Plus, RotateCw, Square, Trash2 } from 'lucide-react';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { startCompute } from '@/modules/compute/engine';
import runtime from '@/modules/runtime/module';
import { openPython, registerPythonHost } from '@/modules/runtime/python';
import { forceBridge } from '@/modules/runtime/python/worker-link';
import web from '@/modules/web/module';
import { os } from '@/os/api';
import { Bench } from '@/os/bench';
import { CodeEditor } from '@/ui/code-editor';
import { HtmlFrame } from '@/ui/html-frame';
import { Menu } from '@/ui/menu';
import { Spinner } from '@/ui/spinner';
import type { ModuleDef } from '@/contracts/module';
import type { PythonOutput, PythonResult, PythonSession } from '@/contracts/runtime';

const MACHINES = [
  { id: 'cpu', label: 'CPU only', skuId: '', vcpus: 8, ramGb: 32 },
  { id: 'h100', label: 'H100 SXM', skuId: 'h100-sxm', vcpus: 26, ramGb: 200 },
  { id: 't4', label: 'T4', skuId: 't4', vcpus: 2, ramGb: 13 }
];

const EXAMPLES: Record<string, string[]> = {
  'Learn XOR': [
    `import torch
from torch import nn

torch.manual_seed(1)
x = torch.tensor([[0., 0.], [0., 1.], [1., 0.], [1., 1.]])
y = torch.tensor([[0.], [1.], [1.], [0.]])
net = nn.Sequential(nn.Linear(2, 8), nn.Tanh(), nn.Linear(8, 1))
optimizer = torch.optim.AdamW(net.parameters(), lr=0.05)

losses = []
for step in range(300):
    loss = nn.functional.binary_cross_entropy_with_logits(net(x), y)
    optimizer.zero_grad()
    loss.backward()
    optimizer.step()
    losses.append(loss.item())
    if step % 60 == 0:
        print(f'step {step:3d}  loss {loss.item():.4f}')
torch.sigmoid(net(x)).round().T`,
    `import matplotlib.pyplot as plt

plt.figure(figsize=(6, 3))
plt.plot(losses)
plt.yscale('log')
plt.xlabel('step')
plt.ylabel('loss')
plt.title('XOR')
plt.show()`
  ],
  'Digits classifier': [
    `%pip install -q scikit-learn`,
    `import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset
from sklearn.datasets import load_digits
from tqdm.auto import tqdm

digits = load_digits()
images = torch.tensor(digits.images, dtype=torch.float32).unsqueeze(1) / 16
labels = torch.tensor(digits.target)
order = torch.randperm(len(labels), generator=torch.Generator().manual_seed(0))
train, test = order[:1500], order[1500:]

class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv = nn.Conv2d(1, 16, 3, padding=1)
        self.norm = nn.BatchNorm2d(16)
        self.pool = nn.MaxPool2d(2)
        self.out = nn.Linear(16 * 4 * 4, 10)

    def forward(self, x):
        x = self.pool(torch.relu(self.norm(self.conv(x))))
        return self.out(x.flatten(1))

net = Net()
optimizer = torch.optim.AdamW(net.parameters(), lr=3e-3)
loader = DataLoader(TensorDataset(images[train], labels[train]), batch_size=64, shuffle=True)
rows = []
for epoch in tqdm(range(6)):
    net.train()
    total = 0
    for x, y in loader:
        loss = nn.functional.cross_entropy(net(x), y)
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        total += loss.item() * len(y)
    net.eval()
    with torch.no_grad():
        accuracy = (net(images[test]).argmax(1) == labels[test]).float().mean().item()
    rows.append({'epoch': epoch + 1, 'train loss': total / len(train), 'test accuracy': accuracy})
net`,
    `import pandas as pd

pd.DataFrame(rows).set_index('epoch').style.format({'train loss': '{:.3f}', 'test accuracy': '{:.1%}'})`
  ],
  'Tokens and tables': [
    `import pandas as pd
import tiktoken

enc = tiktoken.get_encoding('gpt2')
text = 'The quick brown fox jumps over the lazy dog.'
ids = enc.encode(text)
print(len(ids), 'tokens')
pd.DataFrame({'token': [enc.decode([i]) for i in ids], 'id': ids})`
  ],
  'nanoGPT on Shakespeare': [
    `!git clone https://github.com/karpathy/nanoGPT.git
%cd nanoGPT`,
    `!python data/shakespeare_char/prepare.py`,
    `!python train.py config/train_shakespeare_char.py --device=cpu --compile=False --eval_iters=5 --eval_interval=100 --log_interval=10 --block_size=64 --batch_size=12 --n_layer=4 --n_head=4 --n_embd=128 --max_iters=300 --lr_decay_iters=300 --dropout=0.0 --always_save_checkpoint=True`,
    `!python sample.py --out_dir=out-shakespeare-char --device=cpu --num_samples=2 --max_new_tokens=200`
  ],
  'Look around': [
    `import platform, sys, torch
print(sys.version)
print(platform.platform())
print('torch', torch.__version__, 'CUDA', torch.cuda.is_available())
!nvidia-smi`,
    `name = input('Your name: ')
print(f'Hello {name}!')`,
    `%%time
total = sum(i * i for i in range(2_000_000))
total`
  ]
};

interface Cell {
  id: number;
  code: string;
  outputs: PythonOutput[];
  count?: number;
  state: '' | 'waiting' | 'running';
}

let cellIds = 1;
const cell = (code = ''): Cell => ({ id: cellIds++, code, outputs: [], state: '' });
const FILE = '/bench.json';

function volumeOf(kind: string): string {
  return `bench_py_${kind}`;
}

/** Which machine a kernel runs on; rented the way notebook hosts do it. */
function machineFor(kind: string): string | undefined {
  const spec = MACHINES.find((m) => m.id === kind);
  const service = tryService('compute');
  if (!spec?.skuId || !service) return undefined;
  const volume = volumeOf(kind);
  const known = service.machines().find((m) => m.volume === volume && m.status === 'running');
  return (
    known ??
    service.openNotebook({
      name: `bench-${kind}`,
      provider: 'colab',
      skuId: spec.skuId,
      volume,
      ramGb: spec.ramGb,
      vcpus: spec.vcpus,
      diskGb: 120
    })
  ).id;
}

/** Later output joins what is there: text runs on, updates replace, clear empties. */
function append(outputs: PythonOutput[], next: PythonOutput): PythonOutput[] {
  if (next.kind === 'clear') return next.wait ? [...outputs, next] : [];
  const waiting = outputs.at(-1)?.kind === 'clear' ? [] : outputs;
  if (next.update && next.displayId)
    return waiting.map((o) => (o.displayId === next.displayId ? { ...next, update: undefined } : o));
  const last = waiting.at(-1);
  if (last && last.kind === next.kind && (next.kind === 'stdout' || next.kind === 'stderr'))
    return [...waiting.slice(0, -1), { ...last, text: rewrite(`${last.text ?? ''}${next.text ?? ''}`) }];
  return [
    ...waiting,
    next.kind === 'stdout' || next.kind === 'stderr' ? { ...next, text: rewrite(next.text ?? '') } : next
  ];
}
/** A carriage return starts the line over, which is how progress bars move. */
const rewrite = (text: string): string => text.replace(/\r\n/g, '\n').replace(/[^\n]*\r(?!$)/g, '');

const ANSI: Record<string, string> = {
  1: 'font-bold',
  31: 'text-red-600 dark:text-red-400',
  32: 'text-emerald-700 dark:text-emerald-400',
  33: 'text-amber-700 dark:text-amber-300',
  34: 'text-blue-700 dark:text-blue-400',
  35: 'text-fuchsia-700 dark:text-fuchsia-400',
  36: 'text-cyan-700 dark:text-cyan-400'
};
/** Text and the classes its colours stand for. */
function colored(text: string): { text: string; className?: string }[] {
  let classes: string[] = [];
  const spans: { text: string; className?: string }[] = [];
  text.split(/\x1b\[([\d;]*)m/).forEach((part, i) => {
    if (i % 2)
      for (const code of (part || '0').split(';')) {
        if (code === '0' || code === '') classes = [];
        else if (code === '39') classes = classes.filter((c) => !c.startsWith('text-'));
        else if (ANSI[code]) classes = [...classes.filter((c) => c !== ANSI[code]), ANSI[code]];
      }
    else if (part)
      spans.push({
        text: part.replace(/\x1b\[[\d;?]*[A-Za-z]/g, ''),
        className: classes.join(' ') || undefined
      });
  });
  return spans;
}

const tableCss = (
  dark: boolean
): string => `body{margin:0;font:13px/1.5 system-ui,sans-serif;color:${dark ? '#f5f5f5' : '#171717'};background:transparent}
table{border-collapse:collapse;border:0}th,td{padding:4px 10px;text-align:right;border:0;white-space:nowrap}
thead{border-bottom:1px solid #8886}tbody tr:nth-child(odd){background:#8881}`;

function Output({ output }: { output: PythonOutput }): React.JSX.Element | null {
  const { kind, data = {}, text = '' } = output;
  const dark = os.use((s) => s.theme) === 'dark';
  if (kind === 'clear') return null;
  if (data['image/png'])
    return (
      <img
        src={`data:image/png;base64,${data['image/png']}`}
        alt={text || 'Figure'}
        className='max-w-full self-start rounded bg-white'
      />
    );
  if (data['text/html'])
    return (
      <HtmlFrame
        title='Output'
        autoHeight
        html={data['text/html']}
        css={tableCss(dark)}
        className='w-full max-w-full'
      />
    );
  if (!text) return null;
  return (
    <pre
      className={cn(
        'overflow-x-auto whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[1.5]',
        kind === 'stderr' && 'rounded bg-red-500/8 px-2 py-1',
        kind === 'error' && 'rounded border-l-2 border-red-500 bg-red-500/8 px-3 py-2'
      )}
    >
      {colored(text).map((span, i) => (
        <span key={i} className={span.className}>
          {span.text}
        </span>
      ))}
    </pre>
  );
}

function Tool({
  label,
  onClick,
  children,
  disabled
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className='grid h-9 w-9 shrink-0 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-500/12 disabled:opacity-35 dark:text-neutral-300'
    >
      {children}
    </button>
  );
}

const STATUS = {
  loading: ['Starting', 'bg-amber-500'],
  idle: ['Ready', 'bg-emerald-500'],
  busy: ['Running', 'bg-sky-500'],
  dead: ['Stopped', 'bg-red-500']
} as const;

function Notebook(): React.JSX.Element {
  const [kind, setKind] = useState('cpu');
  const [cells, setCells] = useState<Cell[]>();
  const [question, setQuestion] = useState<{
    cell: number;
    prompt: string;
    secret?: boolean;
    answer: (line: string) => void;
  }>();
  const session = useRef<PythonSession>(undefined);
  const [state, setState] = useState<Pick<PythonSession, 'status' | 'progress'>>({
    status: 'loading',
    progress: ''
  });
  const change = (id: number, patch: (c: Cell) => Partial<Cell>): void =>
    setCells((list) => list?.map((c) => (c.id === id ? { ...c, ...patch(c) } : c)));

  useEffect(() => {
    let alive = true;
    void vfs.readText(volumeOf(kind), FILE).then(
      (text) =>
        alive && setCells((JSON.parse(text) as Cell[]).map((c) => ({ ...c, id: cellIds++, state: '' }))),
      () => alive && setCells(EXAMPLES['Learn XOR'].map(cell))
    );
    const python = openPython({ machineId: machineFor(kind), volume: volumeOf(kind), cwd: '/' });
    session.current = python;
    const show = (): void => setState({ status: python.status, progress: python.progress });
    show();
    const off = python.subscribe(show);
    return () => {
      alive = false;
      setCells(undefined);
      off();
      python.dispose();
    };
  }, [kind]);

  useEffect(() => {
    if (!cells) return;
    const timer = setTimeout(() => void vfs.write(volumeOf(kind), FILE, JSON.stringify(cells)), 600);
    return () => clearTimeout(timer);
  }, [cells, kind]);

  const run = async ({ id, code }: Cell): Promise<PythonResult | undefined> => {
    const python = session.current;
    if (!python || !code.trim()) return undefined;
    change(id, () => ({ outputs: [], state: 'waiting' }));
    const result = await python.exec(code, {
      onOutput: (o) => change(id, (c) => ({ outputs: append(c.outputs, o), state: 'running' })),
      readLine: (prompt, options) =>
        new Promise((answer) => setQuestion({ cell: id, prompt, secret: options?.secret, answer }))
    });
    setQuestion((q) => (q?.cell === id ? undefined : q));
    change(id, () => ({ state: '', count: result.executionCount }));
    return result;
  };
  const runAll = async (list = cells ?? []): Promise<void> => {
    for (const c of list) {
      const result = await run(c);
      if (result && !result.ok) return;
    }
  };
  const load = (name: string): void => {
    const fresh = EXAMPLES[name].map(cell);
    setCells(fresh);
    void runAll(fresh);
  };
  const move = (index: number, by: number): void =>
    setCells((list) => {
      const copy = [...(list ?? [])];
      const [taken] = copy.splice(index, 1);
      copy.splice(index + by, 0, taken);
      return copy;
    });

  const [label, dot] = STATUS[state.status];
  return (
    <div className='@container flex h-full flex-col bg-white font-sans text-neutral-900 dark:bg-[#131316] dark:text-neutral-100'>
      <header className='flex shrink-0 flex-wrap items-center gap-1 border-b border-neutral-500/20 px-3 py-1.5'>
        <h1 className='mr-1 hidden text-[15px] font-semibold @lg:block'>Python</h1>
        <Menu
          items={MACHINES.map((m) => ({
            label: m.label,
            onSelect: () => setKind(m.id),
            checked: m.id === kind
          }))}
          trigger={
            <button
              type='button'
              className='flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] hover:bg-neutral-500/12'
            >
              {MACHINES.find((m) => m.id === kind)?.label}
              <ChevronDown size={14} />
            </button>
          }
        />
        <Menu
          items={Object.keys(EXAMPLES).map((name) => ({ label: name, onSelect: () => load(name) }))}
          trigger={
            <button
              type='button'
              className='flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] hover:bg-neutral-500/12'
            >
              Examples
              <ChevronDown size={14} />
            </button>
          }
        />
        <span className='flex-1' />
        <Tool label='Run all' onClick={() => void runAll()} disabled={state.status === 'busy'}>
          <Play size={17} />
        </Tool>
        <Tool
          label='Interrupt'
          onClick={() => session.current?.interrupt()}
          disabled={state.status !== 'busy'}
        >
          <Square size={15} />
        </Tool>
        <Tool label='Restart' onClick={() => void session.current?.restart()}>
          <RotateCw size={16} />
        </Tool>
        <p className='flex h-9 items-center gap-2 pl-1 text-[13px]' role='status'>
          {state.progress && state.status !== 'dead' ? (
            <Spinner size={13} />
          ) : (
            <span className={cn('h-2 w-2 rounded-full', dot)} />
          )}
          <span className='max-w-[96px] truncate @xl:max-w-[220px]'>{state.progress || label}</span>
        </p>
      </header>
      <main className='min-h-0 flex-1 overflow-y-auto px-2 py-3 @3xl:px-8'>
        <div className='mx-auto flex max-w-[960px] flex-col gap-3'>
          {cells?.map((c, index) => (
            <section key={c.id} className='group' data-cell={index}>
              <div className='flex gap-2'>
                <div className='w-9 shrink-0 text-center'>
                  <button
                    type='button'
                    aria-label='Run cell'
                    onClick={() => void run(c)}
                    className='grid h-9 w-9 place-items-center rounded-full text-neutral-500 hover:bg-neutral-500/12'
                  >
                    {c.state ? <Spinner size={15} /> : <Play size={15} />}
                  </button>
                  {c.count !== undefined && (
                    <span className='font-mono text-[11px] text-neutral-500'>[{c.count}]</span>
                  )}
                </div>
                <div className='min-w-0 flex-1 overflow-hidden rounded-lg border border-neutral-500/25 focus-within:border-sky-500'>
                  <CodeEditor
                    value={c.code}
                    language='python'
                    height='auto'
                    lineNumbers={false}
                    fontSize={13}
                    label={`Cell ${index + 1}`}
                    onChange={(code) => change(c.id, () => ({ code }))}
                    onRun={(code) => void run({ ...c, code })}
                  />
                </div>
              </div>
              <div className='flex gap-2'>
                <span className='w-9 shrink-0' />
                <div className='flex min-w-0 flex-1 flex-col gap-2 pt-2' data-output>
                  {c.outputs.map((o, i) => (
                    <Output key={o.displayId ?? i} output={o} />
                  ))}
                  {question?.cell === c.id && (
                    <form
                      className='flex items-center gap-2 font-mono text-[12.5px]'
                      onSubmit={(e) => {
                        e.preventDefault();
                        const line = new FormData(e.currentTarget).get('line') as string;
                        const shown = question.secret ? '·'.repeat(line.length) : line;
                        change(c.id, (now) => ({
                          outputs: append(now.outputs, {
                            kind: 'stdout',
                            text: `${question.prompt}${shown}\n`
                          })
                        }));
                        setQuestion(undefined);
                        question.answer(line);
                      }}
                    >
                      <label htmlFor={`line-${c.id}`}>{question.prompt}</label>
                      <input
                        id={`line-${c.id}`}
                        name='line'
                        autoFocus
                        autoComplete='off'
                        type={question.secret ? 'password' : 'text'}
                        className='min-w-0 flex-1 rounded border border-neutral-500/40 bg-transparent px-2 py-1 outline-none focus:border-sky-500'
                      />
                    </form>
                  )}
                  <div className='flex opacity-60 @3xl:opacity-0 @3xl:group-hover:opacity-100 @3xl:group-focus-within:opacity-100'>
                    <Tool label='Move up' onClick={() => move(index, -1)} disabled={!index}>
                      <ArrowUp size={14} />
                    </Tool>
                    <Tool
                      label='Move down'
                      onClick={() => move(index, 1)}
                      disabled={index === cells.length - 1}
                    >
                      <ArrowDown size={14} />
                    </Tool>
                    <Tool
                      label='Add cell below'
                      onClick={() =>
                        setCells([...cells.slice(0, index + 1), cell(), ...cells.slice(index + 1)])
                      }
                    >
                      <Plus size={15} />
                    </Tool>
                    <Tool
                      label='Delete cell'
                      onClick={() => setCells(cells.length > 1 ? cells.filter((o) => o !== c) : [cell()])}
                    >
                      <Trash2 size={14} />
                    </Tool>
                  </div>
                </div>
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}

const compute: ModuleDef = { id: 'compute', start: startCompute };
const app: ModuleDef = {
  id: 'python-bench',
  apps: [
    {
      id: 'python',
      name: 'Python',
      brand: 'python',
      component: Notebook
    }
  ]
};

export default function PythonBench(): React.JSX.Element {
  useEffect(() => {
    if (new URLSearchParams(location.search).get('bridge') === 'service-worker')
      forceBridge('service-worker');
    Object.assign(window, { __python: { openPython, registerPythonHost, machineFor, volumeOf } });
  }, []);
  return <Bench modules={[web, compute, runtime, app]} />;
}
