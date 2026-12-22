import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeft,
  Check,
  Download,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode,
  FileText,
  Folder,
  HardDrive,
  ImageIcon,
  Import,
  LayoutGrid,
  List,
  Camera,
  Clock,
  X
} from 'lucide-react';
import { dirname, vfs } from '@/kernel/vfs';
import { bytes, shortDate } from './format';
import { useMediaUrl, vfsUrl } from './media-url';
import { accepts, extensionOf, mimeOf } from './mime';
import { describeFile, filesBelow, filesFromDrop, importToPhone, PHONE, unzipInPlace } from './phone-files';
import { Spinner } from './spinner';
import type { LucideIcon } from 'lucide-react';
import type { VStat } from '@/kernel/vfs';
import type { PickOptions } from './file-picker';
import type { PickedFile, SourceFile } from './phone-files';

interface Place {
  id: string;
  name: string;
  icon: LucideIcon;
  volume: string;
  dir: string;
  /** Lists files from everywhere below instead of one folder. */
  flat?: boolean;
}
const PLACES: Place[] = [
  { id: 'recent', name: 'Recent', icon: Clock, volume: PHONE, dir: '/', flat: true },
  { id: 'downloads', name: 'Downloads', icon: Download, volume: PHONE, dir: '/Download' },
  { id: 'camera', name: 'Camera', icon: Camera, volume: PHONE, dir: '/DCIM/Camera' },
  { id: 'pictures', name: 'Pictures', icon: ImageIcon, volume: PHONE, dir: '/Pictures' },
  { id: 'documents', name: 'Documents', icon: FileText, volume: PHONE, dir: '/Documents' },
  { id: 'phone', name: 'Internal storage', icon: Folder, volume: PHONE, dir: '/' },
  { id: 'drive', name: 'Drive', icon: HardDrive, volume: 'drive', dir: '/' }
];

const iconFor = (path: string): LucideIcon => {
  const mime = mimeOf(path);
  if (mime.startsWith('audio/')) return FileAudio;
  if (/zip|gzip|tar/.test(mime)) return FileArchive;
  if (/python|javascript|typescript|html|css|json|shell|yaml/.test(mime)) return FileCode;
  if (mime.startsWith('text/') || mime === 'application/pdf') return FileText;
  return FileIcon;
};

function Thumb({
  volume,
  path,
  className
}: {
  volume: string;
  path: string;
  className?: string;
}): React.JSX.Element {
  const mime = mimeOf(path);
  const visual = /^(image|video)\//.test(mime);
  const url = useMediaUrl(visual ? vfsUrl(volume, path) : undefined);
  const [failed, setFailed] = useState(false);
  if (visual && url && !failed)
    return mime.startsWith('video/') ? (
      <video
        src={`${url}#t=0.1`}
        muted
        playsInline
        preload='metadata'
        className={cn('object-cover', className)}
        onError={() => setFailed(true)}
      />
    ) : (
      <img
        src={url}
        alt=''
        draggable={false}
        className={cn('object-cover', className)}
        onError={() => setFailed(true)}
      />
    );
  return (
    <span className={cn('grid place-items-center bg-neutral-500/12', className)}>
      <span className='flex flex-col items-center gap-1 opacity-60'>
        {createElement(iconFor(path), { size: 26, strokeWidth: 1.6, 'aria-hidden': true })}
        <span className='text-[10px] font-medium uppercase'>{extensionOf(path).slice(0, 5)}</span>
      </span>
    </span>
  );
}

const nameOfDir = (dir: string): string =>
  ({ '/': 'Internal storage', '/Download': 'Downloads' })[dir] ?? dir.slice(dir.lastIndexOf('/') + 1);

export function FilePickerSheet({
  accept,
  multiple = false,
  directory = false,
  title,
  max = Infinity,
  start,
  close
}: PickOptions & { close: (files?: PickedFile[]) => void }): React.JSX.Element {
  const [place, setPlace] = useState<Place>(
    PLACES.find(({ id }) => id === start) ?? PLACES[directory ? 1 : 0]
  );
  const [dir, setDir] = useState(place.dir);
  const [entries, setEntries] = useState<VStat[]>();
  const [grid, setGrid] = useState(!directory);
  const [chosen, setChosen] = useState<PickedFile[]>([]);
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [dragging, setDragging] = useState(false);
  const [hasDrive, setHasDrive] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const allowed = directory ? '.zip' : accept;

  useEffect(() => {
    void vfs.tree('drive').then((all) => setHasDrive(all.some((entry) => entry.type === 'file')));
  }, []);

  useEffect(() => {
    let alive = true;
    const load = (): void =>
      void (
        place.flat
          ? vfs.tree(place.volume, '/').then((all) =>
              all
                .filter((e) => e.type === 'file')
                .sort((a, b) => b.mtime - a.mtime)
                .slice(0, 60)
            )
          : vfs.list(place.volume, dir)
      ).then(
        (list) => alive && setEntries(list.filter((e) => !e.name.startsWith('.'))),
        () => alive && setEntries([])
      );
    load();
    const stop = vfs.watch(place.volume, load);
    return () => {
      alive = false;
      stop();
    };
  }, [place, dir]);

  const shown = useMemo(
    () => (entries ?? []).filter((entry) => entry.type === 'dir' || directory || accepts(accept, entry.name)),
    [entries, accept, directory]
  );
  const go = (next: Place): void => {
    setEntries(undefined);
    setPlace(next);
    setDir(next.dir);
  };
  const enter = (path: string): void => {
    setEntries(undefined);
    setDir(path);
  };

  const run = async (label: string, work: () => Promise<PickedFile[] | null>): Promise<void> => {
    setBusy(label);
    setProblem(undefined);
    try {
      const files = await work();
      if (files) return close(files.slice(0, directory ? undefined : max));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Something went wrong.');
    }
    setBusy(undefined);
  };

  const openZip = (volume: string, path: string): Promise<void> =>
    run('Extracting…', () =>
      unzipInPlace(volume, path).catch((error: Error) => {
        throw /archive/i.test(error.message) ? error : new Error('This is not a valid .zip file.');
      })
    );

  const tap = (entry: VStat): void => {
    if (entry.type === 'dir') return enter(entry.path);
    if (directory) return void (accepts('.zip', entry.name) && openZip(place.volume, entry.path));
    const file = describeFile(place.volume, entry);
    if (!multiple) return close([file]);
    setChosen((old) =>
      old.some((f) => f.url === file.url)
        ? old.filter((f) => f.url !== file.url)
        : old.length < max
          ? [...old, file]
          : old
    );
  };

  const take = (found: SourceFile[]): Promise<void> =>
    run('Importing…', async () => {
      if (!found.length) return null;
      const { files, skipped } = await importToPhone(found, {
        accept: directory ? undefined : accept,
        onProgress: (done, total) => total > 1 && setBusy(`Importing ${done + 1} of ${total}…`)
      });
      if (directory && files.length === 1 && accepts('.zip', files[0].name))
        return unzipInPlace(files[0].volume, files[0].path);
      if (skipped.length && !files.length) throw new Error(`${skipped[0].name}: ${skipped[0].reason}.`);
      return files.length ? [...chosen, ...files] : null;
    });
  const fromInput = (list: FileList | null): void =>
    void take(
      [...(list ?? [])].map((file) => ({ file, relativePath: file.webkitRelativePath || file.name }))
    );

  const home = place.flat || dir === place.dir;
  const places = PLACES.filter((p) => (p.id !== 'drive' || hasDrive) && !(directory && p.flat));
  const round = 'grid size-10 shrink-0 place-items-center rounded-full hover:bg-current/8';

  return (
    <div
      className='relative flex flex-col'
      aria-label='Choose files'
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const pending = filesFromDrop(e.dataTransfer);
        void pending.then(take);
      }}
    >
      <div className='sticky top-0 z-10 bg-white dark:bg-[#1e1f24]'>
        <div className='flex items-center gap-1 px-2'>
          <button
            type='button'
            className={round}
            aria-label={home ? 'Close' : 'Back'}
            onClick={() => (home ? close() : enter(dirname(dir)))}
          >
            {home ? <X size={22} /> : <ArrowLeft size={22} />}
          </button>
          <h2 className='min-w-0 flex-1 truncate text-lg'>
            {home && title
              ? title
              : place.flat
                ? 'Recent files'
                : dir === place.dir
                  ? place.name
                  : nameOfDir(dir)}
          </h2>
          <button
            type='button'
            className={round}
            aria-label={grid ? 'List view' : 'Grid view'}
            onClick={() => setGrid(!grid)}
          >
            {grid ? <List size={20} /> : <LayoutGrid size={20} />}
          </button>
        </div>
        <div
          className='no-scrollbar flex gap-2 overflow-x-auto px-4 py-2'
          role='tablist'
          aria-label='Locations'
        >
          {places.map((p) => (
            <button
              key={p.id}
              type='button'
              role='tab'
              aria-selected={p.id === place.id}
              className='flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-neutral-400/50 px-3 text-sm aria-selected:border-transparent aria-selected:bg-[#c2e7ff] aria-selected:text-[#001d35] dark:aria-selected:bg-[#004a77] dark:aria-selected:text-[#c2e7ff]'
              onClick={() => go(p)}
            >
              <p.icon size={16} aria-hidden /> {p.name}
            </button>
          ))}
        </div>
      </div>

      <div className='min-h-72 px-3 pb-3'>
        {busy ? (
          <div className='flex h-72 flex-col items-center justify-center gap-4 text-sm opacity-80'>
            <Spinner variant='android' size={36} color='#0b57d0' />
            {busy}
          </div>
        ) : entries === undefined ? (
          <div className='h-72' />
        ) : !shown.length ? (
          <div className='flex h-72 flex-col items-center justify-center gap-2 text-center'>
            <Folder size={44} strokeWidth={1.2} className='opacity-40' aria-hidden />
            <p className='text-base'>No items</p>
            <p className='max-w-64 text-sm opacity-65'>
              Import something from the device you are playing on.
            </p>
          </div>
        ) : grid ? (
          <div className='grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2 p-1'>
            {shown.map((entry) => {
              const at = chosen.findIndex((f) => f.path === entry.path && f.volume === place.volume);
              return (
                <button
                  key={entry.path}
                  type='button'
                  aria-pressed={multiple && entry.type === 'file' ? at >= 0 : undefined}
                  aria-label={entry.name}
                  className='group relative min-w-0 text-left'
                  onClick={() => tap(entry)}
                >
                  {entry.type === 'dir' ? (
                    <span className='grid aspect-square w-full place-items-center rounded-xl bg-neutral-500/10'>
                      <Folder
                        size={40}
                        fill='currentColor'
                        strokeWidth={0}
                        className='opacity-55'
                        aria-hidden
                      />
                    </span>
                  ) : (
                    <Thumb
                      volume={place.volume}
                      path={entry.path}
                      className={cn(
                        'aspect-square w-full rounded-xl transition-transform',
                        at >= 0 && 'scale-90 outline-3 outline-[#0b57d0] dark:outline-[#a8c7fa]'
                      )}
                    />
                  )}
                  {at >= 0 && (
                    <span className='absolute top-1 left-1 grid size-6 place-items-center rounded-full bg-[#0b57d0] text-xs font-medium text-white'>
                      {at + 1}
                    </span>
                  )}
                  <span className='mt-1 block truncate px-0.5 text-xs'>{entry.name}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <ul>
            {shown.map((entry) => {
              const picked = chosen.some((f) => f.path === entry.path && f.volume === place.volume);
              const usable = entry.type === 'dir' || !directory || accepts(allowed, entry.name);
              return (
                <li key={entry.path}>
                  <button
                    type='button'
                    disabled={!usable}
                    aria-pressed={multiple && entry.type === 'file' ? picked : undefined}
                    className='flex w-full items-center gap-4 rounded-xl px-2 py-2 text-left hover:bg-current/6 disabled:opacity-45'
                    onClick={() => tap(entry)}
                  >
                    {entry.type === 'dir' ? (
                      <span className='grid size-10 shrink-0 place-items-center rounded-lg bg-neutral-500/12'>
                        <Folder
                          size={22}
                          fill='currentColor'
                          strokeWidth={0}
                          className='opacity-60'
                          aria-hidden
                        />
                      </span>
                    ) : (
                      <Thumb
                        volume={place.volume}
                        path={entry.path}
                        className='size-10 shrink-0 overflow-hidden rounded-lg [&_svg]:size-5 [&_span_span]:hidden'
                      />
                    )}
                    <span className='min-w-0 flex-1'>
                      <span className='block truncate text-[15px]'>{entry.name}</span>
                      <span className='block text-xs opacity-65'>
                        {shortDate(entry.mtime)}
                        {entry.type === 'file' && ` · ${bytes(entry.size)}`}
                      </span>
                    </span>
                    {picked && <Check size={20} className='text-[#0b57d0] dark:text-[#a8c7fa]' aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className='sticky bottom-0 border-t border-neutral-500/20 bg-white px-4 pt-3 pb-6 dark:bg-[#1e1f24]'>
        {problem && (
          <p role='alert' className='mb-2 text-sm text-red-600 dark:text-red-400'>
            {problem}
          </p>
        )}
        <div className='flex flex-wrap items-center gap-2'>
          <button
            type='button'
            disabled={Boolean(busy)}
            className='flex h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-[#0b57d0] hover:bg-current/8 disabled:opacity-50 dark:text-[#a8c7fa]'
            onClick={() => input.current?.click()}
          >
            <Import size={18} aria-hidden /> {directory ? 'Import .zip' : 'Import from this device'}
          </button>
          {directory && (
            <button
              type='button'
              disabled={Boolean(busy)}
              className='flex h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-[#0b57d0] hover:bg-current/8 disabled:opacity-50 dark:text-[#a8c7fa]'
              onClick={() => folderInput.current?.click()}
            >
              <Folder size={18} aria-hidden /> Import folder
            </button>
          )}
          {(multiple || directory) && (
            <button
              type='button'
              disabled={
                Boolean(busy) || (directory ? place.flat || dir === '/' || !entries?.length : !chosen.length)
              }
              className='ml-auto h-10 rounded-full bg-[#0b57d0] px-6 text-sm font-medium text-white disabled:opacity-40 dark:bg-[#a8c7fa] dark:text-[#062e6f]'
              onClick={() =>
                directory
                  ? void run('Reading folder…', async () => {
                      const files = await filesBelow(place.volume, dir);
                      if (!files.length) throw new Error('This folder is empty.');
                      return files;
                    })
                  : close(chosen)
              }
            >
              {directory ? 'Use this folder' : chosen.length ? `Add (${chosen.length})` : 'Add'}
            </button>
          )}
        </div>
      </div>

      {dragging && (
        <div className='pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-[#0b57d0] bg-[#0b57d0]/12 text-base font-medium backdrop-blur-[1px]'>
          Drop to import
        </div>
      )}
      <input
        ref={input}
        type='file'
        hidden
        multiple={multiple && !directory}
        accept={allowed}
        data-testid='import-files'
        onChange={(e) => {
          fromInput(e.target.files);
          e.target.value = '';
        }}
      />
      {directory && (
        <input
          ref={(element) => {
            folderInput.current = element;
            element?.setAttribute('webkitdirectory', '');
          }}
          type='file'
          hidden
          data-testid='import-folder'
          onChange={(e) => {
            fromInput(e.target.files);
            e.target.value = '';
          }}
        />
      )}
    </div>
  );
}
