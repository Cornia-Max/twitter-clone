import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { basename, dirname, vfs } from '@/kernel/vfs';
import { useLongPress } from '@/ui/gestures';
import { ContextMenu, Menu } from '@/ui/menu';
import { copyText } from '@/ui/code-block';
import { canPreview, connect, run } from '../../engine/commands';
import { enabled } from '../../engine/extensions';
import {
  create,
  download,
  dropped,
  paste,
  problemWith,
  remove,
  rename,
  rowsOf,
  upload
} from '../../engine/files';
import { inFolder, relative, shellPath, trouble } from '../../engine/folders';
import { LETTER_COLOUR, marksOf, useScm } from '../../engine/scm';
import { code, EMPTY, layoutOf, live } from '../../engine/state';
import { activePath, collapseAll, openFile, openTab, setOpen } from '../../engine/tabs';
import { canRun, deploy, openInTerminal, runFile } from '../../engine/terminal';
import { FileIcon } from '../file-icon';
import { Icon } from '../icon';
import { Button, Empty, MENU, MENU_ITEM, Tool } from '../kit';
import { Outline, Timeline } from './outline';
import { Section, SideTitle } from './section';
import type { VStat } from '@/kernel/vfs';
import type { MenuEntry } from '@/ui/menu';
import type { Clip, Row } from '../../engine/files';
import type { Folder } from '../../engine/types';

/** Everything below the folder, read again when something in it changes. */
export function useTree(folder: Folder | null): VStat[] | undefined {
  const [tree, setTree] = useState<{ id: string; files: VStat[] }>();
  useEffect(() => {
    if (!folder) return;
    let alive = true;
    const read = (): void =>
      void vfs
        .tree(folder.volume, folder.root)
        .catch(() => [])
        .then((files) => alive && setTree({ id: folder.id, files }));
    read();
    let timer: ReturnType<typeof setTimeout>;
    const off = vfs.watch(folder.volume, () => {
      clearTimeout(timer);
      timer = setTimeout(read, 60);
    });
    return () => {
      alive = false;
      off();
      clearTimeout(timer);
    };
  }, [folder]);
  return tree?.id === folder?.id ? tree?.files : undefined;
}

function NameField({
  start,
  check,
  onDone
}: {
  start: string;
  check: (name: string) => Promise<string | null>;
  onDone: (name: string | null) => void;
}): React.JSX.Element {
  const [name, setName] = useState(start);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const over = useRef(false);
  useEffect(() => {
    const dot = start.lastIndexOf('.');
    field.current?.focus();
    field.current?.setSelectionRange(0, dot > 0 ? dot : start.length);
  }, [start]);
  const finish = async (take: boolean): Promise<void> => {
    if (over.current) return;
    if (!take || !name.trim() || name === start) {
      over.current = true;
      return onDone(null);
    }
    const wrong = await check(name.trim());
    if (wrong) return setProblem(wrong);
    over.current = true;
    onDone(name.trim());
  };
  return (
    <span className='relative min-w-0 flex-1'>
      <input
        ref={field}
        value={name}
        aria-label='Type file name. Press Enter to confirm or Escape to cancel.'
        autoCapitalize='off'
        autoCorrect='off'
        spellCheck={false}
        onChange={(event) => {
          setName(event.target.value);
          void check(event.target.value.trim()).then((found) =>
            setProblem(event.target.value.trim() ? found : null)
          );
        }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') void finish(true);
          if (event.key === 'Escape') void finish(false);
        }}
        onBlur={() => void finish(!problem)}
        className={cn(
          'h-5 w-full border bg-(--v-input) px-1 text-[13px] outline-none pointer-coarse:h-8 pointer-coarse:text-[15px]',
          problem ? 'border-(--v-error)' : 'border-(--v-accent)'
        )}
      />
      {problem && (
        <span className='absolute inset-x-0 top-full z-20 border border-(--v-error) bg-(--v-widget) px-1.5 py-1 text-xs whitespace-normal'>
          {problem}
        </span>
      )}
    </span>
  );
}

const setClip = (clip: Clip | null): void => live.set((s) => void (s.clip = clip));
const MOVE = 'text/x-vscode-path';

function Item({
  row,
  folder,
  front,
  chosen,
  mark,
  dirty,
  renaming,
  onRename,
  onChoose,
  onMenu
}: {
  row: Row;
  folder: Folder;
  front: boolean;
  chosen: boolean;
  mark?: keyof typeof LETTER_COLOUR;
  dirty: boolean;
  renaming: boolean;
  onRename: (name: string | null) => void;
  onChoose: () => void;
  onMenu: (point: { x: number; y: number }) => void;
}): React.JSX.Element {
  const [over, setOver] = useState(false);
  const press = useLongPress(onMenu);
  const isDir = row.type === 'dir';
  const target = isDir ? row.path : dirname(row.path);
  const open = (keep: boolean): void => {
    onChoose();
    if (isDir) setOpen(row.path, !row.open);
    else openFile(row.path, { preview: !keep });
  };
  return (
    <div
      {...press}
      // The blank space behind the rows has a menu of its own.
      onPointerDown={(event) => {
        event.stopPropagation();
        press.onPointerDown(event);
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        press.onContextMenu(event);
      }}
      role='treeitem'
      aria-expanded={isDir ? row.open : undefined}
      aria-selected={chosen}
      aria-level={row.depth + 1}
      data-path={row.path}
      draggable={!renaming}
      title={shellPath(folder, row.path)}
      onClick={() => !renaming && open(false)}
      onDoubleClick={() => !isDir && openFile(row.path)}
      onDragStart={(event) => event.dataTransfer.setData(MOVE, row.path)}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(false);
        const from = event.dataTransfer.getData(MOVE);
        if (!from) void dropped(folder, target, event.dataTransfer);
        else if (dirname(from) !== target)
          void rename(folder, from, inFolder({ ...folder, root: target }, basename(from)));
      }}
      style={{ paddingLeft: 8 + row.depth * 8 }}
      className={cn(
        'group/row relative flex h-[22px] cursor-pointer items-center gap-1 pr-3 text-[13px] whitespace-nowrap select-none pointer-coarse:h-9',
        over
          ? 'bg-(--v-focus)'
          : chosen
            ? 'bg-(--v-focus) text-(--v-on-focus)'
            : front
              ? 'bg-(--v-select)'
              : 'hover:bg-(--v-hover)'
      )}
    >
      {Array.from({ length: row.depth }, (_, i) => (
        <span
          key={i}
          aria-hidden
          className='absolute inset-y-0 w-px bg-(--v-fg) opacity-0 transition-opacity group-hover/tree:opacity-15'
          style={{ left: 16 + i * 8 }}
        />
      ))}
      {isDir ? (
        <Icon name={row.open ? 'chevron-down' : 'chevron-right'} />
      ) : (
        <span className='w-4 shrink-0' />
      )}
      {!isDir && <FileIcon name={row.name} />}
      {renaming ? (
        <NameField
          start={row.name}
          check={(name) => problemWith(folder.volume, dirname(row.path), name, row.path)}
          onDone={onRename}
        />
      ) : (
        <>
          <span
            className='min-w-0 flex-1 truncate'
            style={{ color: mark && !(chosen && isDir) ? LETTER_COLOUR[mark] : undefined }}
          >
            {row.name}
          </span>
          {dirty && <Icon name='circle-filled' size={12} className='text-(--v-dim)' />}
          {mark && (
            <span style={{ color: LETTER_COLOUR[mark] }}>
              {isDir ? <Icon name='circle-small-filled' /> : mark}
            </span>
          )}
        </>
      )}
    </div>
  );
}

function Tree({ folder }: { folder: Folder }): React.JSX.Element {
  const files = useTree(folder);
  const { layout = EMPTY, drafts } = code.use((s) => ({ layout: layoutOf(s), drafts: s.drafts }));
  const { create: creating } = live.use((s) => ({ create: s.create }));
  const state = useScm(folder);
  const marks = useMemo(() => marksOf(folder, state), [folder, state]);
  const rows = useMemo(
    () => rowsOf(files ?? [], folder.root, layout.open),
    [files, folder.root, layout.open]
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; row: Row | null } | null>(null);
  const [over, setOver] = useState(false);
  const blank = useLongPress((point) => setMenu({ ...point, row: null }));
  const box = useRef<HTMLDivElement>(null);
  const front = activePath();
  const current = rows.find(({ path }) => path === chosen);
  const dir = !current ? folder.root : current.type === 'dir' ? current.path : dirname(current.path);
  const down = trouble(folder);

  useEffect(() => {
    if (front)
      box.current?.querySelector(`[data-path="${CSS.escape(front)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [front]);

  if (down)
    return (
      <Empty
        action={
          <Button className='w-full' onClick={() => void connect()}>
            Connect to Host…
          </Button>
        }
      >
        {down} Its files are out of reach until it runs again.
      </Empty>
    );

  const begin = (what: 'file' | 'dir', at?: string): void => {
    if (at) {
      setChosen(at);
      if (at !== folder.root) setOpen(at, true);
    }
    live.set((s) => void (s.create = what));
  };
  const itemsFor = (row: Row | null): MenuEntry[] => {
    const isDir = !row || row.type === 'dir';
    const path = row?.path ?? folder.root;
    const into = isDir ? path : dirname(path);
    return [
      ...(isDir
        ? ([
            { label: 'New File…', onSelect: () => begin('file', into) },
            { label: 'New Folder…', onSelect: () => begin('dir', into) }
          ] as MenuEntry[])
        : []),
      !isDir && { label: 'Open to the Side', onSelect: () => openFile(path, { beside: true }) },
      !isDir &&
        canPreview(path) && {
          label: 'Open Preview',
          onSelect: () => openTab({ kind: /\.(md|markdown)$/i.test(path) ? 'markdown' : 'web', path })
        },
      !isDir &&
        enabled('code-runner') &&
        canRun(path) && { label: 'Run in Terminal', onSelect: () => void runFile(folder, path) },
      { label: 'Open in Integrated Terminal', onSelect: () => openInTerminal(folder, path, isDir) },
      isDir && enabled('vercel') && { label: 'Deploy with Vercel CLI', onSelect: () => deploy(folder, path) },
      'divider',
      isDir && { label: 'Upload…', onSelect: () => void upload(folder, into) },
      isDir && { label: 'Upload Folder…', onSelect: () => void upload(folder, into, true) },
      { label: isDir ? 'Download as .zip' : 'Download…', onSelect: () => void download(folder, path) },
      'divider',
      row && {
        label: 'Cut',
        hint: 'Ctrl+X',
        onSelect: () => setClip({ volume: folder.volume, path, cut: true })
      },
      row && {
        label: 'Copy',
        hint: 'Ctrl+C',
        onSelect: () => setClip({ volume: folder.volume, path, cut: false })
      },
      { label: 'Paste', hint: 'Ctrl+V', disabled: !live.get().clip, onSelect: () => putDown(into) },
      'divider',
      { label: 'Copy Path', onSelect: () => void copyText(shellPath(folder, path)) },
      row && { label: 'Copy Relative Path', onSelect: () => void copyText(relative(folder, path)) },
      row && 'divider',
      row && { label: 'Rename…', hint: 'F2', onSelect: () => setRenaming(path) },
      row && { label: 'Delete Permanently', hint: 'Delete', onSelect: () => void remove(folder, path) }
    ];
  };
  const putDown = (into: string): void => {
    const { clip } = live.get();
    if (!clip) return;
    void paste(folder, clip, into);
    if (clip.cut) setClip(null);
  };
  const key = (event: React.KeyboardEvent): void => {
    if (renaming || creating || (event.target as Element).closest('input')) return;
    const at = rows.findIndex(({ path }) => path === chosen);
    const go = (to: number): void => {
      const next = rows[Math.min(rows.length - 1, Math.max(0, to))];
      if (!next) return;
      setChosen(next.path);
      box.current
        ?.querySelector(`[data-path="${CSS.escape(next.path)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    };
    const ctrl = event.ctrlKey || event.metaKey;
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (!current) return;
    else if (event.key === 'ArrowRight' && current.type === 'dir') setOpen(current.path, true);
    else if (event.key === 'ArrowLeft' && current.open) setOpen(current.path, false);
    else if (event.key === 'ArrowLeft') {
      if (dirname(current.path) !== folder.root) setChosen(dirname(current.path));
    } else if ((event.key === 'Enter' || event.key === ' ') && current.type === 'dir')
      setOpen(current.path, !current.open);
    else if (event.key === 'Enter' || event.key === ' ')
      openFile(current.path, { preview: event.key === ' ' });
    else if (event.key === 'F2') setRenaming(current.path);
    else if (event.key === 'Delete') void remove(folder, current.path);
    else if (ctrl && event.key === 'c') setClip({ volume: folder.volume, path: current.path, cut: false });
    else if (ctrl && event.key === 'x') setClip({ volume: folder.volume, path: current.path, cut: true });
    else if (ctrl && event.key === 'v') putDown(dir);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  // The field for a new name stands first in the directory it goes to.
  const after = creating ? (dir === folder.root ? -1 : rows.findIndex(({ path }) => path === dir)) : -2;
  const depth = after >= 0 ? rows[after].depth + 1 : 0;
  const field = creating && (
    <div
      key='new'
      style={{ paddingLeft: 8 + depth * 8 }}
      className='flex h-[22px] items-center gap-1 pr-3 pointer-coarse:h-9'
    >
      <Icon name={creating === 'dir' ? 'folder' : 'file'} className='mx-1.5' />
      <NameField
        start=''
        check={(name) => problemWith(folder.volume, dir, name)}
        onDone={(name) => {
          live.set((s) => void (s.create = null));
          if (name) void create(folder, dir, name, creating);
        }}
      />
    </div>
  );
  return (
    <div
      ref={box}
      {...blank}
      role='tree'
      aria-label='Files Explorer'
      tabIndex={0}
      onKeyDown={key}
      onClick={(event) => event.target === event.currentTarget && setChosen(null)}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const from = event.dataTransfer.getData(MOVE);
        if (!from) void dropped(folder, folder.root, event.dataTransfer);
        else if (dirname(from) !== folder.root) void rename(folder, from, inFolder(folder, basename(from)));
      }}
      className={cn('group/tree min-h-full pb-6 outline-none', over && 'bg-(--v-focus)/40')}
    >
      {after === -1 && field}
      {rows.map((row, i) => [
        <Item
          key={row.path}
          row={row}
          folder={folder}
          front={row.path === front}
          chosen={row.path === chosen}
          mark={marks.get(row.path)}
          dirty={`${folder.volume}:${row.path}` in drafts}
          renaming={renaming === row.path}
          onRename={(name) => {
            setRenaming(null);
            if (name) void rename(folder, row.path, inFolder({ ...folder, root: dirname(row.path) }, name));
          }}
          onChoose={() => setChosen(row.path)}
          onMenu={(point) => {
            setChosen(row.path);
            setMenu({ ...point, row });
          }}
        />,
        i === after && field
      ])}
      {files && !rows.length && !creating && (
        <p className='px-5 py-2 text-[13px] text-(--v-dim)'>This folder is empty.</p>
      )}
      <span
        onPointerDown={(event) => event.stopPropagation()}
        onContextMenu={(event) => event.stopPropagation()}
      >
        <ContextMenu
          at={menu}
          onClose={() => setMenu(null)}
          items={menu ? itemsFor(menu.row) : []}
          className={MENU}
          itemClassName={MENU_ITEM}
          dividerClassName='my-1 h-px bg-(--v-widget-line)'
        />
      </span>
    </div>
  );
}

export function Explorer({ folder }: { folder: Folder | null }): React.JSX.Element {
  const { recent } = code.use((s) => ({ recent: s.recent }));
  const tool = (icon: 'new-file' | 'new-folder', what: 'file' | 'dir', label: string): React.JSX.Element => (
    <Tool icon={icon} label={label} onClick={() => live.set((s) => void (s.create = what))} />
  );
  return (
    <>
      <SideTitle
        tools={
          <Menu
            trigger={<Tool icon='ellipsis' label='Views and More Actions…' />}
            className={MENU}
            itemClassName={MENU_ITEM}
            dividerClassName='my-1 h-px bg-(--v-widget-line)'
            items={[
              { label: 'Open Folder…', onSelect: () => run('file.openFolder') },
              { label: 'Clone Repository…', onSelect: () => run('file.clone') },
              !!folder && 'divider',
              !!folder && { label: 'Upload…', onSelect: () => run('file.upload') },
              !!folder && { label: 'Upload Folder…', onSelect: () => run('file.uploadFolder') },
              !!folder && { label: 'Download Folder as .zip', onSelect: () => run('file.downloadFolder') },
              !!folder && 'divider',
              !!folder && { label: 'Close Folder', onSelect: () => run('file.closeFolder') }
            ]}
          />
        }
      >
        Explorer
      </SideTitle>
      {folder ? (
        <>
          <Section
            title={folder.remote ? `${folder.name} [SSH: ${folder.remote}]` : folder.name}
            className='min-h-24'
            tools={
              <>
                {tool('new-file', 'file', 'New File…')}
                {tool('new-folder', 'dir', 'New Folder…')}
                <Tool icon='collapse-all' label='Collapse Folders in Explorer' onClick={collapseAll} />
              </>
            }
          >
            <Tree key={folder.id} folder={folder} />
          </Section>
          <Outline folder={folder} />
          <Timeline folder={folder} />
        </>
      ) : (
        <Section title='No Folder Opened'>
          <Empty>
            You have not yet opened a folder.
            <div className='mt-3 space-y-2'>
              <Button className='w-full' onClick={() => run('file.openFolder')}>
                Open Folder
              </Button>
              {recent.length > 0 && (
                <Button className='w-full' onClick={() => run('file.recent')}>
                  Open Recent
                </Button>
              )}
              <Button className='w-full' onClick={() => run('remote.connect')}>
                Connect to Host...
              </Button>
            </div>
            <p className='mt-4'>You can clone a repository locally.</p>
            <Button className='mt-3 w-full' onClick={() => run('file.clone')}>
              Clone Repository
            </Button>
          </Empty>
        </Section>
      )}
    </>
  );
}
