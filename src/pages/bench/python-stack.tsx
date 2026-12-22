import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Play, RotateCw, Square } from 'lucide-react';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import ailabs from '@/modules/ailabs/module';
import { startCompute } from '@/modules/compute/engine';
import { confirmEmail, signUp } from '@/modules/huggingface/engine/account';
import { createToken } from '@/modules/huggingface/engine/tokens';
import huggingface from '@/modules/huggingface/module';
import { openPython } from '@/modules/runtime/python';
import { emptyScreen, print } from '@/modules/runtime/python/stack/screen';
import runtime from '@/modules/runtime/module';
import web from '@/modules/web/module';
import { Bench } from '@/os/bench';
import { CodeEditor } from '@/ui/code-editor';
import { Menu } from '@/ui/menu';
import { Spinner } from '@/ui/spinner';
import { accountsOf } from '@/world/accounts';
import type { ModuleDef } from '@/contracts/module';
import type { PythonOutput, PythonSession } from '@/contracts/runtime';

const MACHINES = [
  { id: 'h100', label: 'H100 80 GB', skuId: 'h100-sxm', vcpus: 26, ramGb: 200 },
  { id: 'a100', label: 'A100 80 GB', skuId: 'a100-80-sxm', vcpus: 12, ramGb: 170 },
  { id: 't4', label: 'T4 16 GB', skuId: 't4', vcpus: 2, ramGb: 13 }
];

const SCRIPTS = [
  { file: 'generation.py', label: 'Generate text', pip: '-U transformers' },
  { file: 'trainer_wikitext.py', label: 'Trainer on WikiText', pip: '-U transformers datasets' },
  { file: 'sft_lora_qwen.py', label: 'LoRA, Qwen2.5 7B', pip: '-U transformers datasets trl peft' },
  {
    file: 'qlora_llama.py',
    label: 'QLoRA, Llama 3.1 8B',
    pip: '-U transformers datasets trl peft bitsandbytes'
  },
  {
    file: 'unsloth_llama.py',
    label: 'Unsloth, Llama 3.1 8B',
    pip: '-U transformers datasets trl unsloth bitsandbytes'
  },
  { file: 'dpo.py', label: 'DPO', pip: '-U transformers datasets trl' },
  { file: 'push_dataset.py', label: 'Push a dataset', pip: 'datasets' },
  { file: 'evaluate_model.py', label: 'Evaluate a model', pip: '-U transformers datasets lm_eval' }
];
type Script = (typeof SCRIPTS)[number];

const volumeOf = (kind: string): string => `bench_pystack_${kind}`;

function machineFor(kind: string): string | undefined {
  const spec = MACHINES.find((m) => m.id === kind);
  const service = tryService('compute');
  if (!spec || !service) return undefined;
  const { skuId, vcpus, ramGb } = spec;
  const volume = volumeOf(kind);
  return (
    service.machines().find((m) => m.volume === volume && m.status === 'running') ??
    service.openNotebook({
      name: `stack-${kind}`,
      provider: 'colab',
      skuId,
      volume,
      vcpus,
      ramGb,
      diskGb: 200
    })
  ).id;
}

/** The signed-in Hub user's token, as an environment variable. Shown once by the Hub, so this page keeps its own. */
async function hubToken(): Promise<string> {
  const kept = await vfs.readText('bench_pystack', '/token').catch(() => '');
  if (kept && tryService('hub')?.verifyToken(kept)) return kept;
  const owner = tryService('hub')?.whoami()?.username;
  if (!owner) return '';
  const { token } = createToken({ owner, name: 'python-stack', role: 'write' });
  await vfs.write('bench_pystack', '/token', token);
  return token;
}

const STATUS = {
  loading: ['Starting', 'bg-amber-500'],
  idle: ['Ready', 'bg-emerald-500'],
  busy: ['Running', 'bg-sky-500'],
  dead: ['Stopped', 'bg-red-500']
} as const;
const button = 'flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] disabled:opacity-40';
const quiet = 'hover:bg-neutral-500/12';

function Scripts(): React.JSX.Element {
  const [kind, setKind] = useState('h100');
  const [script, setScript] = useState<Script>(SCRIPTS[0]);
  const [code, setCode] = useState('');
  const [screen, setScreen] = useState(emptyScreen);
  const [running, setRunning] = useState(false);
  const [state, setState] = useState<Pick<PythonSession, 'status' | 'progress'>>({
    status: 'loading',
    progress: ''
  });
  const session = useRef<PythonSession>(undefined);
  const log = useRef<HTMLDivElement>(null);
  const saved = `/scripts/${script.file}`;

  useEffect(() => {
    const python = openPython({ machineId: machineFor(kind), volume: volumeOf(kind), cwd: '/content' });
    session.current = python;
    const show = (): void => setState({ status: python.status, progress: python.progress });
    show();
    const off = python.subscribe(show);
    return () => {
      off();
      python.dispose();
    };
  }, [kind]);

  useEffect(() => {
    let alive = true;
    void vfs
      .readText('bench_pystack', saved)
      .catch(() => fetch(`/py/examples/${script.file}`).then((answer) => answer.text()))
      .then((text) => alive && setCode(text));
    return () => {
      alive = false;
    };
  }, [script, saved]);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [screen]);

  const runScript = async (): Promise<void> => {
    const python = session.current;
    if (!python) return;
    const write = (text: string): void => setScreen((now) => print(now, text));
    setScreen(emptyScreen);
    const token = await hubToken();
    const onOutput = ({ kind, text = '' }: PythonOutput): void =>
      write(kind === 'error' ? `${text}\n` : text.replace(/\r\n/g, '\n'));
    write(`$ pip install -q ${script.pip}\n`);
    const installed = await python.exec(
      `import subprocess; subprocess.run('pip install -q ${script.pip}'.split(), check=True)`,
      { filename: '/pip.py', fresh: true, onOutput }
    );
    if (!installed.ok) return;
    write(`$ python ${script.file}\n`);
    await python.exec(code, {
      filename: `/content/${script.file}`,
      fresh: true,
      argv: [script.file],
      cwd: '/content',
      env: {
        HOME: '/root',
        USER: 'root',
        LANG: 'C.UTF-8',
        TERM: 'xterm-256color',
        PATH: '/usr/local/bin:/usr/bin:/bin',
        ...(token && { HF_TOKEN: token })
      },
      tty: {
        cols: log.current ? Math.max(40, Math.floor((log.current.clientWidth - 24) / 7.23)) : 100,
        rows: 40
      },
      onOutput
    });
  };

  const run = (): void => {
    if (running) return;
    setRunning(true);
    void runScript().finally(() => setRunning(false));
  };

  const [label, dot] = STATUS[state.status];
  return (
    <div className='@container flex h-full flex-col bg-white font-sans text-neutral-900 dark:bg-[#0f1115] dark:text-neutral-100'>
      <header className='flex shrink-0 items-center gap-1 border-b border-neutral-500/20 px-2 py-1.5'>
        <Menu
          items={SCRIPTS.map((s) => ({
            label: s.label,
            checked: s === script,
            onSelect: () => setScript(s)
          }))}
          trigger={
            <button type='button' className={cn(button, quiet, 'min-w-0 shrink font-semibold')}>
              <span className='truncate'>{script.label}</span>
              <ChevronDown size={14} className='shrink-0' />
            </button>
          }
        />
        <Menu
          items={MACHINES.map((m) => ({
            label: m.label,
            checked: m.id === kind,
            onSelect: () => {
              setKind(m.id);
              setScreen(emptyScreen);
            }
          }))}
          trigger={
            <button type='button' className={cn(button, quiet)}>
              {MACHINES.find((m) => m.id === kind)?.label}
              <ChevronDown size={14} />
            </button>
          }
        />
        <span className='flex-1' />
        <button
          type='button'
          aria-label='Restart Python'
          title='Restart Python'
          className={cn(button, quiet, 'px-2')}
          onClick={() => void session.current?.restart()}
        >
          <RotateCw size={16} />
        </button>
        {running ? (
          <button
            type='button'
            className={cn(button, 'bg-neutral-500/15')}
            onClick={() => session.current?.interrupt()}
          >
            <Square size={14} />
            Stop
          </button>
        ) : (
          <button
            type='button'
            className={cn(button, 'bg-[#ffd21e] font-semibold text-neutral-900 hover:bg-[#ffda45]')}
            onClick={run}
            disabled={!code || state.status === 'dead'}
          >
            <Play size={14} />
            Run
          </button>
        )}
      </header>
      <main className='flex min-h-0 flex-1 flex-col @3xl:flex-row'>
        <div className='min-h-0 flex-1 overflow-hidden border-neutral-500/20 bg-white dark:bg-[#1e1e1e] max-@3xl:border-b @3xl:max-w-[46%] @3xl:border-r'>
          <CodeEditor
            value={code}
            language='python'
            height='fill'
            fontSize={12.5}
            label={script.file}
            onChange={(next) => {
              setCode(next);
              void vfs.write('bench_pystack', saved, next);
            }}
            onRun={run}
          />
        </div>
        <section aria-label='Output' className='flex min-h-0 flex-1 flex-col bg-neutral-50 dark:bg-[#0b0d10]'>
          <p
            role='status'
            className='flex h-9 shrink-0 items-center gap-2 border-b border-neutral-500/15 px-3 text-[12.5px] text-neutral-600 dark:text-neutral-400'
          >
            {state.progress && state.status !== 'dead' ? (
              <Spinner size={13} />
            ) : (
              <span className={cn('h-2 w-2 rounded-full', dot)} />
            )}
            <span className='truncate'>{state.progress || label}</span>
          </p>
          <div ref={log} className='min-h-0 flex-1 overflow-y-auto px-3 py-2' data-log>
            {screen === emptyScreen ? (
              <p className='text-[13px] text-neutral-500'>What the script prints appears here.</p>
            ) : (
              screen.rows.map((row, i) => (
                <pre
                  key={i}
                  className={cn(
                    'min-h-[1.55em] whitespace-pre-wrap break-words font-mono text-[12px] leading-[1.55]',
                    row.startsWith('$ ') && 'font-semibold text-emerald-700 dark:text-emerald-400'
                  )}
                >
                  {row}
                </pre>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

const compute: ModuleDef = { id: 'compute', start: startCompute };
const app: ModuleDef = {
  id: 'python-stack-bench',
  apps: [{ id: 'python-stack', name: 'Python stack', brand: 'huggingface', component: Scripts }]
};

async function seed(): Promise<void> {
  if (accountsOf('huggingface').length) return;
  const account = await signUp({
    email: 'second.self@gmail.com',
    password: 'bench-2026',
    username: 'secondself',
    fullName: 'Second Self'
  });
  confirmEmail(String(accountsOf('huggingface').find(({ id }) => id === account.id)?.data?.confirmToken));
}

export default function PythonStackBench(): React.JSX.Element {
  return <Bench modules={[web, compute, runtime, huggingface, ailabs, app]} seed={seed} />;
}
