import { useEffect, useState } from 'react';
import cn from 'clsx';
import { openApp, share, toast, isOnline, continueWithGoogle } from '@/os/api';
import { tryService } from '@/kernel/services';
import { basename, dirname, useDir, vfs } from '@/kernel/vfs';
import { Dialog } from '@/ui/dialog';
import { bytes, plural } from '@/ui/format';
import { unzipInPlace } from '@/ui/phone-files';
import { mimeOf } from '@/ui/mime';
import { vfsUrl } from '@/ui/media';
import { currentAccount } from '@/world/accounts';
import { Alert, Btn, Icon, IconBtn, M3, Prompt, Sheet, TAP } from '../../shared/kit';
import { routeTo } from '../../shared/route';
import {
  exportToDevice,
  FileProblem,
  isReadOnly,
  measure,
  nameProblem,
  newFolder,
  rename,
  sortEntries,
  transfer,
  zipFiles
} from '../ops';
import { openersFor } from '../open';
import { followMove, isFavourite, files, toggleFavourite } from '../state';
import { hasTrash, KEPT_FOR, moveToTrash, restore } from '../trash';
import { reachableVolumes, useVolumes } from '../volumes';
import { exactly, FileTile, kindOf } from './look';
import type { MenuEntry } from '@/ui/menu';
import type { VStat } from '@/kernel/vfs';
import type { FileRef } from '../ops';
import type { VolumeInfo } from '../volumes';

/** 15 GB come with every Google account. */
export const DRIVE_LIMIT = 15e9;
/** Bytes left for Drive. Mail and what lies in the trash take their part. */
export async function roomInDrive(): Promise<number> {
  const { used, limit } = (await tryService('googleStorage')?.now()) ?? {
    used: await vfs.usage('drive'),
    limit: DRIVE_LIMIT
  };
  return limit - used;
}

type Task =
  | { kind: 'rename' | 'info' | 'open' | 'extract'; item: FileRef }
  | { kind: 'copy' | 'move'; items: FileRef[] }
  | { kind: 'delete'; items: FileRef[] }
  | { kind: 'folder'; volume: string; dir: string };

const named = (items: FileRef[]): string =>
  items.length === 1 ? basename(items[0].path) : plural(items.length, 'item');
const sorry = (error: unknown): void =>
  toast(
    error instanceof FileProblem
      ? error.message
      : error instanceof DOMException && error.name === 'QuotaExceededError'
        ? 'Not enough storage left'
        : error instanceof Error && /archive/.test(error.message)
          ? error.message
          : 'That did not work. Try again.'
  );

/** Copies into My Drive, as the backup of Files does it. */
export async function backUp(items: FileRef[]): Promise<void> {
  if (!isOnline()) return toast('You’re offline. Connect to back up files.');
  if (
    !currentAccount('google') &&
    !(await continueWithGoogle({ service: 'google', appName: 'Google Drive' }))
  )
    return;
  try {
    const size = (await Promise.all(items.map(measure))).reduce((sum, item) => sum + item.size, 0);
    if (size > (await roomInDrive())) return toast('Not enough storage in your Google Drive');
    const [first] = await transfer(items, { volume: 'drive', dir: '/' }, 'copy');
    toast(`${named(items)} backed up to Google Drive`, {
      label: 'Open',
      run: () => openApp('drive', routeTo('/', { select: first.path }))
    });
  } catch (error) {
    sorry(error);
  }
}

export interface FileActions {
  start: (task: Task) => void;
  trash: (items: FileRef[]) => Promise<void>;
  put: (items: FileRef[], to: { volume: string; dir: string }, how: 'copy' | 'move') => Promise<void>;
  menuFor: (
    item: FileRef,
    entry: VStat,
    extra?: { select?: () => void; share?: () => void; star?: boolean }
  ) => MenuEntry[];
  /** Must be rendered somewhere in the app. */
  ui: React.ReactNode;
}

/** Everything that can be done to files, with its dialogs. `after` runs when a list may have changed. */
export function useFileActions(options: { after?: () => void; confirmTrash?: boolean } = {}): FileActions {
  const [task, setTask] = useState<Task | null>(null);
  const close = (): void => setTask(null);
  const done = (): void => {
    close();
    options.after?.();
  };
  const favourites = files.use((s) => s.favourites);

  const trash = async (items: FileRef[]): Promise<void> => {
    try {
      const ids = await moveToTrash(items);
      done();
      toast(`${named(items)} moved to Trash`, { label: 'Undo', run: () => void restore(ids) });
    } catch (error) {
      sorry(error);
    }
  };
  const wipe = async (items: FileRef[]): Promise<void> => {
    try {
      for (const { volume, path } of items) await vfs.rm(volume, path);
      done();
      toast(`${named(items)} deleted`);
    } catch (error) {
      sorry(error);
    }
  };
  const put = async (
    items: FileRef[],
    to: { volume: string; dir: string },
    how: 'copy' | 'move'
  ): Promise<void> => {
    try {
      const moved = await transfer(items, to, how);
      if (how === 'move') items.forEach((item, i) => followMove(item, moved[i]));
      done();
      toast(
        `${named(items)} ${how === 'copy' ? 'copied' : 'moved'} to ${basename(to.dir) || 'the top folder'}`,
        {
          label: 'Open',
          run: () =>
            openApp(
              to.volume === 'drive' ? 'drive' : 'files',
              routeTo('/', { volume: to.volume, path: to.dir })
            )
        }
      );
    } catch (error) {
      sorry(error);
    }
  };

  const menuFor: FileActions['menuFor'] = (item, entry, extra) => {
    const locked = isReadOnly(item.volume);
    const file = entry.type === 'file';
    return [
      extra?.select && { label: 'Select', onSelect: extra.select },
      file && {
        label: 'Share',
        onSelect:
          extra?.share ?? (() => void share({ media: vfsUrl(item.volume, item.path), title: entry.name }))
      },
      file &&
        openersFor(item).length > 1 && {
          label: 'Open with',
          onSelect: () => setTask({ kind: 'open', item })
        },
      /\.zip$/i.test(entry.name) &&
        !locked && { label: 'Extract', onSelect: () => setTask({ kind: 'extract', item }) },
      !file &&
        !locked && {
          label: 'Compress',
          onSelect: () =>
            void zipFiles([item], { volume: item.volume, path: `${item.path}.zip` }).then(
              (path) => (options.after?.(), toast(`${basename(path)} created`)),
              sorry
            )
        },
      !locked && { label: 'Move to', onSelect: () => setTask({ kind: 'move', items: [item] }) },
      { label: 'Copy to', onSelect: () => setTask({ kind: 'copy', items: [item] }) },
      !locked && { label: 'Rename', onSelect: () => setTask({ kind: 'rename', item }) },
      {
        label: isFavourite(favourites, item)
          ? extra?.star
            ? 'Remove from Starred'
            : 'Remove from favourites'
          : extra?.star
            ? 'Add to Starred'
            : 'Add to favourites',
        onSelect: () => void toggleFavourite(item)
      },
      !locked && hasTrash(item.volume) && { label: 'Move to Trash', onSelect: () => void trash([item]) },
      !locked && {
        label: 'Delete permanently',
        onSelect: () => setTask({ kind: 'delete', items: [item] })
      },
      item.volume !== 'drive' && { label: 'Back up to Google Drive', onSelect: () => void backUp([item]) },
      {
        label: 'Download to this device',
        onSelect: () =>
          void exportToDevice([item]).then(
            ({ name, bytes: size }) => toast(`${name} (${bytes(size)}) handed to your browser’s downloads`),
            sorry
          )
      },
      { label: file ? 'File info' : 'Folder info', onSelect: () => setTask({ kind: 'info', item }) }
    ];
  };

  const ui = task && (
    <>
      {task.kind === 'rename' && <RenameDialog item={task.item} onClose={close} onDone={done} />}
      {task.kind === 'folder' && (
        <FolderDialog volume={task.volume} dir={task.dir} onClose={close} onDone={done} />
      )}
      {task.kind === 'info' && <InfoDialog item={task.item} onClose={close} />}
      {task.kind === 'open' && <OpenWith item={task.item} onClose={close} />}
      {task.kind === 'extract' && <Extract item={task.item} onClose={close} onDone={done} />}
      {(task.kind === 'copy' || task.kind === 'move') && (
        <Destination
          how={task.kind}
          items={task.items}
          onClose={close}
          onDone={(to) => void put(task.items, to, task.kind)}
        />
      )}
      {task.kind === 'delete' && (
        <Alert
          open
          onClose={close}
          title={`Delete ${plural(task.items.length, 'item')} permanently?`}
          actions={
            <>
              <Btn onClick={close}>Cancel</Btn>
              <Btn look='danger' onClick={() => void wipe(task.items)}>
                Delete
              </Btn>
            </>
          }
        >
          {named(task.items)} will be gone for good. This cannot be undone.
          {hasTrash(task.items[0].volume) &&
            ` Files in Trash are kept for ${Math.round(KEPT_FOR / 86_400_000)} days.`}
        </Alert>
      )}
    </>
  );
  return { start: setTask, trash, put, menuFor, ui };
}

function RenameDialog({
  item,
  onClose,
  onDone
}: {
  item: FileRef;
  onClose: () => void;
  onDone: () => void;
}): React.JSX.Element {
  const siblings = useDir(item.volume, dirname(item.path));
  const current = basename(item.path);
  return (
    <Prompt
      title='Rename'
      label='Name'
      initial={current}
      action='OK'
      check={(value) =>
        nameProblem(
          value,
          (siblings ?? []).map((entry) => entry.name),
          current
        )
      }
      onClose={onClose}
      onDone={(value) =>
        void rename(item, value).then((path) => {
          followMove(item, { volume: item.volume, path });
          onDone();
        }, sorry)
      }
    />
  );
}

export function FolderDialog({
  volume,
  dir,
  onClose,
  onDone
}: {
  volume: string;
  dir: string;
  onClose: () => void;
  onDone: (path: string) => void;
}): React.JSX.Element {
  const siblings = useDir(volume, dir);
  return (
    <Prompt
      title='New folder'
      label='Folder name'
      action='Create'
      check={(value) =>
        nameProblem(
          value,
          (siblings ?? []).map((entry) => entry.name)
        )
      }
      onClose={onClose}
      onDone={(value) => void newFolder(volume, dir, value).then(onDone, sorry)}
    />
  );
}

function InfoDialog({ item, onClose }: { item: FileRef; onClose: () => void }): React.JSX.Element {
  const [info, setInfo] = useState<{ entry: VStat; size: number; count: number; place: string }>();
  useEffect(() => {
    let alive = true;
    void Promise.all([vfs.stat(item.volume, item.path), measure(item), reachableVolumes()]).then(
      ([entry, { size, files: count }, volumes]) => {
        const place = volumes.find(({ id }) => id === item.volume)?.name ?? item.volume;
        if (alive && entry) setInfo({ entry, size, count, place });
      }
    );
    return () => void (alive = false);
  }, [item]);
  const rows: [string, string][] = info
    ? [
        ['Name', info.entry.name],
        ['Type', info.entry.type === 'dir' ? 'Folder' : `${kindOf(info.entry)} (${mimeOf(info.entry.path)})`],
        [
          'Size',
          info.entry.type === 'dir'
            ? `${bytes(info.size)} in ${plural(info.count, 'file')}`
            : bytes(info.size)
        ],
        ['Modified', exactly(info.entry.mtime)],
        ['Location', `${info.place}${dirname(info.entry.path)}`]
      ]
    : [];
  return (
    <Alert open onClose={onClose} title='Details' actions={<Btn onClick={onClose}>OK</Btn>}>
      <dl className='flex flex-col gap-3'>
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt className='text-xs'>{term}</dt>
            <dd className='text-sm break-words text-(--text)'>{value}</dd>
          </div>
        ))}
      </dl>
    </Alert>
  );
}

function OpenWith({ item, onClose }: { item: FileRef; onClose: () => void }): React.JSX.Element {
  return (
    <Sheet open onClose={onClose} label='Open with'>
      <h2 className='px-6 pb-2 text-lg'>Open with</h2>
      {openersFor(item).map(({ appId, label, run }) => (
        <button
          key={appId}
          type='button'
          onClick={() => {
            onClose();
            run();
          }}
          className={cn('flex h-14 w-full items-center gap-4 px-6 text-left text-base', TAP)}
        >
          <Icon name='open_in_new' className='text-(--sub)' /> {label}
        </button>
      ))}
    </Sheet>
  );
}

function Extract({
  item,
  onClose,
  onDone
}: {
  item: FileRef;
  onClose: () => void;
  onDone: () => void;
}): React.JSX.Element {
  const [names, setNames] = useState<{ list: { name: string; size: number }[]; problem?: string }>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void Promise.all([vfs.read(item.volume, item.path), import('fflate')]).then(([data, { unzip }]) => {
      const list: { name: string; size: number }[] = [];
      // Only looks at the table of contents: nothing is unpacked yet.
      unzip(
        data,
        {
          filter: ({ name, originalSize }) => {
            if (!name.endsWith('/')) list.push({ name, size: originalSize });
            return false;
          }
        },
        (error) =>
          alive &&
          setNames(error ? { list: [], problem: 'This archive is damaged and cannot be opened.' } : { list })
      );
    });
    return () => void (alive = false);
  }, [item]);
  const total = names?.list.reduce((sum, file) => sum + file.size, 0) ?? 0;
  return (
    <Alert
      open
      onClose={onClose}
      title='Extract'
      actions={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            disabled={!names?.list.length || busy}
            onClick={() => {
              setBusy(true);
              void unzipInPlace(item.volume, item.path).then(
                (out) => {
                  onDone();
                  toast(`${plural(out.length, 'file')} extracted`);
                },
                (error: unknown) => {
                  onClose();
                  sorry(error);
                }
              );
            }}
          >
            {busy ? 'Extracting' : 'Extract'}
          </Btn>
        </>
      }
    >
      <p className='mb-2 break-words'>
        {basename(item.path)}
        {names && !names.problem && `, ${plural(names.list.length, 'file')}, ${bytes(total)} unpacked`}
      </p>
      {names?.problem && <p className='text-(--error)'>{names.problem}</p>}
      <ul className='thin-scrollbar max-h-52 overflow-y-auto'>
        {names?.list.slice(0, 200).map((file) => (
          <li key={file.name} className='flex justify-between gap-3 py-1'>
            <span className='truncate text-(--text)'>{file.name}</span>
            <span className='shrink-0 tabular-nums'>{bytes(file.size)}</span>
          </li>
        ))}
      </ul>
    </Alert>
  );
}

/** Picks a folder on any disk that can be written to. */
function Destination({
  how,
  items,
  onClose,
  onDone
}: {
  how: 'copy' | 'move';
  items: FileRef[];
  onClose: () => void;
  onDone: (to: { volume: string; dir: string }) => void;
}): React.JSX.Element {
  const volumes = useVolumes();
  const [at, setAt] = useState<{ volume: VolumeInfo; dir: string }>();
  const [naming, setNaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const verb = how === 'copy' ? 'Copy' : 'Move';
  return (
    <Dialog
      open
      onClose={onClose}
      label={`${verb} to`}
      fullScreenOnNarrow
      className={cn(M3, 'flex h-[600px] w-[480px] flex-col rounded-[28px] bg-(--surface) dark:bg-(--high)')}
    >
      <header className='flex h-16 shrink-0 items-center gap-2 px-2'>
        <IconBtn
          icon={at ? 'arrow_back' : 'close'}
          label={at ? 'Back' : 'Close'}
          onClick={() => {
            if (!at) onClose();
            else setAt(at.dir === '/' ? undefined : { ...at, dir: dirname(at.dir) });
          }}
        />
        <h2 className='min-w-0 flex-1 truncate text-xl'>
          {at ? basename(at.dir) || at.volume.name : `${verb} ${named(items)} to`}
        </h2>
        {at && <IconBtn icon='create_new_folder' label='New folder' onClick={() => setNaming(true)} />}
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto'>
        {at ? (
          <Folders
            volume={at.volume.id}
            dir={at.dir}
            hidden={how === 'move' ? items : []}
            onOpen={(dir) => setAt({ ...at, dir })}
          />
        ) : (
          volumes?.map((volume) => (
            <button
              key={volume.id}
              type='button'
              disabled={!!volume.offline}
              onClick={() => setAt({ volume, dir: '/' })}
              className={cn('flex min-h-18 w-full items-center gap-4 px-5 text-left', TAP)}
            >
              <Icon name={volume.icon} className='text-(--sub)' />
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-base'>{volume.name}</span>
                <span className='block truncate text-sm text-(--sub)'>
                  {volume.offline ? 'Not running' : volume.detail}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
      {at && (
        <footer className='flex shrink-0 justify-end gap-2 border-t border-(--hair) p-3'>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn
            look='filled'
            disabled={busy}
            onClick={() => {
              setBusy(true);
              onDone({ volume: at.volume.id, dir: at.dir });
            }}
          >
            {verb} here
          </Btn>
        </footer>
      )}
      {at && naming && (
        <FolderDialog
          volume={at.volume.id}
          dir={at.dir}
          onClose={() => setNaming(false)}
          onDone={(dir) => {
            setNaming(false);
            setAt({ ...at, dir });
          }}
        />
      )}
    </Dialog>
  );
}

function Folders({
  volume,
  dir,
  hidden,
  onOpen
}: {
  volume: string;
  dir: string;
  hidden: FileRef[];
  onOpen: (dir: string) => void;
}): React.JSX.Element {
  const entries = useDir(volume, dir);
  const shown = sortEntries(entries ?? [], 'name').filter(
    (entry) => !hidden.some((item) => item.volume === volume && item.path === entry.path)
  );
  return (
    <>
      {entries && !shown.length && (
        <p className='px-6 py-10 text-center text-sm text-(--sub)'>This folder is empty</p>
      )}
      {shown.map((entry) => (
        <button
          key={entry.path}
          type='button'
          disabled={entry.type === 'file'}
          onClick={() => onOpen(entry.path)}
          className={cn('flex h-14 w-full items-center gap-4 px-4 text-left', TAP)}
        >
          <FileTile volume={volume} entry={entry} size={36} />
          <span className='min-w-0 flex-1 truncate text-base'>{entry.name}</span>
        </button>
      ))}
    </>
  );
}
