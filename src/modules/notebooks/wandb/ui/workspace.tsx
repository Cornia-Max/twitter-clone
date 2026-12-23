import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ChevronRight, ChevronsLeft, Eye, EyeOff, ListTree, Plus, Search } from 'lucide-react';
import { Menu } from '@/ui/menu';
import { SYSTEM, systemPoints } from '../engine/runs';
import { finder, metricsOf, sectionsOf } from '../engine/series';
import { setView, useMe, useView } from '../engine/state';
import { useNow } from '@/kernel/clock';
import { ChartSettings, FilterControl, GroupControl, SortControl } from './controls';
import { Button, Count, Empty, FOCUS, Input, MENU, MENU_ITEM } from './kit';
import { MediaPanel, mediaKeys } from './media';
import { ChartPanel } from './panel';
import { groupsOf, linesOf, useListed } from './use-workspace';
import type { Run } from '../engine/runs';
import type { Line, WorkspaceView } from '../engine/series';
import type { Go } from './shell';

const toggled = (list: string[], id: string): string[] =>
  list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

function RunList({
  project,
  base,
  runs,
  view,
  go,
  onClose
}: {
  project: string;
  base: string;
  runs: Run[];
  view: WorkspaceView;
  go: Go;
  onClose: () => void;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const listed = useListed(runs, view, query);
  const hide = (ids: string[], hidden: boolean): void =>
    setView(project, {
      hidden: hidden ? [...new Set([...view.hidden, ...ids])] : view.hidden.filter((id) => !ids.includes(id))
    });
  const allHidden = listed.length > 0 && listed.every(({ id }) => view.hidden.includes(id));
  const eye = (ids: string[], name: string) => {
    const hidden = ids.every((id) => view.hidden.includes(id));
    const Icon = hidden ? EyeOff : Eye;
    return (
      <button
        type='button'
        aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
        aria-pressed={!hidden}
        onClick={() => hide(ids, !hidden)}
        className={cn('grid size-8 shrink-0 place-items-center rounded', hidden && 'text-(--w-faint)', FOCUS)}
      >
        <Icon size={18} strokeWidth={1.5} />
      </button>
    );
  };
  const row = (run: Run, inset = false) => (
    <li
      key={run.id}
      className={cn('flex h-11 items-center gap-1 pr-3 hover:bg-(--w-grey)', inset ? 'pl-6' : 'pl-2')}
    >
      {eye([run.id], run.name)}
      <button
        type='button'
        onClick={() => go(`${base}/runs/${run.id}`)}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-2.5 rounded text-left',
          view.hidden.includes(run.id) && 'opacity-50',
          FOCUS
        )}
      >
        <span
          className={cn('size-3.5 shrink-0 rounded-full', run.state === 'running' && 'animate-pulse')}
          style={{ background: run.color }}
        />
        <span className='truncate text-base'>{run.name}</span>
      </button>
    </li>
  );
  return (
    <aside className='flex min-h-0 shrink-0 flex-col border-(--w-line) bg-(--w-card) @max-3xl:max-h-[46%] @max-3xl:border-b @3xl:w-[281px] @3xl:border-r'>
      <div className='flex h-14 shrink-0 items-center gap-2 px-4'>
        <h2 className='text-xl font-semibold text-(--w-strong)'>Runs</h2>
        <Count>{runs.length}</Count>
        <span className='flex-1' />
        <Button tone='plain' icon={ChevronsLeft} aria-label='Hide the list of runs' onClick={onClose} />
      </div>
      <div className='shrink-0 px-4 pb-3'>
        <label className='relative block'>
          <Search size={18} strokeWidth={1.6} className='absolute top-[7px] left-2.5 text-(--w-faint)' />
          <Input
            aria-label='Search runs'
            placeholder='Search runs'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className='pr-9 pl-9'
          />
          <span
            aria-hidden
            title='Patterns work here'
            className='absolute top-1 right-1 rounded bg-(--w-on) px-1.5 font-mono text-sm leading-6 font-bold text-(--w-on-text)'
          >
            .*
          </span>
        </label>
        <div className='mt-2 flex gap-2'>
          <FilterControl project={project} view={view} runs={runs} />
          <GroupControl project={project} view={view} runs={runs} small />
          <SortControl project={project} view={view} runs={runs} small />
        </div>
      </div>
      <div className='flex h-11 shrink-0 items-center gap-1 border-y border-(--w-line) bg-(--w-page) pl-2 text-sm font-semibold'>
        <button
          type='button'
          aria-label={allHidden ? 'Show all runs' : 'Hide all runs'}
          className={cn('grid size-8 place-items-center rounded', FOCUS)}
          onClick={() =>
            hide(
              listed.map(({ id }) => id),
              !allHidden
            )
          }
        >
          {allHidden ? <EyeOff size={18} strokeWidth={1.5} /> : <Eye size={18} strokeWidth={1.5} />}
        </button>
        NAME <Count>{listed.length} listed</Count>
      </div>
      <ul className='min-h-0 flex-1 overflow-y-auto'>
        {view.group
          ? groupsOf(listed, view.group).map((group) => (
              <li key={group.id}>
                <div className='flex h-11 items-center gap-1 bg-(--w-page) pr-3 pl-2'>
                  {eye(
                    group.runs.map(({ id }) => id),
                    group.label
                  )}
                  <span className='size-3.5 shrink-0 rounded-full' style={{ background: group.color }} />
                  <span className='min-w-0 flex-1 truncate pl-1.5 font-semibold'>{group.label}</span>
                  <Count>{group.runs.length}</Count>
                </div>
                <ul>{group.runs.map((run) => row(run, true))}</ul>
              </li>
            ))
          : listed.map((run) => row(run))}
        {!listed.length && (
          <li className='px-4 py-3 text-(--w-faint)'>{runs.length ? 'No runs match.' : 'No runs yet.'}</li>
        )}
      </ul>
    </aside>
  );
}

interface PanelInfo {
  id: string;
  title: string;
  lines: Line[];
  system?: boolean;
  media?: boolean;
}

function Section({
  name,
  panels,
  closed,
  onToggle,
  children
}: {
  name: string;
  panels: number;
  closed: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const Icon = closed ? ChevronRight : ChevronDown;
  return (
    <section className='border-b border-(--w-line) px-4 last:border-0'>
      <h2>
        <button
          type='button'
          aria-expanded={!closed}
          onClick={onToggle}
          className={cn('flex h-12 items-center gap-3 rounded text-base', FOCUS)}
        >
          <Icon size={18} strokeWidth={1.6} /> {name} <Count>{panels}</Count>
        </button>
      </h2>
      {!closed && (
        <div className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] gap-4 pb-5'>
          {children}
        </div>
      )}
    </section>
  );
}

/** All charts of some runs: what they logged, and the use of their machines. */
export function Charts({
  project,
  runs,
  view
}: {
  project: string;
  runs: Run[];
  view: WorkspaceView;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const now = useNow(4000);
  const sections = useMemo(() => {
    const media = mediaKeys(runs);
    const logged = sectionsOf([...new Set([...metricsOf(runs), ...media])]).map(({ name, metrics }) => ({
      name,
      panels: metrics.map((metric): PanelInfo => ({
        id: metric,
        title: metric,
        lines: linesOf(runs, metric, view),
        media: media.includes(metric)
      }))
    }));
    const system = SYSTEM.map(({ metric, title }): PanelInfo => ({
      id: `system/${metric}`,
      title,
      system: true,
      lines: runs
        .map((run) => ({
          id: run.id,
          name: run.name,
          color: run.color,
          runs: 1,
          points: systemPoints(run, metric, now)
        }))
        .filter(({ points }) => points.some(({ y }) => y > 0))
    })).filter(({ lines }) => lines.length > 0);
    return system.length ? [...logged, { name: 'System', panels: system }] : logged;
  }, [runs, view, now]);
  const found = finder(query);
  const removed = sections.flatMap(({ panels }) => panels).filter(({ id }) => view.removed.includes(id));
  const set = (patch: Partial<WorkspaceView>): void => setView(project, patch);
  const shown = sections
    .map((section) => ({
      ...section,
      panels: section.panels.filter(({ id, title }) => !view.removed.includes(id) && found(title))
    }))
    .filter(({ panels }) => panels.length);
  return (
    <div className='min-h-0 flex-1 overflow-y-auto bg-(--w-bar)'>
      <div className='sticky top-0 z-10 flex gap-2 border-b border-(--w-line) bg-(--w-bar) px-4 py-4'>
        <label className='relative min-w-0 flex-1'>
          <Search size={18} strokeWidth={1.6} className='absolute top-[7px] left-2.5 text-(--w-faint)' />
          <Input
            aria-label='Search panels with regex'
            placeholder='Search panels with regex'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className='pl-9'
          />
        </label>
        <ChartSettings project={project} view={view} />
        <Menu
          align='end'
          label='Add panels'
          className={MENU}
          itemClassName={MENU_ITEM}
          trigger={
            <Button tone='primary' icon={Plus} aria-label='Add panels'>
              <span className='@max-3xl:hidden'>Add panels</span>
            </Button>
          }
          items={
            removed.length
              ? removed.map(({ id, title }) => ({
                  label: title,
                  onSelect: () => set({ removed: view.removed.filter((item) => item !== id) })
                }))
              : [{ label: 'Every logged metric has a panel', disabled: true, onSelect: () => undefined }]
          }
        />
      </div>
      {shown.map(({ name, panels }) => (
        <Section
          key={name}
          name={name}
          panels={panels.length}
          closed={view.closedSections.includes(name)}
          onToggle={() => set({ closedSections: toggled(view.closedSections, name) })}
        >
          {panels.map(({ id, title, lines, system, media }) =>
            media ? (
              <MediaPanel key={id} title={title} runs={runs} />
            ) : (
              <ChartPanel
                key={id}
                title={title}
                lines={lines}
                axis={system ? 'relative' : view.xAxis}
                smoothing={system ? 'none' : view.smoothing}
                amount={view.amount}
                showRaw={view.showRaw}
                logY={view.logY.includes(id)}
                yDomain={system && title.includes('(%)') ? [0, 100] : undefined}
                onLog={system ? undefined : () => set({ logY: toggled(view.logY, id) })}
                onRemove={() => set({ removed: [...view.removed, id] })}
              />
            )
          )}
        </Section>
      ))}
      {!shown.length && (
        <Empty title={query ? 'No panel matches' : 'No charts yet'}>
          {query
            ? 'Try another pattern.'
            : runs.length
              ? 'Charts appear with the first values these runs log.'
              : 'Charts appear here as soon as a run logs a value.'}
        </Empty>
      )}
    </div>
  );
}

export function Workspace({
  project,
  base,
  runs,
  go
}: {
  project: string;
  base: string;
  runs: Run[];
  go: Go;
}): React.JSX.Element {
  const view = useView(project);
  const me = useMe();
  const [list, setList] = useState(true);
  const [narrowList, setNarrowList] = useState(false);
  const listed = useListed(runs, view, '');
  const visible = useMemo(() => listed.filter(({ id }) => !view.hidden.includes(id)), [listed, view.hidden]);
  return (
    <>
      <div className='flex h-14 shrink-0 items-center gap-3 border-b border-(--w-line) bg-(--w-bar) px-4'>
        <Button
          icon={ListTree}
          aria-label='Show or hide the list of runs'
          className='@max-3xl:hidden'
          aria-pressed={list}
          onClick={() => setList(!list)}
        />
        <Button
          icon={ListTree}
          aria-label='Show or hide the list of runs'
          className='@3xl:hidden'
          aria-pressed={narrowList}
          onClick={() => setNarrowList(!narrowList)}
        />
        <h1 className='truncate text-xl font-semibold text-(--w-strong)'>{me?.displayName}’s workspace</h1>
        <span className='shrink-0 rounded-full bg-(--w-count) px-2.5 text-sm leading-6 @max-3xl:hidden'>
          Personal workspace
        </span>
      </div>
      {!runs.length ? (
        <div className='min-h-0 flex-1 overflow-y-auto p-5'>
          <Empty title='No runs in this project yet'>
            Runs that name <b className='text-(--w-strong)'>{project}</b> show up here while they are going.
          </Empty>
        </div>
      ) : (
        <div className='flex min-h-0 flex-1 flex-col @3xl:flex-row'>
          <div
            className={cn(
              'contents',
              !list && '@3xl:*:first:hidden',
              !narrowList && '@max-3xl:*:first:hidden'
            )}
          >
            <RunList
              project={project}
              base={base}
              runs={runs}
              view={view}
              go={go}
              onClose={() => {
                setList(false);
                setNarrowList(false);
              }}
            />
          </div>
          <Charts project={project} runs={visible} view={view} />
        </div>
      )}
    </>
  );
}
