import { useEffect, useState } from 'react';
import cn from 'clsx';
import { DAY, HOUR, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { continueWithGoogle, openApp, share } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { copyText } from '@/ui/code-block';
import { bytes, duration, fullDate } from '@/ui/format';
import { vfs } from '@/kernel/vfs';
import { accelerator } from '../../engine/plans';
import { deleteRuntime } from '../../engine/runtimes';
import { REVISIONS, revisionsOf } from '../../engine/document';
import { parseNotebook } from '../../engine/nbformat';
import { colab, drivePath, linkOf, DRIVE } from '../../engine/store';
import { useDoc, useKernel, useNotebook } from '../context';
import { Icon } from '../icons';
import { Check, FIELD, FOCUS, Note, Pill } from '../parts';
import { Frame } from './frame';
import type { Cell } from '../../engine/nbformat';

const useClose = (): (() => void) => {
  const { view } = useNotebook();
  return () => view.set({ dialog: null });
};

export function ConfirmDialog({
  kind
}: {
  kind: 'delete-runtime' | 'factory-reset' | 'restart';
}): React.JSX.Element {
  const { kernel } = useNotebook();
  const custom = useKernel((s) => s.runtime?.custom);
  const close = useClose();
  const run = (): void => {
    close();
    if (kind === 'restart') void kernel.restart();
    else {
      kernel.disconnect();
      if (kind === 'factory-reset') void kernel.connect();
    }
  };
  const [title, text] = {
    'delete-runtime': custom
      ? ['Disconnect', 'Variables are lost. The machine keeps running, and its files stay where they are.']
      : [
          'Disconnect and delete runtime',
          'Are you sure you want to disconnect and delete the active runtime? All state and local variables will be lost.'
        ],
    'factory-reset': [
      'Factory reset runtime',
      'Are you sure you want to reset the runtime to its original state? All files, installed packages and variables will be lost, and a new machine is started.'
    ],
    restart: [
      'Restart session',
      'Are you sure you want to restart the session? Runtime state including all local variables will be lost. Files are kept.'
    ]
  }[kind];
  return (
    <Frame
      title={title}
      buttons={
        <>
          <Pill tone='text' onClick={close}>
            Cancel
          </Pill>
          <Pill autoFocus onClick={run}>
            Yes
          </Pill>
        </>
      }
    >
      <Note>{text}</Note>
    </Frame>
  );
}

export function SignInDialog(): React.JSX.Element {
  const close = useClose();
  return (
    <Frame
      title='Google sign-in required'
      buttons={
        <>
          <Pill tone='text' onClick={close}>
            Cancel
          </Pill>
          <Pill
            autoFocus
            onClick={() => {
              close();
              void continueWithGoogle({ service: 'google', appName: 'Google Colab' });
            }}
          >
            Sign in
          </Pill>
        </>
      }
    >
      <Note>You must be logged in with a Google Account to continue.</Note>
    </Frame>
  );
}

export function SessionsDialog(): React.JSX.Element {
  const close = useClose();
  const { navigate } = useNotebook();
  const runtimes = Object.values(colab.use((s) => s.runtimes));
  const leases = colab.use((s) => s.ledger.leases);
  const now = useNow(5000);
  const [chosen, setChosen] = useState<string[]>([]);
  const end = (ids: string[]): void => {
    ids.forEach(deleteRuntime);
    setChosen([]);
  };
  return (
    <Frame
      title='Active sessions'
      className='w-[620px]'
      buttons={
        <>
          <Pill tone='text' disabled={!chosen.length} onClick={() => end(chosen)}>
            Terminate selected
          </Pill>
          <Pill onClick={close}>Close</Pill>
        </>
      }
    >
      {!runtimes.length && <Note>There are no active sessions.</Note>}
      <ul>
        {runtimes.map((runtime) => {
          const lease = leases.find(({ id }) => id === runtime.id);
          const machine = tryService('compute')?.machine(runtime.machineId);
          const telemetry = tryService('compute')?.telemetry(runtime.machineId);
          return (
            <li key={runtime.id} className='flex items-center gap-3 border-b border-(--c-soft) py-2'>
              <input
                type='checkbox'
                aria-label={`Select ${runtime.title}`}
                checked={chosen.includes(runtime.id)}
                onChange={(event) =>
                  setChosen((s) =>
                    event.target.checked ? [...s, runtime.id] : s.filter((id) => id !== runtime.id)
                  )
                }
                className='size-4.5 accent-(--c-primary)'
              />
              <button
                type='button'
                className={cn('min-w-0 flex-1 rounded text-left', FOCUS)}
                onClick={() => {
                  close();
                  navigate(linkOf(runtime.doc).replace('https://colab.research.google.com', ''));
                }}
              >
                <span className='block truncate text-sm text-(--c-link)'>{runtime.title}</span>
                <span className='block truncate text-xs text-(--c-quiet)'>
                  {runtime.custom
                    ? `Custom VM ${machine?.name ?? ''}`
                    : lease && accelerator(lease.accelerator).label}{' '}
                  · {telemetry ? `${telemetry.ramUsedGb.toFixed(2)} GB RAM · ` : ''}
                  {duration(now - runtime.startedAt)}
                  {lease?.metered ? ` · ${lease.spentUnits.toFixed(2)} compute units` : ''}
                </span>
              </button>
              <Pill tone='text' className='h-8' onClick={() => end([runtime.id])}>
                Terminate
              </Pill>
            </li>
          );
        })}
      </ul>
    </Frame>
  );
}

export function CustomVmDialog(): React.JSX.Element {
  const close = useClose();
  const { kernel } = useNotebook();
  const compute = tryService('compute');
  const machines = (compute?.machines() ?? []).filter((machine) => machine.kind !== 'notebook');
  const running = machines.filter((machine) => machine.status === 'running');
  const [chosen, setChosen] = useState(running[0]?.id);
  const machine = running.find(({ id }) => id === chosen);
  return (
    <Frame
      title='Connect to a custom GPU VM'
      className='w-[560px]'
      buttons={
        <>
          <Pill tone='text' onClick={close}>
            Cancel
          </Pill>
          <Pill
            disabled={!machine}
            onClick={() => {
              close();
              if (machine) void kernel.connectTo(machine);
            }}
          >
            Connect
          </Pill>
        </>
      }
    >
      <Note>
        The notebook runs on a machine you rent or own, for as long as that machine runs. Colab does not
        charge for it; its provider does. Its files are under /workspace.
      </Note>
      {!running.length ? (
        <div className='mt-4 rounded-lg bg-(--c-bar) p-4 text-sm'>
          <p>
            {machines.length
              ? 'None of your machines is running. Start one first.'
              : 'You have no machines yet.'}
          </p>
          <Pill tone='tonal' className='mt-3 h-9' onClick={() => openApp('runpod')}>
            Rent a GPU
          </Pill>
        </div>
      ) : (
        <div role='radiogroup' aria-label='Machines' className='mt-4 flex flex-col gap-2'>
          {running.map((item) => {
            const sku = item.skuId ? compute?.sku(item.skuId) : undefined;
            return (
              <label
                key={item.id}
                className={cn(
                  'flex items-center gap-3 rounded-lg border p-3 text-sm',
                  chosen === item.id ? 'border-(--c-link)' : 'border-(--c-line)'
                )}
              >
                <input
                  type='radio'
                  name='colab-vm'
                  checked={chosen === item.id}
                  onChange={() => setChosen(item.id)}
                  className='size-5 accent-(--c-primary)'
                />
                <span className='min-w-0'>
                  <span className='block truncate font-medium'>{item.name}</span>
                  <span className='block truncate text-xs text-(--c-quiet)'>
                    {item.provider} · {item.gpuCount ? `${item.gpuCount}x ${sku?.name ?? item.skuId}` : 'CPU'}{' '}
                    · {item.ramGb} GB RAM
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      )}
    </Frame>
  );
}

const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export function InfoDialog(): React.JSX.Element {
  const { doc } = useNotebook();
  const close = useClose();
  const state = useDoc((s) => s);
  const account = useAccount('google');
  const [size, setSize] = useState<number | null>(null);
  const path = drivePath(doc.key);
  useEffect(() => {
    if (path) void vfs.stat(DRIVE, path).then((stat) => setSize(stat?.size ?? null));
  }, [path]);
  const code = state.cells.filter((cell) => cell.type === 'code').length;
  const rows = [
    ['Title', state.title],
    [
      'Owner',
      path
        ? (account?.displayName ?? '')
        : /^(github|hf):/.test(doc.key)
          ? doc.key.slice(doc.key.indexOf(':') + 1).split('/')[0]
          : 'Google Colab examples'
    ],
    ['Location', path ? `My Drive${path}` : linkOf(doc.key)],
    ['Size', size === null ? '' : bytes(size)],
    ['Last saved', state.savedAt ? fullDate(state.savedAt) : ''],
    ['Cells', `${count(code, 'code cell')}, ${count(state.cells.length - code, 'text cell')}`],
    ['Last executed', lastExecuted(state.cells)]
  ].filter(([, value]) => value);
  return (
    <Frame title='Notebook info' buttons={<Pill onClick={close}>Close</Pill>}>
      <dl className='grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm'>
        {rows.map(([name, value]) => (
          <div key={name} className='contents'>
            <dt className='text-(--c-quiet)'>{name}</dt>
            <dd className='min-w-0 [overflow-wrap:anywhere]'>{value}</dd>
          </div>
        ))}
      </dl>
    </Frame>
  );
}
function lastExecuted(cells: Cell[]): string {
  const at = Math.max(
    0,
    ...cells.map(
      (cell) => (cell.metadata.executionInfo as { timestamp?: number } | undefined)?.timestamp ?? 0
    )
  );
  return at ? fullDate(at) : '';
}

export function ShareDialog(): React.JSX.Element {
  const { doc, view, commands } = useNotebook();
  const title = useDoc((s) => s.title);
  const account = useAccount('google');
  const close = useClose();
  const link = linkOf(doc.key);
  const mine = drivePath(doc.key) !== null;
  return (
    <Frame title={`Share “${title}”`} buttons={<Pill onClick={close}>Done</Pill>}>
      {mine ? (
        <>
          <h3 className='text-base'>People with access</h3>
          <p className='mt-2 text-sm'>
            {account?.displayName} (you)
            <span className='block text-xs text-(--c-quiet)'>{account?.email} · Owner</span>
          </p>
          <h3 className='mt-5 text-base'>General access</h3>
          <Note className='mt-1'>
            Restricted. Only you can open the link. To let others see it, download the file and publish it,
            for example in a GitHub repository.
          </Note>
        </>
      ) : (
        <Note>Anybody with the link sees the same notebook, without your changes.</Note>
      )}
      <input
        readOnly
        aria-label='Link'
        value={link}
        onFocus={(event) => event.target.select()}
        className={cn(FIELD, 'mt-5')}
      />
      <div className='mt-3 flex flex-wrap gap-2'>
        <Pill tone='outline' onClick={() => void copyText(link).then(() => view.snack('Link copied'))}>
          <Icon name='link' size={20} /> Copy link
        </Pill>
        <Pill tone='outline' onClick={() => void share({ title, url: link })}>
          Send
        </Pill>
        {mine && (
          <Pill tone='outline' onClick={() => commands().downloadIpynb.run()}>
            Download .ipynb
          </Pill>
        )}
      </div>
    </Frame>
  );
}

export function NotebookSettingsDialog(): React.JSX.Element {
  const { doc, view } = useNotebook();
  const close = useClose();
  const shape = useDoc((s) => (s.metadata.colab ?? {}) as { private_outputs?: boolean });
  return (
    <Frame title='Notebook settings' buttons={<Pill onClick={close}>Close</Pill>}>
      <Check
        checked={Boolean(shape.private_outputs)}
        onChange={(on) => {
          const { metadata } = doc.get();
          doc.setMetadata({
            ...metadata,
            colab: { ...(metadata.colab as object), private_outputs: on || undefined }
          });
        }}
      >
        Omit code cell output when saving this notebook
      </Check>
      <Pill tone='text' className='mt-2' onClick={() => view.open('runtime-type')}>
        Change runtime type
      </Pill>
    </Frame>
  );
}

const KEYS: [string, string][] = [
  ['Run cell', 'Ctrl+Enter'],
  ['Run cell and select next', 'Shift+Enter'],
  ['Run cell and insert below', 'Alt+Enter'],
  ['Run all cells', 'Ctrl+F9'],
  ['Run cells before the current', 'Ctrl+F8'],
  ['Run the selection', 'Ctrl+Shift+Enter'],
  ['Run cell and all below', 'Ctrl+F10'],
  ['Interrupt execution', 'Ctrl+M I'],
  ['Restart session', 'Ctrl+M .'],
  ['Insert code cell below', 'Ctrl+M B'],
  ['Insert code cell above', 'Ctrl+M A'],
  ['Delete cell', 'Ctrl+M D'],
  ['Undo last cell action', 'Ctrl+M Z'],
  ['Convert to text cell', 'Ctrl+M M'],
  ['Convert to code cell', 'Ctrl+M Y'],
  ['Move cell up', 'Ctrl+M K'],
  ['Move cell down', 'Ctrl+M J'],
  ['Next cell', 'Ctrl+M N'],
  ['Previous cell', 'Ctrl+M P'],
  ['Merge selected cells', 'Ctrl+M /'],
  ['Split at cursor', 'Ctrl+M -'],
  ['Show/hide output', 'Ctrl+M O'],
  ['Toggle line numbers', 'Ctrl+M L'],
  ['Edit the selected cell', 'Enter'],
  ['Leave the editor', 'Esc'],
  ['Save notebook', 'Ctrl+S'],
  ['Open notebook', 'Ctrl+O'],
  ['Find and replace', 'Ctrl+H'],
  ['Command palette', 'Ctrl+Shift+P'],
  ['Comment on current cell', 'Ctrl+Alt+M'],
  ['Show this list', 'Ctrl+M H']
];

export function ShortcutsDialog(): React.JSX.Element {
  const close = useClose();
  const [query, setQuery] = useState('');
  const shown = KEYS.filter((row) => row.join(' ').toLowerCase().includes(query.toLowerCase()));
  return (
    <Frame
      title='Keyboard shortcuts'
      className='h-[600px] w-[560px]'
      buttons={<Pill onClick={close}>Close</Pill>}
    >
      <input
        autoFocus
        aria-label='Search shortcuts'
        placeholder='Search shortcuts'
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className={cn(FIELD, 'mb-2')}
      />
      <dl>
        {shown.map(([name, keys]) => (
          <div
            key={name}
            className='flex min-h-9 items-center justify-between gap-4 border-b border-(--c-soft) text-sm'
          >
            <dt>{name}</dt>
            <dd className='flex shrink-0 gap-1'>
              {keys.split(' ').map((key) => (
                <kbd
                  key={key}
                  className='rounded border border-(--c-line) bg-(--c-bar) px-1.5 font-mono text-xs leading-5'
                >
                  {key}
                </kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      {!shown.length && <Note className='py-3'>No shortcut matches.</Note>}
    </Frame>
  );
}

export function RevisionsDialog(): React.JSX.Element {
  const { doc, view } = useNotebook();
  const close = useClose();
  const path = drivePath(doc.key) ?? '';
  const [list, setList] = useState<{ path: string; at: number; size: number }[] | null>(null);
  const [chosen, setChosen] = useState(0);
  const [cells, setCells] = useState<Cell[] | null>(null);
  const current = useDoc((s) => s.cells);
  useEffect(() => void revisionsOf(path).then(setList), [path]);
  const item = list?.[chosen];
  useEffect(() => {
    if (!item) return;
    let alive = true;
    void vfs.readText(REVISIONS, item.path).then((text) => alive && setCells(parseNotebook(text).cells));
    return () => {
      alive = false;
    };
  }, [item]);
  const now = new Map(current.map((cell) => [cell.id, cell.source]));
  return (
    <Frame
      title='Revision history'
      className='h-[640px] w-[900px]'
      buttons={
        <>
          <Pill tone='text' onClick={close}>
            Cancel
          </Pill>
          <Pill
            disabled={!item}
            onClick={() =>
              item &&
              void vfs.readText(REVISIONS, item.path).then((text) => {
                doc.restore(text);
                close();
                view.snack('Version restored', { label: 'Undo', run: () => doc.undo() });
              })
            }
          >
            Restore
          </Pill>
        </>
      }
    >
      {list?.length === 0 && (
        <Note>
          No versions yet. One is kept when you save with Ctrl+S, and every ten minutes while you work.
        </Note>
      )}
      {list && list.length > 0 && (
        <div className='flex flex-col gap-4 @2xl:flex-row'>
          <ul className='max-h-40 shrink-0 overflow-y-auto @2xl:max-h-none @2xl:w-56'>
            {list.map((revision, i) => (
              <li key={revision.path}>
                <button
                  type='button'
                  onClick={() => setChosen(i)}
                  className={cn(
                    'w-full rounded-lg px-3 py-2 text-left text-sm',
                    i === chosen ? 'bg-(--c-rail) text-(--c-on-rail)' : 'hover:bg-(--c-hover)',
                    FOCUS
                  )}
                >
                  {fullDate(revision.at)}
                  <span className='block text-xs opacity-75'>{bytes(revision.size)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className='min-w-0 flex-1'>
            <Note className='mb-2 text-xs'>
              Cells with a coloured edge differ from the notebook as it is now.
            </Note>
            {cells?.map((cell) => (
              <pre
                key={cell.id}
                className={cn(
                  'mb-2 overflow-x-auto rounded border-l-4 bg-(--c-bar) p-2 font-mono text-xs whitespace-pre-wrap',
                  now.get(cell.id) === cell.source
                    ? 'border-transparent'
                    : now.has(cell.id)
                      ? 'border-[#f9ab00]'
                      : 'border-(--c-ok)'
                )}
              >
                {cell.source || ' '}
              </pre>
            ))}
          </div>
        </div>
      )}
    </Frame>
  );
}

const LOST: Record<string, [string, string]> = {
  idle: [
    'Runtime disconnected',
    'Your runtime has been disconnected due to inactivity or reaching its maximum duration.'
  ],
  longest: [
    'Runtime disconnected',
    'Your runtime has been disconnected due to inactivity or reaching its maximum duration.'
  ],
  units: [
    'Runtime disconnected',
    'The connected runtime was disconnected because you have used all your compute units.'
  ],
  usage: [
    'Runtime disconnected',
    'Your runtime was disconnected because you reached the usage limits for free GPUs and TPUs.'
  ],
  machine: [
    'Runtime disconnected',
    'The machine under this notebook went away. Its session and variables are lost.'
  ]
};
const REFUSED: Record<string, [string, string]> = {
  usage: [
    'Cannot connect to GPU backend',
    'You cannot currently connect to a GPU due to usage limits in Colab. They reset within 24 hours.'
  ],
  stock: [
    'Cannot connect to this backend',
    'No machine of this type is available right now. Try again later or choose another one.'
  ],
  units: ['Cannot connect to this backend', 'This runtime type needs compute units, and you have none left.'],
  sessions: [
    'Too many sessions',
    'You have too many active sessions. Terminate an existing session to continue.'
  ],
  accelerated: [
    'Too many sessions',
    'You are already using the GPUs or TPUs your plan allows. Terminate an existing session to continue.'
  ],
  unavailable: [
    'Unable to connect to the runtime',
    'The backend could not start Python. Check your connection and try again.'
  ]
};

/** Dialogs that come from the kernel, not from a menu. */
export function ProblemDialog(): React.JSX.Element | null {
  const { kernel, view, doc, navigate } = useNotebook();
  const problem = useKernel((s) => s.problem);
  const now = useNow(60_000);
  if (!problem) return null;
  const close = kernel.dismissProblem;
  const [title, text] = (problem.kind === 'lost' ? LOST : REFUSED)[problem.reason];
  const then = (action: () => void) => (): void => {
    close();
    action();
  };
  const buys = problem.reason === 'usage' || problem.reason === 'units' || problem.reason === 'stock';
  return (
    <Frame
      title={title}
      onClose={close}
      buttons={
        problem.kind === 'lost' ? (
          <>
            <Pill tone='text' onClick={close}>
              Close
            </Pill>
            <Pill onClick={then(() => void kernel.connect())}>Reconnect</Pill>
          </>
        ) : (
          <>
            <Pill tone='text' onClick={close}>
              Close
            </Pill>
            {(problem.reason === 'sessions' || problem.reason === 'accelerated') && (
              <Pill onClick={then(() => view.open('sessions'))}>Manage sessions</Pill>
            )}
            {buys && problem.want.accelerator !== 'cpu' && (
              <Pill
                onClick={then(() => {
                  void kernel.connect({ accelerator: 'cpu', highRam: false });
                  view.snack(
                    `Connected without the accelerator this notebook asks for (${doc.get().title}).`
                  );
                })}
              >
                Connect without GPU
              </Pill>
            )}
            {problem.reason === 'unavailable' && (
              <Pill onClick={then(() => void kernel.connect())}>Try again</Pill>
            )}
          </>
        )
      }
    >
      <Note>{text}</Note>
      {problem.kind === 'lost' && now - problem.at > HOUR / 6 && now - problem.at < 60 * DAY && (
        <Note className='mt-2'>It ended on {fullDate(problem.at)}.</Note>
      )}
      {buys && (
        <Note className='mt-3'>
          To get more access, consider{' '}
          <button
            type='button'
            className='text-(--c-link) underline'
            onClick={then(() => navigate('/signup'))}
          >
            purchasing Colab compute units
          </button>
          .
        </Note>
      )}
    </Frame>
  );
}

/** Python waits for a yes or no. */
export function QuestionDialog(): React.JSX.Element | null {
  const question = useKernel((s) => s.question);
  const account = useAccount('google');
  if (!question || question.kind === 'upload') return null;
  const mount = question.kind === 'mount';
  return (
    <Frame
      title={mount ? 'Permit this notebook to access your Google Drive files?' : 'Grant access?'}
      onClose={() => question.answer(null)}
      buttons={
        <>
          <Pill tone='text' onClick={() => question.answer(null)}>
            {mount ? 'No thanks' : 'Cancel'}
          </Pill>
          <Pill onClick={() => question.answer(true)}>
            {mount ? 'Connect to Google Drive' : 'Grant access'}
          </Pill>
        </>
      }
    >
      <Note>
        {mount
          ? `This notebook is requesting access to your Google Drive files${account?.email ? ` (${account.email})` : ''}. Granting access to Google Drive will permit code executed in the notebook to modify files in your Google Drive. Make sure to review notebook code prior to allowing this access.`
          : `Notebook does not have access to the secret “${question.detail}”. Code in the notebook can read its value once you allow it.`}
      </Note>
    </Frame>
  );
}
