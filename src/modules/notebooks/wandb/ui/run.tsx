import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Copy, Download, EllipsisVertical, FileText, Folder, Search } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { useTextFile, vfs } from '@/kernel/vfs';
import { copyText } from '@/ui/code-block';
import { bytes, duration, fullDate } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { saveDownload } from '../../colab/engine/helpers';
import { diskOf } from '../engine/cloud';
import { RUN_COLOURS, showValue, summaryOf } from '../engine/series';
import { noteRun, useMe, useView } from '../engine/state';
import { Button, Empty, FIELD, FOCUS, Input, MENU, MENU_ITEM, MENU_LINE, State, Tag } from './kit';
import { Picture } from './media';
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
  const about = (name: string): string | undefined => {
    const value = run.about?.[name];
    return value ? String(value) : undefined;
  };
  const gpus = about('gpu_count');
  const memory = Number((run.about?.memory as { total?: string } | undefined)?.total);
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
    ['Hostname', about('host')],
    ['OS', about('os')],
    ['Python version', about('python')],
    [
      'Command',
      about('program') && (
        <span key='command' className='font-mono text-[13px]'>
          {[about('program'), ...((run.about?.args as string[] | undefined) ?? [])].join(' ')}
        </span>
      )
    ],
    [
      'System hardware',
      [
        gpus && `${gpus}x ${about('gpu')}`,
        about('cpu_count_logical') && `${about('cpu_count_logical')} vCPU`,
        memory > 0 && `${bytes(memory)} RAM`
      ]
        .filter(Boolean)
        .join(', ')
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
  const output = useTextFile(diskOf(run.id), '/output.log');
  const [query, setQuery] = useState('');
  const lines = useMemo(() => (output ?? '').replace(/\n$/, '').split('\n'), [output]);
  const shown = lines
    .map((text, i) => ({ text, n: i + 1 }))
    .filter(({ text }) => text.toLowerCase().includes(query.toLowerCase()));
  if (!output)
    return (
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <Empty title='No logs'>
          {output === undefined ? '' : 'The script has not printed anything while this run lasted.'}
        </Empty>
      </div>
    );
  return (
    <div className='flex min-h-0 flex-1 flex-col p-4'>
      <div className='mb-3 flex shrink-0 items-center gap-2'>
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
        <Button icon={Copy} aria-label='Copy logs' onClick={() => void copyText(output)} />
        <Button
          icon={Download}
          aria-label='Download logs'
          onClick={() => void saveDownload('output.log', new TextEncoder().encode(output))}
        />
      </div>
      <div className='min-h-0 flex-1 overflow-auto rounded-md border border-(--w-line) bg-(--w-card) py-2 font-mono text-[13px] leading-6'>
        {shown.slice(-3000).map(({ n, text }) => (
          <div key={n} className='flex gap-3 px-3 hover:bg-(--w-page)'>
            <span className='w-10 shrink-0 text-right text-(--w-faint) select-none'>{n}</span>
            <span className='min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]'>{text}</span>
          </div>
        ))}
        {!shown.length && <p className='px-3 font-source text-(--w-faint)'>No line contains “{query}”.</p>}
      </div>
    </div>
  );
}

interface RunFile {
  path: string;
  size: number;
  read: () => Promise<Uint8Array>;
}
const encoded = (path: string, text: string): RunFile => {
  const data = new TextEncoder().encode(text);
  return { path, size: data.length, read: () => Promise.resolve(data) };
};

/** The files W&B keeps of every run: what the script sent, and what the site writes about it. */
async function filesOf(run: Run): Promise<RunFile[]> {
  const sent = (await vfs.tree(diskOf(run.id)).catch(() => []))
    .filter(({ type }) => type === 'file')
    .map(({ path, size }) => ({
      path: path.slice(1),
      size,
      read: () => vfs.read(diskOf(run.id), path)
    }));
  const yaml = (value: unknown): string =>
    typeof value === 'string' ? JSON.stringify(value) : String(value);
  const config = Object.entries(run.config);
  return [
    ...(config.length
      ? [
          encoded(
            'config.yaml',
            config.map(([key, value]) => `${key}:\n    value: ${yaml(value)}\n`).join('')
          )
        ]
      : []),
    ...sent,
    ...(run.about ? [encoded('wandb-metadata.json', JSON.stringify(run.about, null, 2))] : []),
    encoded('wandb-summary.json', JSON.stringify(summaryOf(run)))
  ].sort((a, b) => a.path.localeCompare(b.path));
}

const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;

function FileView({ file }: { file: RunFile }): React.JSX.Element {
  const [data, setData] = useState<Uint8Array | null>();
  useEffect(() => {
    let alive = true;
    void file.read().then(
      (found) => alive && setData(found),
      () => alive && setData(null)
    );
    return () => void (alive = false);
  }, [file]);
  if (data === undefined) return <p className='p-3 text-(--w-faint)'>Loading</p>;
  if (data === null) return <p className='p-3 text-(--w-faint)'>This file cannot be read.</p>;
  if (PICTURE.test(file.path)) return <Picture data={data} path={file.path} className='max-h-[60cqh] p-3' />;
  return (
    <pre className='max-h-[60cqh] overflow-auto p-3 font-mono text-[13px] leading-5'>
      {data.subarray(0, 4000).includes(0)
        ? 'This is not a text file. Download it to look at it.'
        : new TextDecoder().decode(data.subarray(0, 200_000))}
    </pre>
  );
}

function Files({ run }: { run: Run }): React.JSX.Element {
  const [files, setFiles] = useState<RunFile[]>([]);
  useEffect(() => {
    let alive = true;
    void filesOf(run).then((found) => alive && setFiles(found));
    return () => void (alive = false);
  }, [run]);
  const [open, setOpen] = useState<string | null>(null);
  const file = files.find(({ path }) => path === open);
  const save = ({ path, read }: RunFile): void =>
    void read().then((data) => saveDownload(path.slice(path.lastIndexOf('/') + 1), data));
  return (
    <div className='min-h-0 flex-1 overflow-y-auto p-4 @3xl:p-6'>
      <div className='mx-auto max-w-4xl'>
        <nav aria-label='Folder' className='mb-3 flex min-w-0 items-center gap-2 text-sm'>
          <Folder size={16} className='shrink-0' />
          <button
            type='button'
            className={cn('rounded', file && 'text-(--w-link) hover:underline', FOCUS)}
            onClick={() => setOpen(null)}
          >
            root
          </button>
          {file && <span className='truncate'>/ {file.path}</span>}
        </nav>
        {file ? (
          <div className='rounded-md border border-(--w-line) bg-(--w-card)'>
            <div className='flex h-11 items-center border-b border-(--w-line) px-3'>
              <span className='min-w-0 flex-1 truncate font-semibold'>{file.path}</span>
              <Button tone='plain' icon={Download} aria-label='Download' onClick={() => save(file)} />
            </div>
            <FileView file={file} />
          </div>
        ) : (
          <ul className='rounded-md border border-(--w-line) bg-(--w-card)'>
            {files.map((item) => (
              <li key={item.path} className='flex items-center border-b border-(--w-line) pr-2 last:border-0'>
                <button
                  type='button'
                  onClick={() => setOpen(item.path)}
                  className={cn(
                    'flex h-11 min-w-0 flex-1 items-center gap-3 px-3 text-left hover:underline',
                    FOCUS
                  )}
                >
                  <FileText size={18} strokeWidth={1.6} className='shrink-0 text-(--w-faint)' />
                  <span className='min-w-0 flex-1 truncate'>{item.path}</span>
                  <span className='text-sm text-(--w-faint) tabular-nums'>{bytes(item.size)}</span>
                </button>
                <Button
                  tone='plain'
                  icon={Download}
                  aria-label={`Download ${item.path}`}
                  onClick={() => save(item)}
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
