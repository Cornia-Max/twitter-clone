import { useEffect, useState } from 'react';
import cn from 'clsx';
import { timeAgo } from '@/ui/format';
import { useLongPress } from '@/ui/gestures';
import { ContextMenu, Menu } from '@/ui/menu';
import { copyText } from '@/ui/code-block';
import { notice } from '../../engine/ask';
import { run } from '../../engine/commands';
import { blocked, commitMessage } from '../../engine/copilot';
import {
  commit,
  discard,
  filesOfCommit,
  history,
  push,
  stage,
  switchBranch,
  sync,
  unstage
} from '../../engine/git';
import { act, LETTER_COLOUR, refresh, scm, useScm } from '../../engine/scm';
import { inFolder, trouble } from '../../engine/folders';
import { sh } from '../../engine/sh';
import { code } from '../../engine/state';
import { openFile, openTab } from '../../engine/tabs';
import { FileIcon } from '../file-icon';
import { Icon } from '../icon';
import { Button, Empty, MENU, MENU_ITEM, Tool } from '../kit';
import { Section, SideTitle } from './section';
import type { Change, GitState, LogEntry } from '../../engine/git';
import type { Folder } from '../../engine/types';
import type { MenuEntry } from '@/ui/menu';

type Kind = 'staged' | 'changes' | 'conflicts';

function openChange(folder: Folder, change: Change, kind: Kind): void {
  const path = inFolder(folder, change.path);
  if (kind === 'conflicts' || (kind === 'changes' && change.letter === 'U'))
    return openFile(path, { preview: true });
  openTab(
    kind === 'staged'
      ? { kind: 'diff', path, from: 'HEAD', to: ':', label: 'Index', preview: true }
      : { kind: 'diff', path, from: ':', to: '', label: 'Working Tree', preview: true }
  );
}

function ChangeRow({
  folder,
  change,
  kind,
  state
}: {
  folder: Folder;
  change: Change;
  kind: Kind;
  state: GitState;
}): React.JSX.Element {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const press = useLongPress(setMenu);
  const name = change.path.slice(change.path.lastIndexOf('/') + 1);
  const toStage = (): void => void act(folder, 'stage', () => stage(folder, [change.path]));
  const toUnstage = (): void =>
    void act(folder, 'unstage', () => unstage(folder, [change.path], state.empty));
  const drop = (): void => void act(folder, 'discard', () => discard(folder, [change]));
  const items: MenuEntry[] = [
    { label: 'Open Changes', onSelect: () => openChange(folder, change, kind) },
    change.letter !== 'D' && { label: 'Open File', onSelect: () => openFile(inFolder(folder, change.path)) },
    'divider',
    kind === 'staged'
      ? { label: 'Unstage Changes', onSelect: toUnstage }
      : { label: 'Stage Changes', onSelect: toStage },
    kind === 'changes' && { label: 'Discard Changes', onSelect: drop },
    'divider',
    { label: 'Copy Path', onSelect: () => void copyText(change.path) }
  ];
  return (
    <div
      {...press}
      className='group/row flex h-[22px] items-center gap-1 pr-2 pl-5 text-[13px] hover:bg-(--v-hover) pointer-coarse:h-9'
    >
      <button
        type='button'
        onClick={() => openChange(folder, change, kind)}
        title={change.path}
        className='flex h-full min-w-0 flex-1 items-center gap-1.5 text-left'
      >
        <FileIcon name={name} />
        <span
          className={cn('shrink-0', change.letter === 'D' && 'line-through')}
          style={{ color: LETTER_COLOUR[change.letter] }}
        >
          {name}
        </span>
        <span className='min-w-0 truncate text-xs text-(--v-dim)'>
          {change.path.slice(0, -name.length - 1)}
        </span>
      </button>
      <span className='hidden group-focus-within/row:flex group-hover/row:flex pointer-coarse:flex'>
        <Tool
          icon='go-to-file'
          label={`Open File ${name}`}
          className='pointer-coarse:hidden'
          onClick={() => openFile(inFolder(folder, change.path))}
        />
        {kind === 'changes' && <Tool icon='discard' label={`Discard Changes in ${name}`} onClick={drop} />}
        {kind === 'staged' ? (
          <Tool icon='remove' label={`Unstage ${name}`} onClick={toUnstage} />
        ) : (
          <Tool icon='add' label={`Stage ${name}`} onClick={toStage} />
        )}
      </span>
      <span className='w-4 shrink-0 text-center' style={{ color: LETTER_COLOUR[change.letter] }}>
        {change.letter}
      </span>
      <ContextMenu
        at={menu}
        onClose={() => setMenu(null)}
        items={items}
        className={MENU}
        itemClassName={MENU_ITEM}
        dividerClassName='my-1 h-px bg-(--v-widget-line)'
      />
    </div>
  );
}

function Changes({
  folder,
  title,
  list,
  kind,
  state
}: {
  folder: Folder;
  title: string;
  list: Change[];
  kind: Kind;
  state: GitState;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(true);
  if (!list.length && kind !== 'changes') return null;
  const paths = list.map(({ path }) => path);
  return (
    <div>
      <div className='group/head flex h-[22px] items-center pr-2 pl-1 text-[13px] hover:bg-(--v-hover) pointer-coarse:h-9'>
        <button
          type='button'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='flex h-full flex-1 items-center gap-1 text-left'
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} />
          {title}
        </button>
        {list.length > 0 && (
          <span className='hidden group-focus-within/head:flex group-hover/head:flex pointer-coarse:flex'>
            {kind === 'changes' && (
              <Tool
                icon='discard'
                label='Discard All Changes'
                onClick={() => void act(folder, 'discard', () => discard(folder, list))}
              />
            )}
            {kind === 'staged' ? (
              <Tool
                icon='remove'
                label='Unstage All Changes'
                onClick={() => void act(folder, 'unstage', () => unstage(folder, paths, state.empty))}
              />
            ) : (
              <Tool
                icon='add'
                label={`Stage All ${title}`}
                onClick={() => void act(folder, 'stage', () => stage(folder, paths))}
              />
            )}
          </span>
        )}
        <span className='ml-1 grid h-4 min-w-4 place-items-center rounded-full bg-(--v-button) px-1 text-[10px]'>
          {list.length}
        </span>
      </div>
      {open &&
        list
          .slice(0, 500)
          .map((change) => (
            <ChangeRow key={change.path} folder={folder} change={change} kind={kind} state={state} />
          ))}
      {open && list.length > 500 && (
        <p className='px-5 py-1 text-xs text-(--v-dim)'>{list.length - 500} more files are not listed.</p>
      )}
    </div>
  );
}

function CommitBox({ folder, state }: { folder: Folder; state: GitState }): React.JSX.Element {
  const { message } = code.use((s) => ({ message: s.messages[folder.id] ?? '' }));
  const { busy } = scm.use((s) => ({ busy: s.busy }));
  const [writing, setWriting] = useState(false);
  const set = (text: string): void => code.set((s) => void (s.messages[folder.id] = text));
  const pending = state.staged.length + state.changes.length + state.conflicts.length;
  const doCommit = (): void => void act(folder, 'commit', (now) => commit(folder, now));
  const write = async (): Promise<void> => {
    const problem = blocked('chats');
    if (problem) {
      notice(problem, {
        severity: 'warning',
        source: 'GitHub Copilot',
        actions: [{ label: 'Set Up', run: () => code.set((s) => void (s.chatOpen = true)) }]
      });
      return;
    }
    setWriting(true);
    const { out } = await sh(folder, state.staged.length ? 'git diff --staged' : 'git diff');
    const fresh = state.changes.filter(({ letter }) => letter === 'U').map(({ path }) => `new file: ${path}`);
    const answer = await commitMessage(`${out}\n${state.staged.length ? '' : fresh.join('\n')}`);
    setWriting(false);
    if ('text' in answer) set(answer.text);
    else notice(answer.error, { severity: 'error', source: 'GitHub Copilot' });
  };
  const outgoing = !pending && (!state.upstream || state.ahead > 0 || state.behind > 0) && !state.empty;
  return (
    <div className='space-y-2 px-3 pt-1 pb-2'>
      <div className='relative'>
        <textarea
          value={message}
          onChange={(event) => set(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              doCommit();
            }
          }}
          rows={Math.min(8, Math.max(1, message.split('\n').length))}
          placeholder={`Message (Ctrl+Enter on "${state.branch}")`}
          wrap={message ? 'soft' : 'off'}
          aria-label='Commit message'
          className='block w-full resize-none rounded border border-(--v-input-line) bg-(--v-input) py-1 pr-7 pl-2 text-[13px] leading-[18px] outline-none placeholder:text-(--v-dim) focus:border-(--v-accent) pointer-coarse:py-2 pointer-coarse:text-[15px]'
        />
        <Tool
          icon={writing ? 'loading' : 'sparkle'}
          label='Generate Commit Message with Copilot'
          disabled={writing || !pending}
          className={cn('absolute! top-0.5 right-0.5', writing && 'animate-spin')}
          onClick={() => void write()}
        />
      </div>
      {outgoing ? (
        <Button
          className='flex w-full items-center justify-center gap-2'
          disabled={!!busy}
          onClick={() =>
            void act(folder, 'sync', (now) => (now.upstream ? sync(folder, now) : push(folder, now)))
          }
        >
          <Icon name={busy ? 'sync' : state.upstream ? 'sync' : 'cloud-upload'} spin={!!busy} />
          {state.upstream
            ? `Sync Changes ${state.behind ? `${state.behind}↓ ` : ''}${state.ahead ? `${state.ahead}↑` : ''}`
            : 'Publish Branch'}
        </Button>
      ) : (
        <div className='flex'>
          <Button
            className='flex flex-1 items-center justify-center gap-2 rounded-r-none!'
            disabled={!pending || !!busy}
            onClick={doCommit}
          >
            <Icon name={busy ? 'sync' : 'check'} spin={!!busy} />
            Commit
          </Button>
          <Menu
            trigger={
              <Button
                aria-label='More commit actions'
                disabled={!!busy}
                className='rounded-l-none! border-l border-white/25 px-1!'
              >
                <Icon name='chevron-down' />
              </Button>
            }
            className={MENU}
            itemClassName={MENU_ITEM}
            items={[
              { label: 'Commit', disabled: !pending, onSelect: doCommit },
              { label: 'Commit (Amend)', disabled: state.empty, onSelect: () => run('git.amend') },
              {
                label: 'Commit & Push',
                disabled: !pending,
                onSelect: () =>
                  void act(
                    folder,
                    'commit',
                    async (now) => (await commit(folder, now)) && refreshAnd(folder, push)
                  )
              },
              {
                label: 'Commit & Sync',
                disabled: !pending,
                onSelect: () =>
                  void act(
                    folder,
                    'commit',
                    async (now) => (await commit(folder, now)) && refreshAnd(folder, sync)
                  )
              }
            ]}
          />
        </div>
      )}
    </div>
  );
}
/** The commit changed what is ahead, so the next step has to ask git again. */
async function refreshAnd(
  folder: Folder,
  work: (folder: Folder, state: GitState) => Promise<boolean>
): Promise<boolean> {
  await refresh(folder);
  const state = scm.get().states[folder.id];
  return !!state && work(folder, state);
}

function CommitRow({
  folder,
  entry,
  pushed
}: {
  folder: Folder;
  entry: LogEntry;
  pushed: boolean;
}): React.JSX.Element {
  const [files, setFiles] = useState<Change[] | null>(null);
  const [open, setOpen] = useState(false);
  const toggle = (): void => {
    setOpen(!open);
    if (!files) void filesOfCommit(folder, entry.sha).then(setFiles);
  };
  return (
    <div>
      <button
        type='button'
        aria-expanded={open}
        title={`${entry.author}, ${new Date(entry.at).toLocaleString('en-US')}\n${entry.sha}`}
        onClick={toggle}
        className='relative flex h-[22px] w-full items-center gap-1.5 pr-3 pl-8 text-left text-[13px] hover:bg-(--v-hover) pointer-coarse:h-9'
      >
        <span aria-hidden className='absolute inset-y-0 left-[19px] w-px bg-(--v-link)' />
        <span
          aria-hidden
          className={cn(
            'absolute left-[15px] size-[9px] rounded-full border-2 border-(--v-link)',
            pushed ? 'bg-(--v-link)' : 'bg-(--v-chrome)'
          )}
        />
        <span className='min-w-0 flex-1 truncate'>
          {entry.subject} <span className='text-xs text-(--v-dim)'>{entry.author}</span>
        </span>
        {entry.refs.slice(0, 2).map((ref) => (
          <span
            key={ref}
            className='max-w-24 shrink-0 truncate rounded-full bg-(--v-accent) px-1.5 text-[11px] leading-4 text-(--v-on-accent)'
          >
            {ref.replace(/^HEAD -> /, '')}
          </span>
        ))}
        <span className='shrink-0 text-xs text-(--v-dim)'>{timeAgo(entry.at, { style: 'short' })}</span>
      </button>
      {open &&
        files?.map((change) => (
          <button
            key={change.path}
            type='button'
            onClick={() =>
              openTab({
                kind: 'diff',
                path: inFolder(folder, change.path),
                from: entry.parents[0] ?? 'none',
                to: entry.sha,
                label: entry.sha.slice(0, 7),
                preview: true
              })
            }
            className='flex h-[22px] w-full items-center gap-1.5 pr-3 pl-10 text-left text-[13px] hover:bg-(--v-hover) pointer-coarse:h-9'
          >
            <FileIcon name={change.path.slice(change.path.lastIndexOf('/') + 1)} />
            <span className='min-w-0 flex-1 truncate'>{change.path}</span>
            <span style={{ color: LETTER_COLOUR[change.letter] }}>{change.letter}</span>
          </button>
        ))}
    </div>
  );
}
function Graph({ folder, state }: { folder: Folder; state: GitState }): React.JSX.Element {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  useEffect(() => {
    let alive = true;
    if (!state.empty) void history(folder).then((found) => alive && setLog(found));
    return () => {
      alive = false;
    };
  }, [folder, state]);
  if (state.empty) return <p className='px-5 py-2 text-[13px] text-(--v-dim)'>There are no commits yet.</p>;
  return (
    <div className='pb-3'>
      {log?.map((entry, i) => (
        <CommitRow
          key={entry.sha}
          folder={folder}
          entry={entry}
          pushed={!!state.upstream && i >= state.ahead}
        />
      ))}
    </div>
  );
}

export function SourceControl({ folder }: { folder: Folder | null }): React.JSX.Element {
  const state = useScm(folder);
  const down = trouble(folder);
  return (
    <>
      <SideTitle
        tools={
          state && (
            <>
              <Tool icon='refresh' label='Refresh' onClick={() => folder && void refresh(folder)} />
              <Menu
                trigger={<Tool icon='ellipsis' label='Views and More Actions…' />}
                className={MENU}
                itemClassName={MENU_ITEM}
                dividerClassName='my-1 h-px bg-(--v-widget-line)'
                items={[
                  { label: 'Pull', onSelect: () => run('git.pull') },
                  { label: 'Push', onSelect: () => run('git.push') },
                  { label: 'Sync', onSelect: () => run('git.sync') },
                  { label: 'Fetch', onSelect: () => run('git.fetch') },
                  { label: 'Checkout to…', onSelect: () => run('git.branch') },
                  'divider',
                  { label: 'Stage All Changes', onSelect: () => run('git.stageAll') },
                  { label: 'Unstage All Changes', onSelect: () => run('git.unstageAll') },
                  { label: 'Discard All Changes', onSelect: () => run('git.discardAll') },
                  'divider',
                  { label: 'Open Repository on GitHub', onSelect: () => run('git.website') },
                  { label: 'Show Git Output', onSelect: () => run('git.output') }
                ]}
              />
            </>
          )
        }
      >
        Source Control
      </SideTitle>
      {!folder || down ? (
        <Empty
          action={
            <Button className='w-full' onClick={() => run(folder ? 'remote.connect' : 'file.openFolder')}>
              {folder ? 'Connect to Host…' : 'Open Folder'}
            </Button>
          }
        >
          {down ??
            'In order to use Git features, you can open a folder containing a Git repository or clone from a URL.'}
          {!folder && (
            <Button className='mt-3 w-full' onClick={() => run('file.clone')}>
              Clone Repository
            </Button>
          )}
        </Empty>
      ) : state === undefined ? (
        <Empty>Scanning folder for Git repositories…</Empty>
      ) : state === null ? (
        <Empty
          action={
            <div className='flex flex-col gap-2'>
              <Button className='w-full' onClick={() => run('git.init')}>
                Initialize Repository
              </Button>
              <Button className='w-full' onClick={() => run('git.publish')}>
                Publish to GitHub
              </Button>
            </div>
          }
        >
          The folder currently open doesn’t have a Git repository. You can initialize a repository which will
          enable source control features powered by Git, or publish the folder to GitHub.
        </Empty>
      ) : (
        <>
          <Section title='Changes' className='min-h-32'>
            <CommitBox folder={folder} state={state} />
            <Changes
              folder={folder}
              title='Merge Changes'
              list={state.conflicts}
              kind='conflicts'
              state={state}
            />
            <Changes folder={folder} title='Staged Changes' list={state.staged} kind='staged' state={state} />
            <Changes folder={folder} title='Changes' list={state.changes} kind='changes' state={state} />
          </Section>
          <Section
            title='Graph'
            tools={
              <Tool
                icon='source-control'
                label='Checkout to…'
                onClick={() => void act(folder, 'checkout', () => switchBranch(folder))}
              />
            }
          >
            <Graph folder={folder} state={state} />
          </Section>
        </>
      )}
    </>
  );
}
