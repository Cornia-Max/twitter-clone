import { useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { Copy, Ellipsis, Flag, Pencil, Smile, Trash2 } from 'lucide-react';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { Bench } from '@/os/bench';
import { openAccount } from '@/world/money';
import { toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { BRANDS } from '@/ui/brands';
import { BarChart, Donut, LineChart, Sparkline } from '@/ui/charts';
import { CodeBlock } from '@/ui/code-block';
import { CodeEditor, languageOf } from '@/ui/code-editor';
import { Dialog } from '@/ui/dialog';
import { EmojiPicker } from '@/ui/emoji-picker';
import { pickFiles } from '@/ui/file-picker';
import { bytes, compact, duration, plural, RelativeTime, timeAgo } from '@/ui/format';
import { useLongPress, useSwipe } from '@/ui/gestures';
import { HtmlFrame } from '@/ui/html-frame';
import { Markdown } from '@/ui/markdown';
import { Media } from '@/ui/media';
import { ContextMenu, Menu } from '@/ui/menu';
import { CardForm, PayWith } from '@/ui/pay-with';
import { SafeSvg } from '@/ui/safe-svg';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import type { ReactNode } from 'react';
import type { ModuleDef, SurfaceProps } from '@/contracts/module';
import type { MediaItem } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { CodeDiagnostic } from '@/ui/code-editor';
import type { PickedFile } from '@/ui/file-picker';
import type { CardFormHandle } from '@/ui/pay-with';

const README = `---
license: apache-2.0
tags: [text-generation]
---
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='220'%20height='40'%3E%3Ctext%20y='28'%20font-size='26'%20fill='white'%20font-family='sans-serif'%3EDark%20logo%3C/text%3E%3C/svg%3E">
    <img alt="Logo" width="220" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='40'%3E%3Ctext y='28' font-size='26' font-family='sans-serif'%3ELight logo%3C/text%3E%3C/svg%3E">
  </picture>
</p>

# tiny-lm 1.2B :rocket:

A **small** model with _big_ ideas, ~~huge~~ fine-tuned with [TRL](https://github.com/huggingface/trl). Jump to [usage](#usage) or read the [license](LICENSE).

> [!WARNING]
> Not for medical advice.

| Benchmark | Score | Δ |
| :-- | --: | :-: |
| MMLU | 61.2 | +1.4 |
| GSM8K | 48.9 | \`-0.3\` |

- [x] Pre-training
- [ ] RLHF
  - nested item with <kbd>Ctrl</kbd>+<kbd>K</kbd>

## Usage

\`\`\`python
from transformers import pipeline

# Load once, reuse
pipe = pipeline("text-generation", model="alex/tiny-lm", device=0)
print(pipe("Hello, I am", max_new_tokens=32)[0]["generated_text"])
\`\`\`

Loss is $\\mathcal{L} = -\\sum_i y_i \\log p_i$ and costs $5 to $10 to reproduce.[^1]

<details><summary>Hyper-parameters</summary>

1. lr: 2e-4
2. warm-up: 100 steps

</details>

<script>alert(1)</script><img src=x onerror="alert(2)"><iframe src="https://example.com"></iframe><a href="javascript:alert(3)">bad link</a>

[^1]: On a single RTX 4090.
`;

const PYTHON = `import torch
from dataclasses import dataclass
from peft import LoraConfig, get_peft_model


@dataclass
class Args:
    lr: float = 2e-4
    epochs: int = 3
    name: str = "tiny-lm"


def train(args: Args, model, loader):
    """One pass over the data."""
    optim = torch.optim.AdamW(model.parameters(), lr=args.lr)
    for step, batch in enumerate(loader):
        loss = model(**batch).loss
        loss.backward()
        optim.step()
        if step % 10 == 0:
            print(f"step {step}: loss={loss.item():.4f}")  # noqa
    return model
`;
const DIAGNOSTICS: CodeDiagnostic[] = [
  {
    line: 3,
    column: 18,
    message: '"LoraConfig" is imported but unused',
    severity: 'warning',
    source: 'ruff'
  },
  { line: 17, column: 9, message: 'Undefined name "loss"', severity: 'error', source: 'ruff' }
];

const SVG = `Here you go:
\`\`\`svg
<svg viewBox="0 0 120 80"><script>alert(1)</script><defs><linearGradient id="g"><stop stop-color="#f80"/><stop offset="1" stop-color="#e0f"/></linearGradient></defs>
<rect width="120" height="80" rx="10" fill="url(#g)"/><circle cx="60" cy="40" r="22" fill="#fff" opacity=".9"><animate attributeName="r" values="18;24;18" dur="2s" repeatCount="indefinite"/></circle>
<image href="https://example.com/track.png" width="1" height="1"/></svg>
\`\`\``;

const MAIL = `<style>body{font-family:sans-serif;margin:16px}</style><h2>Your invoice is ready</h2><p>Hi Alex, pay it <a href="https://example.com/invoice">here</a>.</p><script>document.body.innerHTML='script ran'</script><p style="height:60px;background:#eef">Block</p>`;

function wave(n: number, from: number, step: number, seed: number): { x: number; y: number }[] {
  return Array.from({ length: n }, (_, i) => ({
    x: from + i * step,
    y: 4.2 * Math.exp(-i / (n / 4)) + 0.35 + Math.sin(i * 12.9898 * seed) * 0.12 * Math.exp(-i / n)
  }));
}

function Section({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section className='mb-10'>
      <h2 className='mb-3 text-xs font-semibold tracking-wide uppercase opacity-55'>{title}</h2>
      {children}
    </section>
  );
}
const button = 'rounded-md border border-neutral-500/40 px-3 py-1.5 text-sm hover:bg-current/8';

function Basics(): React.JSX.Element {
  const [dialog, setDialog] = useState<'center' | 'sheet' | 'right' | 'full' | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [picked, setPicked] = useState('');
  const [swiped, setSwiped] = useState('');
  const press = useLongPress(setMenuAt);
  const swipe = useSwipe({ onLeft: () => setSwiped('left'), onRight: () => setSwiped('right') });
  const now = clock.now();
  const items = [
    { label: 'Edit', icon: <Pencil size={16} />, onSelect: () => toast('Edit') },
    { label: 'Copy link', icon: <Copy size={16} />, hint: 'Ctrl C', onSelect: () => toast('Copied') },
    { label: 'Report', icon: <Flag size={16} />, disabled: true, onSelect: () => undefined },
    'divider' as const,
    { label: 'Delete', icon: <Trash2 size={16} />, danger: true, onSelect: () => toast('Deleted') }
  ];
  return (
    <>
      <Section title='Dialog, menu, emoji'>
        <div className='flex flex-wrap items-center gap-2'>
          {(['center', 'sheet', 'right', 'full'] as const).map((p) => (
            <button key={p} className={button} onClick={() => setDialog(p)}>
              Dialog {p}
            </button>
          ))}
          <Menu
            label='Post options'
            trigger={
              <button className={button} aria-label='More'>
                <Ellipsis size={18} />
              </button>
            }
            items={items}
          />
          <EmojiPicker
            onPick={setPicked}
            side='bottom'
            trigger={
              <button className={button} aria-label='Emoji'>
                <Smile size={18} />
              </button>
            }
          />
          <span data-testid='picked'>{picked}</span>
        </div>
        <div {...press} className='mt-3 rounded-md bg-current/6 p-3 text-sm select-none'>
          Hold or right-click here
        </div>
        <div {...swipe} className='mt-3 rounded-md bg-current/6 p-3 text-sm select-none'>
          Swipe here {swiped && `(${swiped})`}
        </div>
        <ContextMenu at={menuAt} onClose={() => setMenuAt(null)} items={items} />
        <Dialog
          open={dialog !== null}
          onClose={() => setDialog(null)}
          label='Discard changes?'
          placement={dialog === 'full' || !dialog ? 'center' : dialog}
          fullScreenOnNarrow={dialog === 'full'}
          className={cn(
            'bg-white p-6 text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100',
            dialog === 'sheet' ? 'w-full rounded-t-2xl' : dialog === 'right' ? 'w-72' : 'w-80 rounded-2xl'
          )}
        >
          <h3 className='text-lg font-semibold'>Discard changes?</h3>
          <p className='mt-1 mb-4 text-sm opacity-70'>This cannot be undone.</p>
          <input className='mb-4 w-full rounded border border-neutral-500/40 bg-transparent px-2 py-1' />
          <Menu trigger={<button className={button}>Nested menu</button>} items={items} align='start' />
          <button className={cn(button, 'ml-2')} onClick={() => setDialog(null)}>
            Cancel
          </button>
        </Dialog>
      </Section>
      <Section title='Format'>
        <p className='text-sm leading-7'>
          <RelativeTime at={now - 5 * SECOND} /> · {timeAgo(now - 5 * MINUTE)} · {timeAgo(now - 3 * DAY)} ·{' '}
          {timeAgo(now - 3 * DAY, { style: 'long' })} · {timeAgo(now - DAY, { style: 'chat' })} ·{' '}
          {compact(1234)} · {compact(999_999)} · {bytes(4_270_000_000)} · {duration(2.5 * HOUR)} ·{' '}
          {duration(83_000, 'clock')} · {plural(2, 'reply', 'replies')}
        </p>
      </Section>
      <Section title='Spinner'>
        <div className='flex items-center gap-5'>
          <Spinner />
          <Spinner variant='arc' />
          <Spinner variant='android' size={36} color='#0b57d0' />
          <Spinner size={16} />
        </div>
      </Section>
      <Section title='People'>
        <div className='flex items-center gap-3'>
          <Avatar name='Priya Nair' />
          <Avatar name='Acme' square />
          <span className='text-sm'>
            OpenAI <SimMark provenance='simulated' />
          </span>
        </div>
      </Section>
      <Section title='Brands'>
        <div className='flex flex-wrap gap-2'>
          {Object.keys(BRANDS).map((brand) => (
            <BrandLogo key={brand} brand={brand} size={44} variant='tile' />
          ))}
        </div>
      </Section>
    </>
  );
}

function Charts(): React.JSX.Element {
  const data = useMemo(() => {
    const start = clock.now() - 2 * DAY;
    return {
      loss: [
        { name: 'train/loss', points: wave(2000, 0, 5, 1) },
        { name: 'eval/loss', points: wave(20, 0, 500, 3).map((p) => ({ ...p, y: p.y + 0.18 })) }
      ],
      traffic: [
        {
          name: 'Requests',
          points: Array.from({ length: 193 }, (_, i) => ({
            x: start + i * 15 * MINUTE,
            y:
              i > 90 && i < 100
                ? null
                : Math.round(9000 + 7000 * Math.sin((i / 96) * 2 * Math.PI) + (i % 7) * 260)
          }))
        }
      ],
      revenue: [
        {
          name: 'Pro',
          points: Array.from({ length: 12 }, (_, i) => ({
            x: new Date(2026, i, 1).getTime(),
            y: 1200 + i * 340
          }))
        },
        {
          name: 'API',
          points: Array.from({ length: 12 }, (_, i) => ({
            x: new Date(2026, i, 1).getTime(),
            y: 400 + i * i * 38
          }))
        },
        {
          name: 'Refunds',
          points: Array.from({ length: 12 }, (_, i) => ({
            x: new Date(2026, i, 1).getTime(),
            y: -90 - (i % 4) * 120
          }))
        }
      ]
    };
  }, []);
  return (
    <>
      <Section title='Training loss, 2,000 steps'>
        <LineChart series={data.loss} xLabel='Step' label='Loss' />
      </Section>
      <Section title='Requests, with an outage'>
        <LineChart
          series={data.traffic}
          area
          curve='smooth'
          height={200}
          referenceLines={[{ y: 15000, label: 'Limit' }]}
        />
      </Section>
      <Section title='Parameters by year, log scale'>
        <LineChart
          yLog
          height={220}
          yLabel='Parameters'
          series={[
            {
              name: 'Parameters',
              points: [
                [2018, 1.1e8],
                [2019, 1.5e9],
                [2020, 1.75e11],
                [2022, 5.4e11]
              ].map(([year, y]) => ({ x: new Date(year, 5, 1).getTime(), y }))
            }
          ]}
        />
      </Section>
      <Section title='Revenue'>
        <BarChart series={data.revenue} stacked formatY={(y) => `$${compact(y)}`} label='Revenue' />
      </Section>
      <Section title='Grouped'>
        <BarChart
          series={[
            {
              name: 'Ours',
              points: ['MMLU', 'GSM8K', 'HumanEval', 'MATH'].map((x, i) => ({ x, y: [61, 48, 39, 22][i] }))
            },
            {
              name: 'Llama 3.2 1B',
              points: ['MMLU', 'GSM8K', 'HumanEval', 'MATH'].map((x, i) => ({ x, y: [49, 44, 36, 19][i] }))
            }
          ]}
          height={200}
        />
      </Section>
      <Section title='Horizontal'>
        <BarChart
          horizontal
          data={[
            { label: 'United States', value: 48213 },
            { label: 'India', value: 21904 },
            { label: 'Germany', value: 9120 },
            { label: 'Brazil', value: 4011 }
          ]}
          label='Visitors'
        />
      </Section>
      <Section title='Donut and sparkline'>
        <Donut
          data={[
            { label: 'Compute', value: 8210 },
            { label: 'Payroll', value: 6400 },
            { label: 'Software', value: 980 },
            { label: 'Other', value: 420 }
          ]}
          format={(v) => `$${v.toLocaleString('en-US')}`}
        >
          <span>
            <span className='block text-xl font-semibold'>$16K</span>
            <span className='text-xs opacity-65'>spent</span>
          </span>
        </Donut>
        <Sparkline className='mt-6' area values={wave(80, 0, 1, 5).map((p) => p.y)} />
      </Section>
    </>
  );
}

const STRIPE = {
  label: 'mb-1.5 block text-[13px] font-medium text-[#1a1a1ab3]',
  input:
    'h-11 w-full rounded-md border border-[#e0e0e0] bg-white px-3 text-[16px] text-[#1a1a1ae6] shadow-[0_1px_1px_rgb(0_0_0/0.03)] outline-none placeholder:text-[#1a1a1a80] focus:border-[#0570de] focus:shadow-[0_0_0_3px_hsla(210,96%,45%,0.25)]',
  button: 'h-11 w-full rounded-md bg-[#0570de] font-semibold text-white',
  note: 'text-[12px] text-[#1a1a1a99]'
};

function Pay(): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [compactSource, setCompact] = useState<PaySource | null>(null);
  const form = useRef<CardFormHandle>(null);
  return (
    <>
      <Section title='PayWith'>
        <PayWith value={source} onChange={setSource} autoSelect />
      </Section>
      <Section title='PayWith, compact, cards only'>
        <PayWith value={compactSource} onChange={setCompact} variant='select' allowAccounts={false} />
      </Section>
      <Section title='CardForm'>
        <CardForm submitLabel='Save card' onCard={(card) => toast(`Card ending in ${card.last4}`)} />
      </Section>
      <Section title='CardForm, Stripe Checkout look'>
        <div className='rounded-lg bg-white p-5 text-[#1a1a1a]'>
          <CardForm
            ref={form}
            layout='joined'
            appearance={STRIPE}
            labels={{ name: 'Cardholder name', zip: 'ZIP' }}
            placeholders={{ name: 'Full name on card', zip: 'ZIP' }}
            onCard={() => undefined}
          />
          <button
            className={cn(STRIPE.button, 'mt-5')}
            onClick={() => {
              const card = form.current?.submit();
              if (card) toast(`Paid with •••• ${card.last4}`);
            }}
          >
            Pay $20.00
          </button>
        </div>
      </Section>
    </>
  );
}

function Code(): React.JSX.Element {
  const [code, setCode] = useState(PYTHON);
  const [at, setAt] = useState('');
  return (
    <>
      <Section title='CodeEditor'>
        <CodeEditor
          className='rounded-md border border-neutral-500/30'
          value={code}
          onChange={setCode}
          language={languageOf('train.py')}
          height={380}
          diagnostics={DIAGNOSTICS}
          onSave={() => toast('Saved')}
          onCursor={({ line, column }) => setAt(`Ln ${line}, Col ${column}`)}
        />
        <p className='mt-1 text-xs opacity-60' data-testid='cursor'>
          {at || 'Ln 1, Col 1'}
        </p>
      </Section>
      <Section title='Notebook cell'>
        <CodeEditor
          className='rounded-md border border-neutral-500/30'
          value={'!nvidia-smi'}
          language='shell'
          height='auto'
          lineNumbers={false}
          onRun={(value) => toast(`Run ${value}`)}
        />
      </Section>
      <Section title='CodeBlock'>
        <div className='grid gap-3'>
          <CodeBlock
            className='rounded-md'
            copy
            language='tsx'
            code={
              "export const App = ({ name }: { name: string }) => {\n  const [n, setN] = useState<number>(0); // count\n  return <button className='btn' onClick={() => setN(n + 1)}>Hi {name}: {n}</button>;\n};"
            }
          />
          <CodeBlock
            className='rounded-md'
            lineNumbers
            language='json'
            code={'{\n  "model_type": "llama",\n  "hidden_size": 2048,\n  "tie_word_embeddings": true\n}'}
          />
          <CodeBlock
            className='rounded-md'
            language='yaml'
            code={'services:\n  api:\n    image: "vllm/vllm-openai:latest" # gpu\n    ports: [8000]'}
          />
          <CodeBlock
            className='rounded-md'
            language='bash'
            code={'pip install -U trl && accelerate launch train.py --lr 2e-4 | tee log.txt'}
          />
          <CodeBlock
            className='rounded-md'
            language='dockerfile'
            code={'FROM python:3.12-slim\nRUN pip install vllm\nCMD ["vllm", "serve"]'}
          />
          <CodeBlock
            className='rounded-md'
            language='toml'
            code={'[project]\nname = "tiny-lm"\nversion = "0.1.0"'}
          />
        </div>
      </Section>
    </>
  );
}

const onHub = (url: string): string => new URL(url, 'https://huggingface.co/alex/tiny-lm/').href;

function Rich(): React.JSX.Element {
  const [long, setLong] = useState(false);
  const text = useMemo(
    () =>
      long
        ? Array.from({ length: Math.ceil(200_000 / README.length) }, () =>
            README.slice(README.indexOf('# tiny'))
          ).join('\n')
        : README,
    [long]
  );
  return (
    <>
      <button className={cn(button, 'mb-6')} onClick={() => setLong(!long)}>
        {long ? 'Short README' : '200 KB README'}
      </button>
      <Section title='Markdown'>
        <Markdown text={text} resolveUrl={onHub} />
      </Section>
      <Section title='SafeSvg'>
        <SafeSvg svg={SVG} alt='A glowing dot' className='w-40' />
      </Section>
      <Section title='HtmlFrame (scripts off, auto height)'>
        <HtmlFrame title='Mail' html={MAIL} autoHeight className='rounded bg-white' />
      </Section>
      <Section title='HtmlFrame (scripts on)'>
        <HtmlFrame
          title='Site'
          scripts
          className='h-24! rounded bg-white'
          html='<button onclick="parent.postMessage({hello:1},`*`);this.textContent=(()=>{try{return parent.document.title}catch(e){return e.name}})()">Try to escape</button>'
          onMessage={(data) => void toast(JSON.stringify(data))}
        />
      </Section>
    </>
  );
}

function Files(): React.JSX.Element {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const item = (file: PickedFile): MediaItem => ({
    id: file.url,
    kind:
      file.mime === 'image/svg+xml'
        ? 'svg'
        : ((['image', 'video', 'audio'] as const).find((k) => file.mime.startsWith(k)) ?? 'file'),
    url: file.url,
    name: file.name,
    sizeBytes: file.sizeBytes,
    provenance: 'player'
  });
  const pick = (options: Parameters<typeof pickFiles>[0]) => (): void =>
    void pickFiles(options).then(setFiles);
  return (
    <>
      <Section title='pickFiles'>
        <div className='flex flex-wrap gap-2'>
          <button className={button} onClick={pick({ accept: 'image/*,video/*', multiple: true, max: 4 })}>
            Up to 4 pictures
          </button>
          <button className={button} onClick={pick({})}>
            Any file
          </button>
          <button className={button} onClick={pick({ directory: true, title: 'Upload your site' })}>
            Folder or zip
          </button>
        </div>
        <ul className='mt-3 text-sm' data-testid='files'>
          {files.map((file) => (
            <li key={file.url}>
              {file.relativePath} · {file.mime} · {bytes(file.sizeBytes)}
            </li>
          ))}
        </ul>
        <div className='mt-3 grid grid-cols-2 gap-2'>
          {files.slice(0, 6).map((file) => (
            <Media
              key={file.url}
              item={item(file)}
              controls
              className='max-h-48 w-full rounded-lg object-cover'
            />
          ))}
        </div>
      </Section>
      <Section title='Media'>
        <div className='grid gap-3'>
          <Media
            item={{
              id: 'a',
              kind: 'image',
              url: 'vfs:phone:/DCIM/Camera/IMG_0001.png',
              provenance: 'player',
              alt: 'Gradient'
            }}
            className='h-40 w-full rounded-xl object-cover'
          />
          <Media
            item={{
              id: 'b',
              kind: 'audio',
              url: 'vfs:phone:/Download/tone.wav',
              provenance: 'player',
              name: 'tone.wav'
            }}
          />
          <Media
            item={{
              id: 'c',
              kind: 'file',
              url: 'vfs:phone:/Documents/pitch.pdf',
              provenance: 'player',
              name: 'pitch.pdf',
              sizeBytes: 1_240_000
            }}
          />
          <Media
            item={{ id: 'd', kind: 'image', url: 'vfs:phone:/nope.png', provenance: 'player' }}
            className='h-24 w-40 rounded-xl'
          />
        </div>
      </Section>
      <Section title='EmojiPicker panel'>
        <EmojiPicker onPick={(emoji) => toast(emoji)} />
      </Section>
    </>
  );
}

const TABS: Record<string, { name: string; view: () => React.JSX.Element }> = {
  '/': { name: 'Basics', view: Basics },
  '/pay': { name: 'Pay', view: Pay },
  '/charts': { name: 'Charts', view: Charts },
  '/code': { name: 'Code', view: Code },
  '/rich': { name: 'Rich', view: Rich },
  '/files': { name: 'Files', view: Files }
};

function UiKit({ path, navigate }: SurfaceProps): React.JSX.Element {
  const View = (TABS[path] ?? TABS['/']).view;
  return (
    <div className='flex h-full flex-col bg-white font-sans text-neutral-900 dark:bg-[#191919] dark:text-neutral-100'>
      <nav className='flex shrink-0 gap-1 border-b border-neutral-500/25 px-2 py-2'>
        {Object.entries(TABS).map(([to, { name }]) => (
          <button
            key={to}
            aria-current={to === path}
            className='rounded-md px-2.5 py-1 text-sm aria-[current=true]:bg-current/10'
            onClick={() => navigate(to)}
          >
            {name}
          </button>
        ))}
      </nav>
      <main className='min-h-0 flex-1 overflow-y-auto p-4'>
        <div className='mx-auto max-w-3xl'>
          <View />
        </div>
      </main>
    </div>
  );
}

const modules: ModuleDef[] = [
  {
    id: 'uikit',
    apps: [{ id: 'uikit', name: 'UI kit', brand: 'terminal', component: UiKit, preinstalled: true }]
  }
];

/** A picture and a sound, so files and players have something real to show. */
async function seed(): Promise<void> {
  if (!(await vfs.exists('phone', '/DCIM/Camera/IMG_0001.png'))) {
    for (const [i, hue] of [200, 20, 130].entries()) {
      const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
      const g = canvas.getContext('2d');
      if (!g) return;
      const sky = g.createLinearGradient(0, 0, 640, 480);
      sky.addColorStop(0, `hsl(${hue} 80% 65%)`);
      sky.addColorStop(1, `hsl(${hue + 70} 70% 35%)`);
      g.fillStyle = sky;
      g.fillRect(0, 0, 640, 480);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
      if (blob)
        await vfs.write(
          'phone',
          `/DCIM/Camera/IMG_000${i + 1}.png`,
          new Uint8Array(await blob.arrayBuffer())
        );
    }
    await vfs.write('phone', '/Download/train.py', PYTHON);
    await vfs.write('phone', '/Download/my-site/index.html', '<h1>Hello</h1>');
    await vfs.write('phone', '/Download/my-site/css/site.css', 'h1 { color: teal }');
    const rate = 8000;
    const wav = new Uint8Array(44 + rate);
    const view = new DataView(wav.buffer);
    const text = (at: number, value: string): void =>
      [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, 36 + rate, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    text(36, 'data');
    view.setUint32(40, rate, true);
    for (let i = 0; i < rate; i++) wav[44 + i] = 128 + 60 * Math.sin((i / rate) * 440 * 2 * Math.PI);
    await vfs.write('phone', '/Download/tone.wav', wav);
  }
  if (new URLSearchParams(location.search).has('paypal'))
    openAccount({ kind: 'wallet', institution: 'paypal', name: 'PayPal balance', balanceCents: 4210 });
}

export default function Page(): React.JSX.Element {
  return <Bench modules={modules} seed={seed} />;
}
