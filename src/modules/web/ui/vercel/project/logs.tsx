import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, CircleStop, Filter, Play, RefreshCw, Search, X } from 'lucide-react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { useRuntimeLogs } from '../../../engine';
import { Button, IconButton, Input, ring, Select } from '../kit/controls';
import { shortId } from '../kit/status';
import { CopyIcon } from '../kit/surface';
import { requestsOf } from '../engine/requests';
import { publicHost, useNav } from '../nav';
import type { HostingProject, RuntimeLog } from '@/contracts/web';

const WINDOWS = [
  { value: '30', label: 'Past 30 minutes', ms: 30 * MINUTE },
  { value: '60', label: 'Past hour', ms: HOUR },
  { value: '720', label: 'Past 12 hours', ms: 12 * HOUR },
  { value: '1440', label: 'Past day', ms: DAY },
  { value: '10080', label: 'Past week', ms: 7 * DAY }
] as const;
type Window = (typeof WINDOWS)[number]['value'];
const BARS = 72;

type Group = 'level' | 'status' | 'source' | 'method' | 'path';
const GROUPS: { id: Group; name: string; of: (log: RuntimeLog) => string | undefined }[] = [
  {
    id: 'level',
    name: 'Contains Level',
    of: (l) => (l.level === 'info' ? undefined : l.level === 'error' ? 'Error' : 'Warning')
  },
  { id: 'status', name: 'Status Code', of: (l) => l.status?.toString() },
  {
    id: 'source',
    name: 'Resource',
    of: (l) => ({ function: 'Function', edge: 'Edge', browser: 'Browser' })[l.source]
  },
  { id: 'method', name: 'Request Method', of: (l) => l.method },
  { id: 'path', name: 'Request Path', of: (l) => l.path }
];

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit' });
const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function LogsPage({
  project,
  level
}: {
  project: HostingProject;
  level: string | null;
}): React.JSX.Element {
  const { go, project: page } = useNav();
  const all = useRuntimeLogs(project.id);
  const tick = useNow(2000);
  const [live, setLive] = useState(true);
  const [frozen, setFrozen] = useState(tick);
  const now = live ? tick : frozen;
  const [span, setSpan] = useState<Window>('1440');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<Group>>(new Set(['level', 'status']));
  const [chosen, setChosen] = useState<Partial<Record<Group, string[]>>>(
    level === 'error' ? { level: ['Error'] } : {}
  );
  const [filters, setFilters] = useState(false);
  const [shown, setShown] = useState<string>();
  const width = WINDOWS.find(({ value }) => value === span)!.ms;
  const inTime = useMemo(
    () => requestsOf(all.filter(({ at }) => at > now - width && at <= now)),
    [all, now, width]
  );
  const wanted = query.trim().toLowerCase();
  const found = inTime.filter(
    (log) =>
      (!wanted ||
        `${log.path} ${log.lines.map((line) => line.message).join(' ')} ${log.method ?? ''} ${log.status ?? ''}`
          .toLowerCase()
          .includes(wanted)) &&
      GROUPS.every(({ id, of }) => !chosen[id]?.length || chosen[id].includes(of(log) ?? ''))
  );
  const bars = useMemo(() => {
    const list = Array.from({ length: BARS }, () => ({ all: 0, bad: 0 }));
    for (const { at, level: l } of found) {
      const bar = list[Math.min(BARS - 1, Math.floor(((at - (now - width)) / width) * BARS))];
      bar.all++;
      if (l === 'error') bar.bad++;
    }
    return list;
  }, [found, now, width]);
  const top = Math.max(1, ...bars.map((b) => b.all));
  const host = publicHost(project);
  const active = Object.values(chosen).some((list) => list.length);
  const detail = found.find(({ id }) => id === shown);

  const column = (
    <div className='space-y-1 p-4'>
      <div className='flex h-8 items-center justify-between'>
        <h2 className='font-medium'>Filters</h2>
        <Button
          size='small'
          look='secondary'
          disabled={!active && span === '1440'}
          onClick={() => {
            setChosen({});
            setSpan('1440');
          }}
        >
          Reset
        </Button>
      </div>
      <p className='pt-3 pb-1 font-medium'>Timeline</p>
      <Select label='Timeline' value={span} onChange={setSpan} options={[...WINDOWS]} className='w-full' />
      {GROUPS.map(({ id, name, of }) => {
        const counts = new Map<string, number>();
        for (const log of inTime) {
          const value = of(log);
          if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
        }
        for (const value of chosen[id] ?? []) if (!counts.has(value)) counts.set(value, 0);
        const expanded = open.has(id);
        return (
          <div key={id} className='pt-2'>
            <button
              type='button'
              aria-expanded={expanded}
              onClick={() => {
                const next = new Set(open);
                if (!next.delete(id)) next.add(id);
                setOpen(next);
              }}
              className={cn(ring, 'flex h-9 w-full items-center gap-2 rounded-md font-medium')}
            >
              <ChevronDown size={16} className={cn('transition-transform', !expanded && '-rotate-90')} />
              {name}
            </button>
            {expanded && (
              <div className='mt-1 overflow-hidden rounded-md bg-(--card) shadow-[0_0_0_1px_var(--edge)]'>
                {!counts.size && <p className='px-3 py-2.5 text-(--muted)'>Nothing in this time.</p>}
                {[...counts]
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 8)
                  .map(([value, n]) => (
                    <label
                      key={value}
                      className='flex h-9 cursor-pointer items-center gap-2.5 px-3 not-first:border-t not-first:border-(--edge)'
                    >
                      <input
                        type='checkbox'
                        checked={!!chosen[id]?.includes(value)}
                        onChange={({ target }) =>
                          setChosen({
                            ...chosen,
                            [id]: target.checked
                              ? [...(chosen[id] ?? []), value]
                              : (chosen[id] ?? []).filter((v) => v !== value)
                          })
                        }
                        className='size-4 accent-(--ink)'
                      />
                      <span className='min-w-0 flex-1 truncate text-(--soft)'>{value}</span>
                      <span className='rounded-full bg-(--hover) px-2 text-xs leading-5 tabular-nums'>
                        {n}
                      </span>
                    </label>
                  ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className='flex h-full'>
      <aside
        className={cn(
          'w-[280px] shrink-0 overflow-y-auto border-r border-(--edge)',
          filters ? 'hidden' : 'hidden @5xl:block'
        )}
      >
        {column}
      </aside>
      <div className='relative flex min-w-0 flex-1 flex-col'>
        <div className='flex gap-2 p-3'>
          <IconButton
            label='Filters'
            aria-pressed={filters}
            onClick={() => setFilters(!filters)}
            className={cn('size-10! shadow-[0_0_0_1px_var(--edge)]', active && 'text-(--blue-ink)!')}
          >
            <Filter size={16} />
          </IconButton>
          <Input
            type='search'
            size='large'
            value={query}
            before={<Search size={16} />}
            placeholder='Search logs…'
            aria-label='Search logs'
            className='flex-1 text-sm!'
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type='button'
            aria-pressed={live}
            onClick={() => {
              setFrozen(tick);
              setLive(!live);
            }}
            className={cn(
              ring,
              'flex h-10 items-center gap-2 rounded-md px-3 font-medium',
              live
                ? 'text-(--blue-ink) shadow-[0_0_0_1px_var(--blue)]'
                : 'text-(--ink) shadow-[0_0_0_1px_var(--edge)] hover:bg-(--hover)'
            )}
          >
            {live ? <CircleStop size={16} /> : <Play size={14} />} Live
          </button>
          <IconButton
            label='Refresh'
            disabled={live}
            onClick={() => setFrozen(tick)}
            className='hidden size-10! shadow-[0_0_0_1px_var(--edge)] @lg:grid'
          >
            <RefreshCw size={16} />
          </IconButton>
        </div>
        {filters && (
          <div className='absolute inset-x-0 top-16 bottom-0 z-10 overflow-y-auto border-t border-(--edge) bg-(--page) @5xl:hidden'>
            {column}
            <div className='sticky bottom-0 border-t border-(--edge) bg-(--page) p-4'>
              <Button className='w-full' onClick={() => setFilters(false)}>
                Show {found.length} Logs
              </Button>
            </div>
          </div>
        )}
        <div className='px-3 pb-2'>
          <div className='flex h-8 items-end gap-0.5 border-b border-(--edge)' aria-hidden>
            {bars.map((bar, i) => (
              <span
                key={i}
                className='flex min-w-0 flex-1 flex-col justify-end bg-(--edge)'
                style={{ height: bar.all ? `${Math.max(8, (bar.all / top) * 100)}%` : 0 }}
              >
                <span
                  className='block bg-[#e5484d]'
                  style={{ height: `${(bar.bad / (bar.all || 1)) * 100}%` }}
                />
              </span>
            ))}
          </div>
          <div className='mt-1 flex justify-between text-[11px] text-(--muted) tabular-nums'>
            {[1, 2 / 3, 1 / 3, 0].map((part) => (
              <span key={part}>
                {width > DAY ? MONTH.format(now - width * part) : CLOCK.format(now - width * part)}
              </span>
            ))}
          </div>
        </div>
        <div className='min-h-0 flex-1 overflow-auto border-t border-(--edge)'>
          <table className='w-full min-w-[680px] table-fixed text-left'>
            <colgroup>
              <col className='w-[176px]' />
              <col className='w-[92px]' />
              <col className='hidden w-[168px] @5xl:table-column' />
              <col className='w-[24%]' />
              <col />
            </colgroup>
            <thead className='sticky top-0 z-1 bg-(--page) text-[13px] text-(--muted)'>
              <tr className='h-9 [&>th]:font-normal'>
                <th className='pl-4'>Time</th>
                <th>Status</th>
                <th className='hidden @5xl:table-cell'>Host</th>
                <th>Request</th>
                <th>Messages</th>
              </tr>
            </thead>
            <tbody className='font-[family-name:var(--mono)] text-xs'>
              {live && (
                <tr className='h-8 bg-(--blue-soft) text-(--blue-ink)'>
                  <td colSpan={5} className='pl-4 font-[family-name:var(--font)] font-medium'>
                    <span className='flex items-center gap-2'>
                      <Play size={11} fill='currentColor' /> Live Mode
                    </span>
                  </td>
                </tr>
              )}
              {found.slice(0, 250).map((log) => (
                <tr
                  key={log.id}
                  tabIndex={0}
                  aria-selected={shown === log.id}
                  onClick={() => setShown(shown === log.id ? undefined : log.id)}
                  onKeyDown={(event) => event.key === 'Enter' && setShown(log.id)}
                  className={cn(
                    'h-8 cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--blue)',
                    shown === log.id
                      ? 'bg-(--chosen)'
                      : log.level === 'error'
                        ? 'bg-(--red-soft)'
                        : log.level === 'warning'
                          ? 'bg-(--amber-soft)'
                          : 'even:bg-(--hover)/40 hover:bg-(--hover)'
                  )}
                >
                  <td className='pl-4 whitespace-nowrap'>
                    <span className='text-(--faint) uppercase'>{MONTH.format(log.at)}</span>{' '}
                    {CLOCK.format(log.at)}
                    <span className='text-(--faint)'>
                      .{String(Math.floor((log.at % 1000) / 10)).padStart(2, '0')}
                    </span>
                  </td>
                  <td className='whitespace-nowrap'>
                    <span className='text-(--muted)'>
                      {log.method ?? (log.source === 'browser' ? 'LOG' : '')}
                    </span>{' '}
                    <span
                      className={
                        !log.status || log.status < 400
                          ? 'text-(--green-ink)'
                          : log.status < 500
                            ? 'text-(--amber-ink)'
                            : 'text-(--red-ink)'
                      }
                    >
                      {log.status}
                    </span>
                  </td>
                  <td className='hidden truncate pr-3 text-(--muted) @5xl:table-cell'>{host}</td>
                  <td className='truncate pr-3'>{log.path}</td>
                  <td
                    className={cn(
                      'truncate pr-3',
                      log.level === 'error' ? 'text-(--red-ink)' : 'text-(--muted)'
                    )}
                  >
                    {log.message}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!found.length && (
            <div className='px-6 py-14 text-center'>
              <h3 className='font-medium'>{all.length ? 'No logs match' : 'No logs yet'}</h3>
              <p className='mx-auto mt-1.5 max-w-sm leading-6 text-(--muted)'>
                {all.length
                  ? 'Choose a longer time or remove a filter.'
                  : 'Function calls, console output and errors of your live site appear here as they happen.'}
              </p>
            </div>
          )}
        </div>
        {detail && (
          <section
            aria-label='Log details'
            className='max-h-1/2 shrink-0 overflow-y-auto border-t border-(--edge) bg-(--card) p-4'
          >
            <div className='flex items-center gap-2'>
              <h3 className='min-w-0 flex-1 truncate font-[family-name:var(--mono)] text-[13px] font-medium'>
                {detail.method} {detail.path}
              </h3>
              <CopyIcon text={detail.lines.map(({ message }) => message).join('\n')} label='Copy messages' />
              <IconButton label='Close details' onClick={() => setShown(undefined)}>
                <X size={16} />
              </IconButton>
            </div>
            <dl className='mt-2 flex flex-wrap gap-x-8 gap-y-2 text-[13px]'>
              {[
                ['Status', detail.status],
                ['Resource', { function: 'Function', edge: 'Edge', browser: 'Browser' }[detail.source]],
                ['Duration', detail.durationMs !== undefined && `${Math.round(detail.durationMs)}ms`]
              ].map(
                ([label, value]) =>
                  value && (
                    <div key={label as string} className='flex gap-2'>
                      <dt className='text-(--muted)'>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  )
              )}
              <div className='flex gap-2'>
                <dt className='text-(--muted)'>Deployment</dt>
                <dd>
                  <button
                    type='button'
                    className={cn(
                      ring,
                      'rounded-sm font-[family-name:var(--mono)] text-(--blue-ink) hover:underline'
                    )}
                    onClick={() => go(page(project, shortId(detail.deploymentId)))}
                  >
                    {shortId(detail.deploymentId)}
                  </button>
                </dd>
              </div>
            </dl>
            {!detail.lines.length && <p className='mt-3 text-[13px] text-(--muted)'>No console output.</p>}
            {detail.lines.length > 0 && (
              <ul className='mt-3 overflow-hidden rounded-md bg-(--hover) font-[family-name:var(--mono)] text-xs leading-5'>
                {detail.lines.map((line) => (
                  <li
                    key={line.id}
                    className={cn(
                      'flex gap-3 px-3 py-1.5',
                      line.level === 'error' && 'bg-(--red-soft) text-(--red-ink)',
                      line.level === 'warning' && 'bg-(--amber-soft) text-(--amber-ink)'
                    )}
                  >
                    <span className='shrink-0 text-(--faint)'>{CLOCK.format(line.at)}</span>
                    <span className='min-w-0 wrap-anywhere whitespace-pre-wrap'>{line.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
