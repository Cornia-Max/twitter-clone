import { useState } from 'react';
import cn from 'clsx';
import { useDir, vfs, dirname, normalizePath } from '@/kernel/vfs';
import { containerVolume } from '@/contracts/runtime';
import { copyText } from '@/ui/code-block';
import { bytes } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { filesFromDrop } from '@/ui/file-picker';
import { freePath } from '@/ui/phone-files';
import { saveDownload } from '../../engine/helpers';
import { useMeters } from '../connect';
import { useKernel, useNotebook } from '../context';
import { Icon } from '../icons';
import { FIELD, FOCUS, IconButton, MENU, MENU_ITEM, MENU_LINE, Note, PanelTitle, Pill } from '../parts';
import { FilePickButton } from '../upload';
import type { VStat } from '@/kernel/vfs';
import type { PickedFile } from '@/ui/phone-files';
import type { Runtime } from '../../engine/store';

/** Files a person has no use for in this list. */
const HIDDEN = /^\.(config|ipynb_checkpoints|cache)$/;

interface Tree {
  volume: string;
  /** What the path is called on the machine: '/content'. */
  prefix: string;
  open: string[];
  toggle: (path: string) => void;
  say: (text: string) => void;
}

function Rename({ entry, tree, done }: { entry: VStat; tree: Tree; done: () => void }): React.JSX.Element {
  const [name, setName] = useState(entry.name);
  const save = async (): Promise<void> => {
    done();
    const wanted = name.trim();
    if (!wanted || wanted === entry.name) return;
    const to = normalizePath(`${dirname(entry.path)}/${wanted.replace(/\//g, '_')}`);
    if (await vfs.exists(tree.volume, to)) tree.say(`${wanted} already exists.`);
    else await vfs.move(tree.volume, entry.path, to);
  };
  return (
    <input
      autoFocus
      aria-label='New name'
      value={name}
      onFocus={(event) =>
        event.target.setSelectionRange(
          0,
          entry.name.lastIndexOf('.') > 0 ? entry.name.lastIndexOf('.') : entry.name.length
        )
      }
      onChange={(event) => setName(event.target.value)}
      onBlur={() => void save()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') done();
      }}
      className={cn(FIELD, 'h-7 px-1')}
    />
  );
}

function Entry({ entry, tree, depth }: { entry: VStat; tree: Tree; depth: number }): React.JSX.Element {
  const { view } = useNotebook();
  const [renaming, setRenaming] = useState(false);
  const folder = entry.type === 'dir';
  const open = folder && tree.open.includes(entry.path);
  const path = `${tree.prefix}${entry.path}`;
  const newIn = async (kind: 'file' | 'folder'): Promise<void> => {
    if (!open) tree.toggle(entry.path);
    const target = await freePath(
      tree.volume,
      `${entry.path}/${kind === 'file' ? 'untitled.txt' : 'NewFolder'}`
    );
    if (kind === 'file') await vfs.write(tree.volume, target, '');
    else await vfs.mkdir(tree.volume, target);
  };
  return (
    <li>
      <div
        className='group/file flex h-8 items-center rounded hover:bg-(--c-hover)'
        style={{ paddingLeft: depth * 16 }}
      >
        {renaming ? (
          <Rename entry={entry} tree={tree} done={() => setRenaming(false)} />
        ) : (
          <button
            type='button'
            aria-expanded={folder ? open : undefined}
            onClick={() =>
              folder
                ? tree.toggle(entry.path)
                : view.set({ right: 'file', file: { volume: tree.volume, path: entry.path } })
            }
            title={folder ? path : `${path}\n${bytes(entry.size)}`}
            className={cn('flex h-8 min-w-0 flex-1 items-center gap-1 rounded text-left text-sm', FOCUS)}
          >
            <Icon
              name={open ? 'down' : 'right'}
              size={18}
              className={cn('shrink-0', !folder && 'invisible')}
            />
            <Icon name={folder ? 'folder' : 'file'} size={18} className='shrink-0 text-(--c-quiet)' />
            <span className='truncate pl-1'>{entry.name}</span>
          </button>
        )}
        <Menu
          align='end'
          label={`Actions for ${entry.name}`}
          className={cn(MENU, 'w-[220px]')}
          itemClassName={MENU_ITEM}
          dividerClassName={MENU_LINE}
          trigger={
            <IconButton
              icon='more'
              label={`Actions for ${entry.name}`}
              box={28}
              size={18}
              className='@3xl:opacity-0 @3xl:group-hover/file:opacity-100 @3xl:focus:opacity-100'
            />
          }
          items={[
            !folder && {
              label: 'Download',
              onSelect: () =>
                void vfs.read(tree.volume, entry.path).then((data) => saveDownload(entry.name, data))
            },
            folder && { label: 'New file', onSelect: () => void newIn('file') },
            folder && { label: 'New folder', onSelect: () => void newIn('folder') },
            { label: 'Rename file', onSelect: () => setTimeout(() => setRenaming(true), 0) },
            { label: 'Delete file', onSelect: () => void vfs.rm(tree.volume, entry.path) },
            'divider',
            { label: 'Copy path', onSelect: () => void copyText(path).then(() => tree.say('Path copied')) }
          ]}
        />
      </div>
      {open && <Folder path={entry.path} tree={tree} depth={depth + 1} />}
    </li>
  );
}

function Folder({ path, tree, depth }: { path: string; tree: Tree; depth: number }): React.JSX.Element {
  const entries = useDir(tree.volume, path);
  if (entries === undefined) return <Note className='py-1 pl-6'>Loading…</Note>;
  const shown = (entries ?? []).filter(({ name }) => !HIDDEN.test(name));
  if (!shown.length)
    return (
      <p className='py-1 text-xs text-(--c-quiet)' style={{ paddingLeft: depth * 16 + 24 }}>
        Empty
      </p>
    );
  return (
    <ul>
      {shown.slice(0, 400).map((entry) => (
        <Entry key={entry.path} entry={entry} tree={tree} depth={depth} />
      ))}
      {shown.length > 400 && (
        <li className='py-1 pl-6 text-xs text-(--c-quiet)'>{shown.length - 400} more</li>
      )}
    </ul>
  );
}

function Connected({ runtime }: { runtime: Runtime }): React.JSX.Element {
  const { view, kernel, commands } = useNotebook();
  const [open, setOpen] = useState<string[]>([]);
  const [system, setSystem] = useState(false);
  const [dropping, setDropping] = useState(false);
  const { machine, telemetry, diskPercent } = useMeters(runtime);
  const say = (text: string): void => view.snack(text);
  const base = runtime.custom ? '/workspace' : '/content';
  const tree = (volume: string, prefix: string): Tree => ({
    volume,
    prefix,
    open,
    toggle: (path) => setOpen((s) => (s.includes(path) ? s.filter((item) => item !== path) : [...s, path])),
    say
  });
  const receive = async (files: PickedFile[]): Promise<void> => {
    for (const file of files)
      await vfs.copy(file.volume, file.path, runtime.volume, await freePath(runtime.volume, `/${file.name}`));
    if (!runtime.custom) say('Uploaded. Files are deleted when this runtime ends.');
  };
  const mount = async (): Promise<void> => {
    if (kernel.mount) return say('Drive is already mounted at /content/drive.');
    view.add('code', 'below', "from google.colab import drive\ndrive.mount('/content/drive')", false);
    commands().runFocused.run();
  };
  return (
    <div
      className={cn('flex min-h-0 flex-1 flex-col', dropping && 'bg-(--c-rail)/40')}
      onDragOver={(event) => {
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        void filesFromDrop(event.dataTransfer).then(async (dropped) => {
          for (const { file, relativePath } of dropped)
            await vfs.write(
              runtime.volume,
              await freePath(runtime.volume, `/${relativePath || file.name}`),
              new Uint8Array(await file.arrayBuffer())
            );
        });
      }}
    >
      <div className='flex px-4'>
        <FilePickButton
          multiple
          aria-label='Upload to session storage'
          title='Upload to session storage'
          onFiles={(files) => void receive(files)}
          className={cn('grid size-10 place-items-center rounded-full hover:bg-(--c-hover)', FOCUS)}
        >
          <Icon name='upload' size={22} />
        </FilePickButton>
        <IconButton
          icon='newFolder'
          label='New folder'
          box={40}
          size={22}
          onClick={() =>
            void freePath(runtime.volume, '/NewFolder').then((path) => vfs.mkdir(runtime.volume, path))
          }
        />
        {!runtime.custom && (
          <IconButton icon='drive' label='Mount Drive' box={40} size={22} onClick={() => void mount()} />
        )}
        <IconButton
          icon={system ? 'eyeOff' : 'eye'}
          label={system ? 'Hide system files' : 'Show system files'}
          box={40}
          size={22}
          onClick={() => setSystem(!system)}
        />
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto px-3 pb-3'>
        <p className='flex h-8 items-center gap-1 text-sm text-(--c-quiet)'>
          <Icon name='folder' size={18} /> {base}
        </p>
        <Folder path='/' tree={tree(runtime.volume, base)} depth={0} />
        {system && (
          <>
            <p className='mt-2 flex h-8 items-center gap-1 text-sm text-(--c-quiet)'>
              <Icon name='folder' size={18} /> /
            </p>
            <Folder path='/' tree={tree(containerVolume(runtime.machineId), '')} depth={0} />
          </>
        )}
      </div>
      {machine && (
        <div className='border-t border-(--c-soft) px-5 py-3 text-xs text-(--c-quiet)'>
          <span className='flex justify-between'>
            Disk{' '}
            <span>
              {telemetry ? `${bytes((machine.diskGb * 1e9 * (100 - diskPercent)) / 100)} available` : ''}
            </span>
          </span>
          <span className='mt-1 block h-1 overflow-hidden rounded bg-(--c-soft)'>
            <span className='block h-full bg-(--c-link)' style={{ width: `${diskPercent}%` }} />
          </span>
        </div>
      )}
    </div>
  );
}

export function FilesPanel(): React.JSX.Element {
  const { view, commands } = useNotebook();
  const { phase, runtime } = useKernel((s) => ({ phase: s.phase, runtime: s.runtime }));
  return (
    <>
      <PanelTitle onClose={() => view.set({ left: null })}>Files</PanelTitle>
      {runtime && phase !== 'off' ? (
        <Connected runtime={runtime} />
      ) : (
        <div className='px-5'>
          <Note>Connect to a runtime to browse its files.</Note>
          <Pill tone='tonal' className='mt-4 h-9' onClick={() => commands().connect.run()}>
            Connect
          </Pill>
        </div>
      )}
    </>
  );
}
