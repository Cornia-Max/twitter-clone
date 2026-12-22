import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Copy, Download, EllipsisVertical, FileText, Folder, Search } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { bytes, duration, fullDate } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { saveDownload } from '../../colab/engine/helpers';
import { logsOf } from '../engine/runs';
import { RUN_COLOURS, showValue, summaryOf } from '../engine/series';
import { noteRun, useMe, useView } from '../engine/state';
import { Button, Empty, FIELD, FOCUS, Input, MENU, MENU_ITEM, MENU_LINE, State, Tag } from './kit';
import { DeleteRuns } from './table';
import { Charts } from './workspace';
import type { Run } from '../engine/runs';
import type { Go } from './shell';

const TABS = [
  ['charts', 'Charts'],
  ['overview', 'Overview'],
  ['logs', 'Logs'],
  ['files', 'Files']
] as const;
export type RunTab = (typeof TABS)[number][0];
export const isRunTab = (text: string | undefined): text is RunTab => TABS.some(([id]) => id === text);

function Pairs({
  title,
  pairs,
  empty
}: {
  title: string;
  pairs: [string, unknown][];
  empty: string;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const shown = pairs.filter(([key]) => key.toLowerCase().includes(query.toLowerCase()));
  return (
    <section className='min-w-0 rounded-md border border-(--w-line) bg-(--w-card) p-4'>
      <div className='mb-2 flex items-center gap-3'>
        <h2 className='flex-1 text-lg font-semibold text-(--w-strong)'>{title}</h2>
        {pairs.length > 8 && (
          <Input
            aria-label={`Search ${title}`}
            placeholder='Search keys'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className='max-w-40'
          />
        )}
      </div>
      {!pairs.length && <p className='text-(--w-faint)'>{empty}</p>}
      <dl>
        {shown.map(([key, value]) => (
          <div key={key} className='flex gap-4 border-t border-(--w-line) py-1.5 text-sm'>
            <dt className='min-w-0 flex-1 truncate font-semibold' title={key}>
              {key}
            </dt>
            <dd className='min-w-0 flex-1 font-mono text-[13px] [overflow-wrap:anywhere]'>
              {showValue(value as string)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Overview({ run, path }: { run: Run; path: string }): React.JSX.Element {
  const me = useMe();
  const now = useNow(1000);
  const [notes, setNotes] = useState(run.note.notes ?? '');
  const [tag, setTag] = useState('');
  const compute = tryService('compute');
  const machine = run.machineId ? compute?.machine(run.machineId) : undefined;
  const gpu = machine?.skuId ? compute?.sku(machine.skuId)?.name : undefined;
  const facts: [string, React.ReactNode][] = [
    ['Author', me?.displayName],
    ['State', <State key='state' state={run.state} />],
    ['Start time', fullDate(run.startedAt)],
    ['Runtime', duration((run.finishedAt ?? now) - run.startedAt)],
    [
      'Run path',
      <span key='path' className='font-mono text-[13px]'>
        {path}
      </span>
    ],
    ['Group', run.group],
    ['Hostname', machine?.name],
    [
      'System hardware',
      machine &&
        `${machine.gpuCount ? `${machine.gpuCount}x ${gpu ?? 'GPU'}, ` : ''}${machine.vcpus} vCPU, ${machine.ramGb} GB RAM`
    ]
  ];
  const tags = run.note.tags ?? [];
  return (
    <div className='min-h-0 flex-1 overflow-y-auto p-4 @3xl:p-6'>
      <div className='mx-auto grid max-w-6xl gap-4 @5xl:grid-cols-2'>
        <section className='rounded-md border border-(--w-line) bg-(--w-card) p-4 @5xl:col-span-2'>
          <label className='grid gap-1 text-sm font-semibold'>
            Notes
            <textarea
              rows={2}
              value={notes}
              placeholder='What makes this run special?'
              onChange={(event) => {
                setNotes(event.target.value);
                noteRun(run.id, { notes: event.target.value });
              }}
              className={cn(FIELD, 'field-sizing-content h-auto min-h-16 resize-none py-1.5 font-normal')}
            />
          </label>
          <form
            className='mt-3 flex flex-wrap items-center gap-1.5'
            onSubmit={(event) => {
              event.preventDefault();
              if (tag.trim()) noteRun(run.id, { tags: [...new Set([...tags, tag.trim()])] });
              setTag('');
            }}
          >
            <span className='mr-1 text-sm font-semibold'>Tags</span>
            {tags.map((item) => (
              <Tag
                key={item}
                onRemove={() => noteRun(run.id, { tags: tags.filter((other) => other !== item) })}
              >
                {item}
              </Tag>
            ))}
            <Input
              aria-label='Add a tag'
              placeholder='+ Add tag'
              value={tag}
              maxLength={40}
              onChange={(event) => setTag(event.target.value)}
              className='h-7 max-w-28'
            />
          </form>
          <dl className='mt-4 grid gap-x-8 @3xl:grid-cols-2'>
            {facts
              .filter(([, value]) => value)
              .map(([name, value]) => (
                <div key={name} className='flex min-h-9 items-center gap-4 border-t border-(--w-line) py-1'>
                  <dt className='w-32 shrink-0 text-sm font-semibold'>{name}</dt>
                  <dd className='min-w-0 [overflow-wrap:anywhere]'>{value}</dd>
                </div>
              ))}
          </dl>
        </section>
        <Pairs
          title='Config'
          pairs={Object.entries(run.config)}
          empty='The script passed no settings to wandb.init().'
        />
        <Pairs title='Summary' pairs={Object.entries(summaryOf(run))} empty='Nothing has been logged yet.' />
      </div>
    </div>
  );
}

function Logs({ run }: { run: Run }): React.JSX.Element {
  const now = useNow(2000);
  const [query, setQuery] = useState('');
  const [stamps, setStamps] = useState(true);
  const lines = useMemo(() => logsOf(run, now), [run, now]);
  const shown = lines
    .map((line, i) => ({ ...line, n: i + 1 }))
    .filter(({ text }) => text.toLowerCase().includes(query.toLowerCase()));
  const all = (): string => lines.map(({ text }) => text).join('\n');
  if (!lines.length)
    return (
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <Empty title='No logs'>
          {run.machineId
            ? 'The machine printed nothing to its log while this run lasted.'
            : 'This run did not say which machine it ran on.'}
        </Empty>
      </div>
    );
  return (
    <div className='flex min-h-0 flex-1 flex-col p-4'>
      <div className='mb-3 flex shrink-0 items-center gap-2'>
        <label className='flex items-center gap-2 text-sm whitespace-nowrap'>
          <input
            type='checkbox'
            checked={stamps}
            onChange={(event) => setStamps(event.target.checked)}
            className='size-4 accent-(--w-primary)'
          />{' '}
          Timestamps
        </label>
        <label className='relative min-w-0 flex-1'>
          <Search size={18} strokeWidth={1.6} className='absolute top-[7px] left-2.5 text-(--w-faint)' />
          <Input
            aria-label='Search logs'
            placeholder='Search'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className='pl-9'
          />
        </label>
        <Button icon={Copy} aria-label='Copy logs' onClick={() => void copyText(all())} />
        <Button
          icon={Download}
          aria-label='Download logs'
          onClick={() => void saveDownload('output.log', new TextEncoder().encode(`${all()}\n`))}
        />
      </div>
      <div className='min-h-0 flex-1 overflow-auto rounded-md border border-(--w-line) bg-(--w-card) py-2 font-mono text-[13px] leading-6'>
        {shown.slice(-3000).map(({ n, at, text }) => (
          <div key={n} className='flex gap-3 px-3 hover:bg-(--w-page)'>
            <span className='w-10 shrink-0 text-right text-(--w-faint) select-none'>{n}</span>
            {stamps && (
              <span className='shrink-0 self-start rounded bg-(--w-count) px-1 text-xs leading-5 whitespace-nowrap text-(--w-quiet) @max-3xl:hidden'>
                {new Date(at).toISOString().slice(0, 19).replace('T', ' ')}
              </span>
            )}
            <span className='min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]'>{text}</span>
          </div>
        ))}
        {!shown.length && <p className='px-3 font-source text-(--w-faint)'>No line contains “{query}”.</p>}
      </div>
    </div>
  );
}

/** The files W&B keeps of every run, made from what is known about it. */
function filesOf(run: Run, now: number): { name: string; text: string }[] {
  const yaml = (value: unknown): string =>
    typeof value === 'string' ? JSON.stringify(value) : String(value);
  const log = logsOf(run, now);
  const machine = run.machineId ? tryService('compute')?.machine(run.machineId) : undefined;
  const files = [
    {
      name: 'config.yaml',
      text: Object.entries(run.config)
        .map(([key, value]) => `${key}:\n    value: ${yaml(value)}`)
        .join('\n')
    },
    { name: 'output.log', text: log.map(({ text }) => text).join('\n') },
    {
      name: 'wandb-metadata.json',
      text: JSON.stringify(
        {
          startedAt: new Date(run.startedAt).toISOString(),
          host: machine?.name,
          gpu_count: machine?.gpuCount,
          cpu_count: machine?.vcpus,
          memory: machine && { total: machine.ramGb * 1024 ** 3 }
        },
        null,
        2
      )
    },
    { name: 'wandb-summary.json', text: JSON.stringify(summaryOf(run)) },
    {
      name: 'wandb-history.jsonl',
      text: run.history
        .map(({ step, at, values }) => JSON.stringify({ _step: step, _timestamp: at / 1000, ...values }))
        .join('\n')
    }
  ];
  return files.filter(({ text }) => text);
}

function Files({ run }: { run: Run }): React.JSX.Element {
  const now = useNow(5000);
  const files = useMemo(() => filesOf(run, now), [run, now]);
  const [open, setOpen] = useState<string | null>(null);
  const file = files.find(({ name }) => name === open);
  return (
    <div className='min-h-0 flex-1 overflow-y-auto p-4 @3xl:p-6'>
      <div className='mx-auto max-w-4xl'>
        <nav aria-label='Folder' className='mb-3 flex items-center gap-2 text-sm'>
          <Folder size={16} />
          <button
            type='button'
            className={cn('rounded', file && 'text-(--w-link) hover:underline', FOCUS)}
            onClick={() => setOpen(null)}
          >
            root
          </button>
          {file && <> / {file.name}</>}
        </nav>
        {file ? (
          <div className='rounded-md border border-(--w-line) bg-(--w-card)'>
            <div className='flex h-11 items-center border-b border-(--w-line) px-3'>
              <span className='flex-1 font-semibold'>{file.name}</span>
              <Button
                tone='plain'
                icon={Download}
                aria-label='Download'
                onClick={() => void saveDownload(file.name, new TextEncoder().encode(file.text))}
              />
            </div>
            <pre className='max-h-[60cqh] overflow-auto p-3 font-mono text-[13px] leading-5'>
              {file.text.slice(0, 200_000)}
            </pre>
          </div>
        ) : (
          <ul className='rounded-md border border-(--w-line) bg-(--w-card)'>
            {files.map(({ name, text }) => (
              <li key={name} className='flex items-center border-b border-(--w-line) pr-2 last:border-0'>
                <button
                  type='button'
                  onClick={() => setOpen(name)}
                  className={cn(
                    'flex h-11 min-w-0 flex-1 items-center gap-3 px-3 text-left hover:underline',
                    FOCUS
                  )}
                >
                  <FileText size={18} strokeWidth={1.6} className='shrink-0 text-(--w-faint)' />
                  <span className='min-w-0 flex-1 truncate'>{name}</span>
                  <span className='text-sm text-(--w-faint) tabular-nums'>
                    {bytes(new TextEncoder().encode(text).length)}
                  </span>
                </button>
                <Button
                  tone='plain'
                  icon={Download}
                  aria-label={`Download ${name}`}
                  onClick={() => void saveDownload(name, new TextEncoder().encode(text))}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function RunPage({
  run,
  base,
  entity,
  tab,
  go
}: {
  run: Run;
  base: string;
  entity: string;
  tab: RunTab;
  go: Go;
}): React.JSX.Element {
  const view = useView(run.project);
  const [name, setName] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const only = useMemo(() => [run], [run]);
  const rename = (): void => {
    if (name?.trim()) noteRun(run.id, { name: name.trim() });
    setName(null);
  };
  return (
    <>
      <div className='shrink-0 border-b border-(--w-line) bg-(--w-bar) px-4 pt-3'>
        <div className='flex items-center gap-2.5'>
          <Button tone='plain' icon={ArrowLeft} aria-label='Back to the workspace' onClick={() => go(base)} />
          <label
            className='relative size-3.5 shrink-0 overflow-hidden rounded-full'
            style={{ background: run.color }}
          >
            <select
              aria-label='Colour of this run'
              value={run.color}
              onChange={(event) => noteRun(run.id, { color: event.target.value })}
              className='absolute inset-0 cursor-pointer opacity-0'
            >
              {[...new Set([run.color, ...RUN_COLOURS])].map((colour) => (
                <option key={colour} value={colour}>
                  {colour}
                </option>
              ))}
            </select>
          </label>
          {name === null ? (
            <h1
              className='min-w-0 truncate text-xl font-semibold text-(--w-strong)'
              onDoubleClick={() => setName(run.name)}
            >
              {run.name}
            </h1>
          ) : (
            <Input
              autoFocus
              aria-label='Run name'
              value={name}
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
              onBlur={rename}
              onKeyDown={(event) =>
                event.key === 'Enter' ? rename() : event.key === 'Escape' && setName(null)
              }
              className='max-w-80'
            />
          )}
          <State state={run.state} />
          <span className='flex-1' />
          <Menu
            align='end'
            label='Run actions'
            className={MENU}
            itemClassName={MENU_ITEM}
            dividerClassName={MENU_LINE}
            trigger={<Button tone='plain' icon={EllipsisVertical} aria-label='Run actions' />}
            items={[
              { label: 'Rename', onSelect: () => setTimeout(() => setName(run.name), 0) },
              { label: 'Copy run path', onSelect: () => void copyText(`${entity}/${run.project}/${run.id}`) },
              Boolean(run.machineId) && {
                label: 'Show the machine',
                onSelect: () => openApp('runpod', `/pods/${run.machineId}`)
              },
              'divider',
              { label: 'Delete run', danger: true, onSelect: () => setDeleting(true) }
            ]}
          />
        </div>
        <div role='tablist' aria-label='Run' className='mt-1 flex gap-5 pl-1'>
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={tab === id}
              onClick={() =>
                go(`${base}/runs/${run.id}${id === 'charts' ? '' : `/${id}`}`, { replace: true })
              }
              className={cn(
                'h-10 border-b-2 px-1 text-base',
                tab === id
                  ? 'border-(--w-primary) font-semibold text-(--w-strong)'
                  : 'border-transparent hover:border-(--w-edge)',
                FOCUS
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'charts' && <Charts project={run.project} runs={only} view={{ ...view, group: '' }} />}
      {tab === 'overview' && <Overview key={run.id} run={run} path={`${entity}/${run.project}/${run.id}`} />}
      {tab === 'logs' && <Logs run={run} />}
      {tab === 'files' && <Files run={run} />}
      {deleting && (
        <DeleteRuns
          runs={only}
          onClose={() => setDeleting(false)}
          onDone={() => go(base, { replace: true })}
        />
      )}
    </>
  );
}
