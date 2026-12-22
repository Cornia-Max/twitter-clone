import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { Virtuoso } from 'react-virtuoso';
import { onBack, os, share, toast } from '@/os/api';
import { basename, dirname, normalizePath, useDir, vfs } from '@/kernel/vfs';
import { clock, DAY, useNow } from '@/kernel/clock';
import { bytes, plural } from '@/ui/format';
import { filesFromDrop, importToPhone } from '@/ui/phone-files';
import { useLongPress } from '@/ui/gestures';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { vfsUrl } from '@/ui/media';
import { allApps, openApp } from '@/os/api';
import { Alert, Btn, Empty, Icon, IconBtn, M3, More, Sheet, TAP } from '../../shared/kit';
import { DayGrid, dayName } from '../../shared/day-grid';
import { parseRoute, routeTo } from '../../shared/route';
import { Thumb } from '../../shared/thumb';
import { openFile } from '../open';
import { categoryOf, duplicates, exportToDevice, isReadOnly, sortEntries, SORTS } from '../ops';
import { files, isFavourite } from '../state';
import { daysLeft, deleteForever, pathInTrash, restore, trash, TRASH } from '../trash';
import { phoneStorage, useTree, useVolumes } from '../volumes';
import { useFileActions } from './actions';
import { detailOf, FileTile, iconOf, isPicture, when } from './look';
import { FilePreview } from './preview';
import type { VStat } from '@/kernel/vfs';
import type { SurfaceProps } from '@/contracts/module';
import type { SourceFile } from '@/ui/phone-files';
import type { IconName } from '../../shared/kit';
import type { FileRef } from '../ops';
import type { Trashed } from '../trash';
import type { FileActions } from './actions';

const LOOK = cn(
  M3,
  '[--page:#F3F6FB] [--bar:#E9EDF6] [--card:#FFFFFF] [--tile:#F0F3F8] [--accent:#0B6BA8] dark:[--page:#131314] dark:[--bar:#1E1F20] dark:[--card:#1E1F20] dark:[--tile:#1E1F20] dark:[--accent:#8AC7F5]'
);

type Go = SurfaceProps['navigate'];
const folderRoute = (volume: string, path: string): string => routeTo('/', { volume, path });
const isHidden = (path: string): boolean => path.split('/').some((part) => part.startsWith('.'));

export default function Files({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const { pathname, segments, query } = parseRoute(path);
  const volume = query.get('volume') ?? 'phone';
  const actions = useFileActions();

  let page: React.ReactNode;
  if (pathname === '/' && !query.has('path') && !query.has('volume')) page = <Home go={navigate} />;
  else if (pathname === '/')
    page = (
      <Place
        key={volume}
        volume={volume}
        path={query.get('path') ?? '/'}
        go={navigate}
        back={back}
        actions={actions}
      />
    );
  else if (pathname === '/open')
    page = <Viewer volume={volume} path={query.get('path') ?? '/'} back={back} actions={actions} />;
  else if (segments[0] === 'category')
    page = <CategoryPage key={segments[1]} id={segments[1]} go={navigate} back={back} actions={actions} />;
  else if (pathname === '/favourites') page = <Favourites go={navigate} back={back} actions={actions} />;
  else if (pathname === '/trash') page = <TrashPage back={back} />;
  else if (pathname === '/clean') page = <Clean go={navigate} back={back} actions={actions} />;
  else if (pathname === '/search')
    page = <Search first={query.get('q') ?? ''} go={navigate} back={back} actions={actions} />;
  else if (pathname === '/apps') page = <Apps back={back} />;
  else
    page = (
      <Place
        key='phone'
        volume='phone'
        path={decodeURIComponent(pathname)}
        go={navigate}
        back={back}
        actions={actions}
      />
    );

  return (
    <div className={cn(LOOK, '@container relative flex h-full flex-col overflow-hidden bg-(--page)')}>
      {page}
      {actions.ui}
    </div>
  );
}

/* ----------------------------------------------------- import ---------------------------------------------------- */

async function bringIn(sources: SourceFile[]): Promise<void> {
  if (!sources.length) return;
  const { files: done, skipped } = await importToPhone(sources);
  if (done.length)
    toast(`${plural(done.length, 'file')} saved to Downloads`, {
      label: 'Show',
      run: () => openApp('files', folderRoute('phone', '/Download'))
    });
  for (const { name, reason } of skipped.slice(0, 2)) toast(`${name}: ${reason}`);
}

function useImport(): { open: () => void; input: React.ReactNode } {
  const field = useRef<HTMLInputElement>(null);
  return {
    open: () => field.current?.click(),
    input: (
      <input
        ref={field}
        type='file'
        multiple
        hidden
        onChange={(event) => {
          const list = [...(event.target.files ?? [])].map((file) => ({ file, relativePath: file.name }));
          event.target.value = '';
          void bringIn(list);
        }}
      />
    )
  };
}

/* ------------------------------------------------------ home ----------------------------------------------------- */

const usePhoneFiles = (): VStat[] | undefined => {
  const all = useTree('phone');
  const hidden = files.use((s) => s.showHidden);
  return useMemo(
    () => all?.filter((entry) => entry.type === 'file' && (hidden || !isHidden(entry.path))),
    [all, hidden]
  );
};

const CATEGORIES: [id: string, name: string, icon: IconName][] = [
  ['downloads', 'Downloads', 'download'],
  ['images', 'Images', 'image'],
  ['videos', 'Videos', 'movie'],
  ['audio', 'Audio', 'music_note'],
  ['documents', 'Documents', 'draft'],
  ['apps', 'Apps', 'apps']
];
const inCategory = (id: string, path: string): boolean =>
  id === 'downloads'
    ? path.startsWith('/Download/')
    : id === 'documents'
      ? /^(documents|archives|code)$/.test(categoryOf(path))
      : categoryOf(path) === id;
const placeName = (path: string): string => {
  const folder = path.split('/')[1];
  if (folder === 'DCIM') return 'Camera';
  return path.split('/').length > 2 ? (folder === 'Download' ? 'Downloads' : folder) : 'Internal storage';
};
const sizeOf = (list: { size: number }[]): number => list.reduce((sum, { size }) => sum + size, 0);
const appBytes = (installed: string[]): number =>
  allApps()
    .filter(({ id }) => installed.includes(id))
    .reduce((sum, app) => sum + (app.store?.sizeMb ?? 0) * 1e6, 0);

function Card({
  icon,
  name,
  detail,
  onClick,
  disabled
}: {
  icon: IconName;
  name: string;
  detail?: string;
  onClick: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      disabled={disabled}
      className={cn('flex h-[63px] min-w-0 items-center gap-4 rounded-lg bg-(--card) px-4 text-left', TAP)}
    >
      <Icon name={icon} className='text-(--accent)' />
      <span className='min-w-0'>
        <span className='block truncate text-[15px] leading-5 font-medium'>{name}</span>
        {detail && <span className='block truncate text-[13px] leading-4 text-(--sub)'>{detail}</span>}
      </span>
    </button>
  );
}

function Heading({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <h2 className='px-1 pt-6 pb-3 text-[15px] font-medium'>{children}</h2>;
}

function Home({ go }: { go: Go }): React.JSX.Element {
  const all = usePhoneFiles();
  const volumes = useVolumes();
  const installed = os.use((s) => s.installed);
  const trashed = trash.use((s) => Object.keys(s.items).length);
  const [drawer, setDrawer] = useState(false);
  const [dropping, setDropping] = useState(false);
  const bring = useImport();
  const [space, setSpace] = useState<{ used: number; total: number } | null>(null);
  useEffect(() => void phoneStorage().then(setSpace), [all]);

  const recents = useMemo(() => {
    const groups = Map.groupBy(
      [...(all ?? [])].sort((a, b) => b.mtime - a.mtime).slice(0, 120),
      (file) => `${placeName(file.path)}|${isPicture(file.path) ? categoryOf(file.path) : 'other'}`
    );
    return [...groups].slice(0, 8).map(([key, list]) => {
      const [place, kind] = key.split('|');
      return { key, place, kind, list };
    });
  }, [all]);

  return (
    <div
      className='thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-8'
      onDragOver={(event) => (event.preventDefault(), setDropping(true))}
      onDragLeave={(event) => event.currentTarget === event.target && setDropping(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        void filesFromDrop(event.dataTransfer).then(bringIn);
      }}
    >
      <div className='mx-auto max-w-5xl px-3'>
        <div className='sticky top-0 z-10 bg-(--page) pt-2 pb-1'>
          <div className='flex h-12 items-center rounded-full bg-(--card)'>
            <IconBtn icon='menu' label='Menu' onClick={() => setDrawer(true)} />
            <button
              type='button'
              onClick={() => go('/search')}
              className='h-full min-w-0 flex-1 text-left text-[15px] text-(--sub)'
            >
              Search files
            </button>
            <IconBtn icon='search' label='Search' onClick={() => go('/search')} />
          </div>
        </div>

        {recents.length > 0 && (
          <>
            <Heading>Recents</Heading>
            <div className='-mx-3 flex gap-2.5 overflow-x-auto px-4 [scrollbar-width:none]'>
              {recents.map(({ key, place, kind, list }) => (
                <button
                  key={key}
                  type='button'
                  onClick={() =>
                    list.length === 1
                      ? openFile({ volume: 'phone', path: list[0].path })
                      : go(
                          kind === 'other' ? folderRoute('phone', dirname(list[0].path)) : `/category/${kind}`
                        )
                  }
                  className='w-[135px] shrink-0 text-left'
                >
                  <span
                    className={cn(
                      'grid h-[135px] gap-0.5 overflow-hidden rounded-[10px] bg-(--card)',
                      list.length > 1 && 'grid-cols-2',
                      list.length > 2 && 'grid-rows-2'
                    )}
                  >
                    {list.slice(0, 4).map((file, i) => (
                      <span
                        key={file.path}
                        className={cn(
                          'relative grid min-h-0 place-items-center overflow-hidden bg-(--high)',
                          list.length === 3 && i === 2 && 'col-span-2'
                        )}
                      >
                        {isPicture(file.path) ? (
                          <Thumb
                            volume='phone'
                            path={file.path}
                            version={file.mtime}
                            className='absolute inset-0 h-full w-full'
                          />
                        ) : (
                          <Icon name={iconOf(file)} className='text-(--accent)' />
                        )}
                      </span>
                    ))}
                  </span>
                  <span className='mt-2 block truncate text-sm font-medium'>
                    {list.length === 1 ? list[0].name : place}
                  </span>
                  <span className='block truncate text-xs text-(--sub)'>
                    {list.length === 1
                      ? when(list[0].mtime)
                      : kind === 'images'
                        ? 'Images'
                        : kind === 'videos'
                          ? 'Videos'
                          : plural(list.length, 'file')}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        <Heading>Categories</Heading>
        <div className='grid grid-cols-2 gap-2 @2xl:grid-cols-3'>
          {CATEGORIES.map(([id, name, icon]) => (
            <Card
              key={id}
              icon={icon}
              name={name}
              detail={
                id === 'apps'
                  ? bytes(appBytes(installed), { digits: 0 })
                  : all && bytes(sizeOf(all.filter((file) => inCategory(id, file.path))))
              }
              onClick={() => go(id === 'apps' ? '/apps' : `/category/${id}`)}
            />
          ))}
        </div>

        <Heading>Collections</Heading>
        <div className='grid grid-cols-2 gap-2 @2xl:grid-cols-3'>
          <Card icon='star' name='Favourites' onClick={() => go('/favourites')} />
          <Card icon='delete' name='Trash' detail={plural(trashed, 'item')} onClick={() => go('/trash')} />
        </div>

        <Heading>Storage devices</Heading>
        <div className='grid gap-2 @2xl:grid-cols-2'>
          {volumes?.map((volume) => (
            <Card
              key={volume.id}
              icon={volume.icon}
              name={volume.name}
              detail={
                volume.id === 'phone' && space
                  ? `${bytes(Math.max(0, space.total - space.used))} free`
                  : volume.offline
                    ? 'Not running'
                    : volume.detail
              }
              onClick={() => go(folderRoute(volume.id, '/'))}
            />
          ))}
        </div>
      </div>
      {dropping && (
        <div className='pointer-events-none absolute inset-3 grid place-items-center rounded-3xl border-2 border-dashed border-(--primary) bg-(--page)/85 text-lg font-medium text-(--primary)'>
          Drop to save in Downloads
        </div>
      )}
      <Dialog
        open={drawer}
        onClose={() => setDrawer(false)}
        label='Files'
        placement='left'
        className={cn(LOOK, 'w-[300px] rounded-r-2xl bg-(--card) py-4')}
      >
        <p className='flex items-center gap-3 px-6 pb-4 text-xl'>
          <BrandLogo brand='files' size={28} /> Files
        </p>
        {(
          [
            ['cleaning_services', 'Clean', () => go('/clean')],
            ['delete', 'Trash', () => go('/trash')],
            ['upload', 'Import from this device', bring.open],
            ['settings', 'Storage settings', () => openApp('settings', '/storage')]
          ] as [IconName, string, () => void][]
        ).map(([icon, label, run]) => (
          <button
            key={label}
            type='button'
            onClick={() => {
              setDrawer(false);
              run();
            }}
            className={cn('flex h-14 w-full items-center gap-4 px-6 text-left text-sm font-medium', TAP)}
          >
            <Icon name={icon} className='text-(--sub)' /> {label}
          </button>
        ))}
        <HiddenToggle />
      </Dialog>
      {bring.input}
    </div>
  );
}

function HiddenToggle(): React.JSX.Element {
  const on = files.use((s) => s.showHidden);
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      onClick={() => files.set((s) => void (s.showHidden = !s.showHidden))}
      className={cn('flex h-14 w-full items-center gap-4 px-6 text-left text-sm font-medium', TAP)}
    >
      <Icon name={on ? 'visibility' : 'visibility_off'} className='text-(--sub)' />
      <span className='flex-1'>Show hidden files</span>
      <span className='text-(--sub)'>{on ? 'On' : 'Off'}</span>
    </button>
  );
}

/* ------------------------------------------------------ parts ---------------------------------------------------- */

function Bar({
  title,
  back,
  children
}: {
  title: string;
  back: () => void;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <header className='flex h-16 shrink-0 items-center bg-(--bar) px-1'>
      <IconBtn icon='arrow_back' label='Back' onClick={back} />
      <h1 className='min-w-0 flex-1 truncate px-2 text-[22px]'>{title}</h1>
      {children}
    </header>
  );
}

const refKey = ({ volume, path }: FileRef): string => `${volume}:${path}`;

/** The chosen files of a list. Back leaves the selection first. */
function useChosen(): {
  chosen: FileRef[];
  has: (ref: FileRef) => boolean;
  toggle: (ref: FileRef) => void;
  set: (refs: FileRef[]) => void;
} {
  const [chosen, set] = useState<FileRef[]>([]);
  const any = chosen.length > 0;
  useEffect(() => (any ? onBack(() => (set([]), true)) : undefined), [any]);
  const keys = useMemo(() => new Set(chosen.map(refKey)), [chosen]);
  return {
    chosen,
    set,
    has: (ref) => keys.has(refKey(ref)),
    toggle: (ref) =>
      set((list) =>
        keys.has(refKey(ref)) ? list.filter((other) => refKey(other) !== refKey(ref)) : [...list, ref]
      )
  };
}
type Chosen = ReturnType<typeof useChosen>;

function ChosenBar({
  select,
  all,
  sizes,
  actions
}: {
  select: Chosen;
  all: FileRef[];
  sizes: number;
  actions: FileActions;
}): React.JSX.Element {
  const { chosen, set } = select;
  const locked = chosen.some(({ volume }) => isReadOnly(volume));
  return (
    <header className='flex h-16 shrink-0 items-center bg-(--bar) px-1'>
      <IconBtn icon='close' label='Clear selection' onClick={() => set([])} />
      <span className='min-w-0 flex-1 px-2'>
        <span className='block text-lg leading-6'>{chosen.length} selected</span>
        {sizes > 0 && <span className='block text-xs text-(--sub)'>{bytes(sizes)}</span>}
      </span>
      <IconBtn
        icon='share'
        label='Share'
        onClick={() =>
          void share({
            media: chosen.map(({ volume, path }) => vfsUrl(volume, path)),
            title: plural(chosen.length, 'file')
          })
        }
      />
      {!locked && (
        <IconBtn
          icon='delete'
          label='Delete'
          onClick={() => {
            const items = chosen;
            set([]);
            if (items.every(({ volume }) => volume === 'phone' || volume === 'drive'))
              void actions.trash(items);
            else actions.start({ kind: 'delete', items });
          }}
        />
      )}
      <More
        items={[
          { label: 'Select all', onSelect: () => set(all) },
          !locked && {
            label: 'Move to',
            onSelect: () => (actions.start({ kind: 'move', items: chosen }), set([]))
          },
          { label: 'Copy to', onSelect: () => (actions.start({ kind: 'copy', items: chosen }), set([])) },
          {
            label: 'Download to this device',
            onSelect: () =>
              void exportToDevice(chosen)
                .then(({ name }) => toast(`${name} handed to your browser’s downloads`))
                .finally(() => set([]))
          },
          !locked && {
            label: 'Delete permanently',
            onSelect: () => (actions.start({ kind: 'delete', items: chosen }), set([]))
          }
        ]}
      />
    </header>
  );
}

function Row({
  volume,
  entry,
  select,
  actions,
  onOpen,
  detail
}: {
  volume: string;
  entry: VStat;
  select: Chosen;
  actions: FileActions;
  onOpen: () => void;
  detail?: string;
}): React.JSX.Element {
  const ref = { volume, path: entry.path };
  const on = select.has(ref);
  const press = useLongPress(() => select.toggle(ref));
  const starred = files.use((s) => isFavourite(s.favourites, ref));
  return (
    <div className={cn('flex h-18 items-center pr-1', on && 'bg-(--active)/60')}>
      <button
        type='button'
        {...press}
        aria-pressed={select.chosen.length ? on : undefined}
        onClick={() => (select.chosen.length ? select.toggle(ref) : onOpen())}
        className={cn('flex h-full min-w-0 flex-1 items-center gap-4 pl-4 text-left', TAP)}
      >
        {on ? (
          <span className='grid size-12 shrink-0 place-items-center'>
            <Icon name='check_circle_fill' className='text-(--primary)' />
          </span>
        ) : (
          <FileTile volume={volume} entry={entry} />
        )}
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-base'>{entry.name}</span>
          <span className='flex items-center gap-1 truncate text-sm text-(--sub)'>
            {starred && <Icon name='star_fill' size={14} />}
            {detail ?? detailOf(entry)}
          </span>
        </span>
      </button>
      {!select.chosen.length && (
        <More
          items={actions.menuFor(ref, entry, { select: () => select.toggle(ref) })}
          label={`More for ${entry.name}`}
        />
      )}
    </div>
  );
}

function Tile({
  volume,
  entry,
  select,
  onOpen
}: {
  volume: string;
  entry: VStat;
  select: Chosen;
  onOpen: () => void;
}): React.JSX.Element {
  const ref = { volume, path: entry.path };
  const on = select.has(ref);
  const press = useLongPress(() => select.toggle(ref));
  return (
    <button
      type='button'
      {...press}
      aria-label={entry.name}
      aria-pressed={select.chosen.length ? on : undefined}
      onClick={() => (select.chosen.length ? select.toggle(ref) : onOpen())}
      className='absolute inset-0 overflow-hidden bg-(--high) text-left outline-none focus-visible:ring-2 focus-visible:ring-(--primary)'
    >
      {entry.type === 'file' && isPicture(entry.path) ? (
        <>
          <Thumb
            volume={volume}
            path={entry.path}
            version={entry.mtime}
            alt={entry.name}
            className={cn('h-full w-full transition-transform', on && 'scale-85 rounded-xl')}
          />
          <span className='absolute top-1.5 right-2 text-xs font-medium text-white [text-shadow:0_0_3px_rgb(0_0_0/0.8)]'>
            {bytes(entry.size)}
          </span>
        </>
      ) : (
        <span className='flex h-full flex-col items-center justify-center gap-2 p-2'>
          <Icon name={iconOf(entry)} size={36} className='text-(--accent)' />
          <span className='line-clamp-2 text-center text-xs [overflow-wrap:anywhere]'>{entry.name}</span>
        </span>
      )}
      {on && (
        <Icon
          name='check_circle_fill'
          className='absolute top-1.5 left-1.5 rounded-full bg-white text-[#0B57CF]'
        />
      )}
    </button>
  );
}

function SortMenu({ extra = [] }: { extra?: Parameters<typeof More>[0]['items'] }): React.JSX.Element {
  const sort = files.use((s) => s.sort);
  const [open, setOpen] = useState(false);
  return (
    <>
      <More items={[...extra, { label: 'Sort by', onSelect: () => setOpen(true) }]} />
      <Sheet open={open} onClose={() => setOpen(false)} label='Sort by' className={LOOK}>
        <h2 className='px-6 pb-2 text-lg'>Sort by</h2>
        {SORTS.map(([id, label]) => (
          <button
            key={id}
            type='button'
            role='radio'
            aria-checked={sort === id}
            onClick={() => {
              files.set((s) => void (s.sort = id));
              setOpen(false);
            }}
            className={cn(
              'flex h-13 w-full items-center gap-4 px-6 text-left',
              TAP,
              sort === id && 'font-medium text-(--primary)'
            )}
          >
            <Icon
              name={sort === id ? 'check' : 'sort'}
              size={20}
              className={sort === id ? '' : 'opacity-0'}
            />{' '}
            {label}
          </button>
        ))}
      </Sheet>
    </>
  );
}

function GridSwitch(): React.JSX.Element {
  const grid = files.use((s) => s.grid);
  return (
    <IconBtn
      icon={grid ? 'view_list' : 'grid_view'}
      label={grid ? 'List view' : 'Grid view'}
      onClick={() => files.set((s) => void (s.grid = !grid))}
    />
  );
}

/* ----------------------------------------------------- a folder -------------------------------------------------- */

/** A bare path can also name a file; then the file opens. */
function Place(props: {
  volume: string;
  path: string;
  go: Go;
  back: () => void;
  actions: FileActions;
}): React.JSX.Element | null {
  const { volume, path, go, actions, back } = props;
  const dir = normalizePath(path);
  const [kind, setKind] = useState<{ dir: string; is: 'dir' | 'file' | 'none' }>();
  useEffect(() => {
    let alive = true;
    void (async () => {
      const stat = await vfs.stat(volume, dir);
      // Known folders of Android exist as soon as somebody looks for them.
      if (!stat && volume === 'phone' && /^\/(Download|Pictures|Documents|DCIM|Movies|Music)$/.test(dir)) {
        await vfs.mkdir(volume, dir);
        if (alive) setKind({ dir, is: 'dir' });
      } else if (alive) setKind({ dir, is: stat?.type ?? (dir === '/' ? 'dir' : 'none') });
    })();
    return () => void (alive = false);
  }, [volume, dir]);
  if (kind?.dir !== dir) return null;
  if (kind.is === 'file') return <Viewer volume={volume} path={dir} back={back} actions={actions} />;
  if (kind.is === 'none')
    return (
      <>
        <Bar title={basename(dir)} back={back} />
        <Empty icon='folder' title='This folder no longer exists'>
          <Btn onClick={() => go(folderRoute(volume, '/'), { replace: true })}>Go to the top folder</Btn>
        </Empty>
      </>
    );
  return <Folder {...props} path={dir} />;
}

function Folder({
  volume,
  path,
  go,
  back,
  actions
}: {
  volume: string;
  path: string;
  go: Go;
  back: () => void;
  actions: FileActions;
}): React.JSX.Element {
  const entries = useDir(volume, path);
  const { sort, grid, showHidden } = files.use((s) => ({
    sort: s.sort,
    grid: s.grid,
    showHidden: s.showHidden
  }));
  const info = useVolumes()?.find(({ id }) => id === volume);
  const select = useChosen();
  const bring = useImport();
  const locked = isReadOnly(volume);
  const rootName = info?.name ?? (volume === 'phone' ? 'Internal storage' : volume);
  const shown = useMemo(
    () => sortEntries(entries ?? [], sort).filter((entry) => showHidden || !entry.name.startsWith('.')),
    [entries, sort, showHidden]
  );
  const crumbs = path.split('/').filter(Boolean);
  const open = (entry: VStat): void =>
    entry.type === 'dir' ? go(folderRoute(volume, entry.path)) : openFile({ volume, path: entry.path });
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => void tabs.current?.scrollTo({ left: 9999 }), [path]);

  if (info?.offline)
    return (
      <>
        <Bar title={rootName} back={back} />
        <Empty icon='cloud_off' title={`${rootName} cannot be reached`}>
          {info.offline}
        </Empty>
      </>
    );
  return (
    <>
      {select.chosen.length ? (
        <ChosenBar
          select={select}
          all={shown.map((entry) => ({ volume, path: entry.path }))}
          sizes={sizeOf(shown.filter((entry) => select.has({ volume, path: entry.path })))}
          actions={actions}
        />
      ) : (
        <Bar title={basename(path) || rootName} back={back}>
          <GridSwitch />
          <SortMenu
            extra={[
              !locked && {
                label: 'New folder',
                onSelect: () => actions.start({ kind: 'folder', volume, dir: path })
              },
              volume === 'phone' && { label: 'Import from this device', onSelect: bring.open },
              shown.length > 0 && {
                label: 'Select all',
                onSelect: () => select.set(shown.map((entry) => ({ volume, path: entry.path })))
              },
              {
                label: showHidden ? 'Hide hidden files' : 'Show hidden files',
                onSelect: () => files.set((s) => void (s.showHidden = !s.showHidden))
              }
            ]}
          />
        </Bar>
      )}
      <nav
        ref={tabs}
        aria-label='Path'
        className='flex h-12 shrink-0 items-center overflow-x-auto bg-(--bar) px-3 text-sm font-medium [scrollbar-width:none]'
      >
        {[rootName, ...crumbs].map((name, i, list) => (
          <span key={i} className='flex h-full shrink-0 items-center'>
            {i > 0 && <Icon name='chevron_right' size={18} className='text-(--sub)' />}
            <button
              type='button'
              aria-current={i === list.length - 1 ? 'page' : undefined}
              onClick={() =>
                i < list.length - 1 && go(folderRoute(volume, `/${crumbs.slice(0, i).join('/')}`))
              }
              className={cn(
                'relative h-full max-w-52 truncate px-3',
                i === list.length - 1 ? 'text-(--primary)' : 'text-(--sub)'
              )}
            >
              {name}
              {i === list.length - 1 && (
                <span className='absolute inset-x-3 bottom-0 h-[3px] rounded-t bg-(--primary)' />
              )}
            </button>
          </span>
        ))}
      </nav>
      <div className='flex min-h-0 flex-1 flex-col bg-(--surface) dark:bg-(--page)'>
        {entries && !shown.length ? (
          <Empty icon='folder_open' title='No files here'>
            {entries.length > 0
              ? `${plural(entries.length, 'hidden item')} in this folder.`
              : 'What you save, move or import here will show up in this list.'}
          </Empty>
        ) : grid ? (
          <div className='thin-scrollbar grid min-h-0 flex-1 auto-rows-max grid-cols-3 gap-1 overflow-y-auto p-1 pb-24 @2xl:grid-cols-6 @5xl:grid-cols-8'>
            {shown.map((entry) => (
              <div key={entry.path} className='relative aspect-square'>
                <Tile volume={volume} entry={entry} select={select} onOpen={() => open(entry)} />
              </div>
            ))}
          </div>
        ) : (
          <Virtuoso
            className='thin-scrollbar'
            data={shown}
            computeItemKey={(_, entry) => entry.path}
            components={{ Footer: ListEnd }}
            itemContent={(_, entry) => (
              <Row
                volume={volume}
                entry={entry}
                select={select}
                actions={actions}
                onOpen={() => open(entry)}
              />
            )}
          />
        )}
      </div>
      {bring.input}
    </>
  );
}
const ListEnd = (): React.JSX.Element => <div className='h-20' />;

/* ------------------------------------------------------- lists --------------------------------------------------- */

const mtimeOf = (entry: VStat): number => entry.mtime;
const pathOf = (entry: VStat): string => entry.path;

function CategoryPage({
  id,
  go,
  back,
  actions
}: {
  id: string;
  go: Go;
  back: () => void;
  actions: FileActions;
}): React.JSX.Element {
  const all = usePhoneFiles();
  const [tab, setTab] = useState('All');
  const [list, setList] = useState(!/^(images|videos)$/.test(id));
  const select = useChosen();
  const now = useNow(60_000);
  const mine = useMemo(() => all?.filter((file) => inCategory(id, file.path)), [all, id]);
  const tabs = ['All', ...new Set(mine?.map((file) => placeName(file.path)))];
  const shown = useMemo(
    () => (mine ?? []).filter((file) => tab === 'All' || placeName(file.path) === tab),
    [mine, tab]
  );
  const name = CATEGORIES.find(([key]) => key === id)?.[1] ?? 'Files';
  const open = (file: VStat): void => openFile({ volume: 'phone', path: file.path });
  return (
    <>
      {select.chosen.length ? (
        <ChosenBar
          select={select}
          all={shown.map(({ path }) => ({ volume: 'phone', path }))}
          sizes={sizeOf(shown.filter(({ path }) => select.has({ volume: 'phone', path })))}
          actions={actions}
        />
      ) : (
        <Bar title={name} back={back}>
          <IconBtn
            icon={list ? 'grid_view' : 'view_list'}
            label={list ? 'Grid view' : 'List view'}
            onClick={() => setList(!list)}
          />
          <SortMenu
            extra={[
              shown.length > 0 && {
                label: 'Select all',
                onSelect: () => select.set(shown.map(({ path }) => ({ volume: 'phone', path })))
              },
              id === 'downloads' && {
                label: 'Show in folder',
                onSelect: () => go(folderRoute('phone', '/Download'))
              }
            ]}
          />
        </Bar>
      )}
      <div
        role='tablist'
        className='flex h-12 shrink-0 overflow-x-auto bg-(--bar) px-3 text-sm font-medium [scrollbar-width:none]'
      >
        {tabs.map((label) => (
          <button
            key={label}
            type='button'
            role='tab'
            aria-selected={tab === label}
            onClick={() => setTab(label)}
            className={cn('relative shrink-0 px-5', tab === label && 'text-(--primary)')}
          >
            {label}
            {tab === label && (
              <span className='absolute bottom-0 left-1/2 h-[3px] w-5 -translate-x-1/2 rounded-t bg-(--primary)' />
            )}
          </button>
        ))}
      </div>
      <div className='flex min-h-0 flex-1 flex-col bg-(--surface) dark:bg-(--page)'>
        {mine && !shown.length ? (
          <Empty
            icon={CATEGORIES.find(([key]) => key === id)?.[2] ?? 'draft'}
            title={`No ${name.toLowerCase()} yet`}
          />
        ) : list ? (
          <SortedList files={shown} select={select} actions={actions} onOpen={open} />
        ) : (
          <DayGrid
            items={shown}
            atOf={mtimeOf}
            keyOf={pathOf}
            gap={4}
            renderHead={(at, day) => (
              <DayHead
                title={dayName(at, now)}
                on={day.every(({ path }) => select.has({ volume: 'phone', path }))}
                onToggle={(on) =>
                  select.set([
                    ...select.chosen.filter((ref) => !day.some(({ path }) => path === ref.path)),
                    ...(on ? day.map(({ path }) => ({ volume: 'phone', path })) : [])
                  ])
                }
              />
            )}
            renderTile={(file) => (
              <Tile volume='phone' entry={file} select={select} onOpen={() => open(file)} />
            )}
          />
        )}
      </div>
    </>
  );
}

function DayHead({
  title,
  on,
  onToggle
}: {
  title: string;
  on: boolean;
  onToggle: (on: boolean) => void;
}): React.JSX.Element {
  return (
    <div className='flex h-12 items-center justify-between pr-1 pl-4 text-[15px] font-medium'>
      {title}
      <IconBtn
        icon={on ? 'check_circle_fill' : 'check_circle'}
        label={`Select ${title}`}
        pressed={on}
        className={on ? 'text-(--primary)' : undefined}
        onClick={() => onToggle(!on)}
      />
    </div>
  );
}

function SortedList({
  files: list,
  select,
  actions,
  onOpen
}: {
  files: VStat[];
  select: Chosen;
  actions: FileActions;
  onOpen: (file: VStat) => void;
}): React.JSX.Element {
  const sort = files.use((s) => s.sort);
  const sorted = useMemo(() => sortEntries(list, sort), [list, sort]);
  return (
    <Virtuoso
      className='thin-scrollbar'
      data={sorted}
      computeItemKey={(_, entry) => entry.path}
      components={{ Footer: ListEnd }}
      itemContent={(_, entry) => (
        <Row volume='phone' entry={entry} select={select} actions={actions} onOpen={() => onOpen(entry)} />
      )}
    />
  );
}

function Favourites({
  go,
  back,
  actions
}: {
  go: Go;
  back: () => void;
  actions: FileActions;
}): React.JSX.Element {
  const refs = files.use((s) => s.favourites);
  const volumes = useVolumes();
  const [entries, setEntries] = useState<(FileRef & { entry: VStat })[]>();
  const select = useChosen();
  useEffect(() => {
    let alive = true;
    void Promise.all(
      refs.map(async (ref) => {
        const entry = await vfs.stat(ref.volume, ref.path).catch(() => null);
        return entry ? [{ ...ref, entry }] : [];
      })
    ).then((found) => alive && setEntries(found.flat()));
    return () => void (alive = false);
  }, [refs]);
  return (
    <>
      {select.chosen.length ? (
        <ChosenBar select={select} all={refs} sizes={0} actions={actions} />
      ) : (
        <Bar title='Favourites' back={back} />
      )}
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto bg-(--surface) dark:bg-(--page)'>
        {entries && !entries.length && (
          <Empty icon='star' title='No favourites yet'>
            Add files and folders from their menu to find them here.
          </Empty>
        )}
        {entries?.map(({ volume, path, entry }) => (
          <Row
            key={`${volume}:${path}`}
            volume={volume}
            entry={entry}
            select={select}
            actions={actions}
            detail={`${volumes?.find(({ id }) => id === volume)?.name ?? ''}, ${detailOf(entry)}`}
            onOpen={() => (entry.type === 'dir' ? go(folderRoute(volume, path)) : openFile({ volume, path }))}
          />
        ))}
      </div>
    </>
  );
}

function Apps({ back }: { back: () => void }): React.JSX.Element {
  const installed = os.use((s) => s.installed);
  const apps = allApps()
    .filter((app) => installed.includes(app.id) && !app.hidden)
    .sort((a, b) => (b.store?.sizeMb ?? 0) - (a.store?.sizeMb ?? 0));
  return (
    <>
      <Bar title='Apps' back={back} />
      <ul className='thin-scrollbar min-h-0 flex-1 overflow-y-auto bg-(--surface) pb-16 dark:bg-(--page)'>
        {apps.map((app) => (
          <li key={app.id} className='flex h-18 items-center gap-4 pr-1 pl-5'>
            <BrandLogo brand={app.brand} variant='tile' size={40} className='shadow-sm' />
            <span className='min-w-0 flex-1'>
              <span className='block truncate text-base'>{app.name}</span>
              <span className='block text-sm text-(--sub)'>
                {app.store ? bytes(app.store.sizeMb * 1e6) : 'Part of the system'}
              </span>
            </span>
            <More
              label={`More for ${app.name}`}
              items={[
                { label: 'Open', onSelect: () => openApp(app.id) },
                app.store && {
                  label: 'Show in Play Store',
                  onSelect: () => openApp('play', `/details/${app.id}`)
                }
              ]}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

/* ------------------------------------------------------- trash --------------------------------------------------- */

function TrashPage({ back }: { back: () => void }): React.JSX.Element {
  const items = trash.use((s) => s.items);
  const list = Object.values(items).sort((a, b) => b.at - a.at);
  const [chosen, setChosen] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const target = chosen.length ? chosen : list.map(({ id }) => id);
  const statOf = (item: Trashed): VStat => ({
    path: pathInTrash(item),
    name: basename(item.from),
    type: item.type,
    size: item.size,
    mtime: item.at
  });
  return (
    <>
      <Bar
        title={chosen.length ? `${chosen.length} selected` : 'Trash'}
        back={chosen.length ? () => setChosen([]) : back}
      >
        {list.length > 0 && (
          <IconBtn
            icon='select_all'
            label='Select all'
            onClick={() => setChosen(chosen.length === list.length ? [] : list.map(({ id }) => id))}
          />
        )}
      </Bar>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto bg-(--surface) dark:bg-(--page)'>
        {!list.length ? (
          <Empty icon='delete' title='No files in Trash'>
            Files you delete stay here for 30 days, then they are deleted for good.
          </Empty>
        ) : (
          <p className='px-4 py-3 text-sm text-(--sub)'>
            {bytes(sizeOf(list))}. Items are deleted for good 30 days after you moved them here.
          </p>
        )}
        {list.map((item) => {
          const on = chosen.includes(item.id);
          return (
            <button
              key={item.id}
              type='button'
              aria-pressed={on}
              onClick={() => setChosen(on ? chosen.filter((id) => id !== item.id) : [...chosen, item.id])}
              className={cn(
                'flex h-18 w-full items-center gap-4 px-4 text-left',
                TAP,
                on && 'bg-(--active)/60'
              )}
            >
              <FileTile volume={TRASH} entry={statOf(item)} />
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-base'>{basename(item.from)}</span>
                <span className='block truncate text-sm text-(--sub)'>
                  {bytes(item.size)}, {plural(daysLeft(item), 'day')} left
                </span>
              </span>
              <Icon
                name={on ? 'check_circle_fill' : 'radio_button_unchecked'}
                className={on ? 'text-(--primary)' : 'text-(--sub)'}
              />
            </button>
          );
        })}
      </div>
      {list.length > 0 && (
        <footer className='flex shrink-0 items-center gap-2 border-t border-(--hair) bg-(--card) p-3'>
          <Btn look='outlined' className='flex-1' onClick={() => setAsking(true)}>
            {chosen.length ? 'Delete' : 'Empty trash'}
          </Btn>
          <Btn
            look='filled'
            className='flex-1'
            onClick={() =>
              void restore(target).then((back) => {
                setChosen([]);
                toast(`${plural(back.length, 'item')} restored`);
              })
            }
          >
            {chosen.length ? 'Restore' : 'Restore all'}
          </Btn>
        </footer>
      )}
      <Alert
        open={asking}
        onClose={() => setAsking(false)}
        title={`Delete ${plural(target.length, 'item')}?`}
        className={LOOK}
        actions={
          <>
            <Btn onClick={() => setAsking(false)}>Cancel</Btn>
            <Btn
              look='danger'
              onClick={() => {
                setAsking(false);
                setChosen([]);
                void deleteForever(target).then(() => toast('Deleted for good'));
              }}
            >
              Delete
            </Btn>
          </>
        }
      >
        They will be deleted for good and cannot be restored.
      </Alert>
    </>
  );
}

/* ------------------------------------------------------- clean --------------------------------------------------- */

const OLD = 90 * DAY;

function Clean({ go, back, actions }: { go: Go; back: () => void; actions: FileActions }): React.JSX.Element {
  const all = usePhoneFiles();
  const binned = trash.use((s) => s.items);
  const [space, setSpace] = useState<{ used: number; total: number } | null>(null);
  const [copies, setCopies] = useState<VStat[]>();
  const [picking, setPicking] = useState<{ title: string; files: VStat[] }>();
  const [asking, setAsking] = useState(false);
  useEffect(() => void phoneStorage().then(setSpace), [all, binned]);
  useEffect(() => {
    if (!all) return;
    let alive = true;
    // The first of each group stays, the later copies are what can go.
    void duplicates('phone', all).then(
      (groups) => alive && setCopies(groups.flatMap((group) => group.slice(1)))
    );
    return () => void (alive = false);
  }, [all]);
  const bin = Object.values(binned);
  const binSize = sizeOf(bin);
  const large = [...(all ?? [])].filter((file) => file.size >= 10e6).sort((a, b) => b.size - a.size);
  const old = (all ?? []).filter(
    (file) => file.path.startsWith('/Download/') && clock.now() - file.mtime > OLD
  );

  if (picking)
    return (
      <Pick
        {...picking}
        back={() => setPicking(undefined)}
        onDelete={(list) => (
          setPicking(undefined),
          void actions.trash(list.map(({ path }) => ({ volume: 'phone', path })))
        )}
      />
    );

  const suggestions: [string, VStat[] | undefined, string][] = [
    ['Delete duplicates', copies, 'No two files on this phone are the same.'],
    ['Delete large files', all && large, 'Nothing here is larger than 10 MB.'],
    ['Delete old downloads', all && old, 'No download is older than three months.']
  ];
  return (
    <>
      <Bar title='Clean' back={back} />
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto bg-(--surface) p-3 pb-16 dark:bg-(--page)'>
        <div className='mx-auto flex max-w-2xl flex-col gap-4'>
          <section className='rounded-2xl bg-(--tile) p-4'>
            <div className='flex items-baseline justify-between gap-3'>
              <span className='text-[22px]'>{space ? bytes(space.used) : ''}</span>
              <span className='text-sm'>{space && `of ${bytes(space.total)} this browser allows`}</span>
            </div>
            <div className='mt-2 flex h-2 overflow-hidden rounded-full bg-(--card) dark:bg-(--highest)'>
              {space && (
                <>
                  <span className='bg-[#0B57CF]' style={{ width: `${(binSize / space.total) * 100}%` }} />
                  <span
                    className='min-w-1 bg-[#A8C7FA]'
                    style={{ width: `${(Math.max(0, space.used - binSize) / space.total) * 100}%` }}
                  />
                </>
              )}
            </div>
            <p className='mt-3 flex items-center gap-1.5 text-sm text-(--sub)'>
              <span className='size-2 rounded-full bg-[#0B57CF]' /> {bytes(binSize)} in Trash
            </p>
          </section>
          <section className='rounded-2xl bg-(--tile) p-4'>
            <h2 className='text-[19px]'>Junk files</h2>
            <p className='mt-1 text-sm text-(--sub)'>
              {bin.length ? `${bytes(binSize)} in Trash, ${plural(bin.length, 'item')}` : 'Trash is empty.'}
            </p>
            <div className='mt-3 flex justify-end gap-2'>
              {bin.length > 0 && <Btn onClick={() => go('/trash')}>Look first</Btn>}
              <Btn
                look='filled'
                icon='auto_awesome_fill'
                disabled={!bin.length}
                onClick={() => setAsking(true)}
              >
                Clean
              </Btn>
            </div>
          </section>
          {suggestions.map(([title, list, none]) => (
            <section key={title} className='rounded-2xl bg-(--tile) p-4'>
              {!!list?.some((file) => isPicture(file.path)) && (
                <div className='mb-3 flex gap-1.5'>
                  {list
                    .filter((file) => isPicture(file.path))
                    .slice(0, 5)
                    .map((file) => (
                      <Thumb
                        key={file.path}
                        volume='phone'
                        path={file.path}
                        version={file.mtime}
                        className='size-14 rounded-md'
                      />
                    ))}
                </div>
              )}
              <h2 className='text-[19px]'>{title}</h2>
              <p className='mt-1 text-sm text-(--sub)'>
                {!list
                  ? 'Looking'
                  : list.length
                    ? `${bytes(sizeOf(list))}, ${plural(list.length, 'file')}`
                    : none}
              </p>
              {!!list?.length && (
                <div className='mt-3 flex justify-end'>
                  <Btn look='outlined' onClick={() => setPicking({ title, files: list })}>
                    Select files
                  </Btn>
                </div>
              )}
            </section>
          ))}
        </div>
      </div>
      <Alert
        open={asking}
        onClose={() => setAsking(false)}
        title='Empty Trash?'
        className={LOOK}
        actions={
          <>
            <Btn onClick={() => setAsking(false)}>Cancel</Btn>
            <Btn
              look='danger'
              onClick={() => {
                setAsking(false);
                void deleteForever(bin.map(({ id }) => id)).then(() => toast(`${bytes(binSize)} freed`));
              }}
            >
              Clean {bytes(binSize)}
            </Btn>
          </>
        }
      >
        {plural(bin.length, 'item')} will be deleted for good.
      </Alert>
    </>
  );
}

function Pick({
  title,
  files: list,
  back,
  onDelete
}: {
  title: string;
  files: VStat[];
  back: () => void;
  onDelete: (files: VStat[]) => void;
}): React.JSX.Element {
  const [off, setOff] = useState<string[]>([]);
  useEffect(() => onBack(() => (back(), true)), [back]);
  const chosen = list.filter(({ path }) => !off.includes(path));
  return (
    <>
      <Bar title={title} back={back} />
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto bg-(--surface) dark:bg-(--page)'>
        {list.map((file) => {
          const on = !off.includes(file.path);
          return (
            <button
              key={file.path}
              type='button'
              aria-pressed={on}
              onClick={() => setOff(on ? [...off, file.path] : off.filter((path) => path !== file.path))}
              className={cn('flex h-18 w-full items-center gap-4 px-4 text-left', TAP)}
            >
              <FileTile volume='phone' entry={file} />
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-base'>{file.name}</span>
                <span className='block truncate text-sm text-(--sub)'>
                  {detailOf(file)}, {placeName(file.path)}
                </span>
              </span>
              <Icon
                name={on ? 'check_circle_fill' : 'radio_button_unchecked'}
                className={on ? 'text-(--primary)' : 'text-(--sub)'}
              />
            </button>
          );
        })}
      </div>
      <footer className='shrink-0 border-t border-(--hair) bg-(--card) p-3'>
        <Btn look='filled' className='w-full' disabled={!chosen.length} onClick={() => onDelete(chosen)}>
          Move {plural(chosen.length, 'file')} to Trash ({bytes(sizeOf(chosen))})
        </Btn>
      </footer>
    </>
  );
}

/* ------------------------------------------------------ search --------------------------------------------------- */

const AGES: [string, number][] = [
  ['Any time', Infinity],
  ['Today', DAY],
  ['Last 7 days', 7 * DAY],
  ['Last 30 days', 30 * DAY],
  ['This year', 365 * DAY]
];
const KINDS: [string, string][] = [
  ['', 'Any category'],
  ...CATEGORIES.filter(([id]) => id !== 'apps').map(([id, name]): [string, string] => [id, name])
];

function Search({
  first,
  go,
  back,
  actions
}: {
  first: string;
  go: Go;
  back: () => void;
  actions: FileActions;
}): React.JSX.Element {
  const [query, setQuery] = useState(first);
  const [kind, setKind] = useState('');
  const [age, setAge] = useState('Any time');
  const [byDate, setByDate] = useState(false);
  const all = useTree('phone');
  const select = useChosen();
  const words = useDeferredValue(query).trim().toLowerCase().split(/\s+/).filter(Boolean);
  const wordKey = words.join(' ');
  const [inside, setInside] = useState<{ key: string; paths: Set<string> }>({ key: '', paths: new Set() });

  // The text of small documents counts too, as the store says: "by filename or content".
  useEffect(() => {
    if (!all || wordKey.length < 3) return;
    let alive = true;
    const timer = setTimeout(async () => {
      const hits = new Set<string>();
      for (const file of all) {
        if (!alive) return;
        if (
          file.type !== 'file' ||
          file.size > 300_000 ||
          !/^(documents|code)$/.test(categoryOf(file.path)) ||
          file.path.endsWith('.pdf')
        )
          continue;
        const text = (await vfs.readText('phone', file.path).catch(() => '')).toLowerCase();
        if (wordKey.split(' ').every((word) => text.includes(word))) hits.add(file.path);
      }
      if (alive) setInside({ key: wordKey, paths: hits });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [all, wordKey]);

  const limit = AGES.find(([label]) => label === age)?.[1] ?? Infinity;
  const searching = words.length > 0 || !!kind || age !== 'Any time';
  const pool = (all ?? []).filter(
    (entry) =>
      !isHidden(entry.path) &&
      (!kind || (entry.type === 'file' && inCategory(kind, entry.path))) &&
      clock.now() - entry.mtime <= limit
  );
  const order = (list: VStat[]): VStat[] => sortEntries(list, byDate ? 'newest' : 'name');
  const top = order(pool.filter((entry) => words.every((word) => entry.name.toLowerCase().includes(word))));
  const other = order(
    pool.filter((entry) => !top.includes(entry) && inside.key === wordKey && inside.paths.has(entry.path))
  );
  const open = (entry: VStat): void =>
    entry.type === 'dir'
      ? go(folderRoute('phone', entry.path))
      : openFile({ volume: 'phone', path: entry.path });
  const chip =
    'inline-flex h-8 items-center gap-1 rounded-lg border border-(--line) px-3 text-sm font-medium';

  return (
    <>
      {select.chosen.length ? (
        <ChosenBar
          select={select}
          all={[...top, ...other].map(({ path }) => ({ volume: 'phone', path }))}
          sizes={0}
          actions={actions}
        />
      ) : (
        <div className='flex h-16 shrink-0 items-center bg-(--bar) px-1'>
          <IconBtn icon='arrow_back' label='Back' onClick={back} />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onBlur={() => go(routeTo('/search', { q: query }), { replace: true })}
            placeholder='Search files'
            aria-label='Search files'
            className='h-full min-w-0 flex-1 bg-transparent px-2 text-base outline-none placeholder:text-(--sub)'
          />
          {query && <IconBtn icon='close' label='Clear' onClick={() => setQuery('')} />}
        </div>
      )}
      <div className='flex shrink-0 gap-2 overflow-x-auto bg-(--surface) px-4 py-3 [scrollbar-width:none] dark:bg-(--page)'>
        <More
          align='start'
          label='Category'
          trigger={
            <button type='button' className={cn(chip, TAP, kind && 'bg-(--active) text-(--on-active)')}>
              {kind ? KINDS.find(([id]) => id === kind)?.[1] : 'Category'}
              <Icon name='arrow_drop_down' size={20} />
            </button>
          }
          items={KINDS.map(([id, label]) => ({ label, checked: kind === id, onSelect: () => setKind(id) }))}
        />
        <More
          align='start'
          label='Date'
          trigger={
            <button
              type='button'
              className={cn(chip, TAP, age !== 'Any time' && 'bg-(--active) text-(--on-active)')}
            >
              {age === 'Any time' ? 'Date' : age}
              <Icon name='arrow_drop_down' size={20} />
            </button>
          }
          items={AGES.map(([label]) => ({ label, checked: age === label, onSelect: () => setAge(label) }))}
        />
        <More
          align='start'
          label='Sort by'
          trigger={
            <button type='button' className={cn(chip, TAP)}>
              Sort by
              <Icon name='arrow_drop_down' size={20} />
            </button>
          }
          items={[
            { label: 'Name', checked: !byDate, onSelect: () => setByDate(false) },
            { label: 'Newest', checked: byDate, onSelect: () => setByDate(true) }
          ]}
        />
      </div>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto bg-(--surface) pb-16 dark:bg-(--page)'>
        {!searching ? (
          <Empty icon='search' title='Find a file'>
            Type part of its name, or words that are in it.
          </Empty>
        ) : !top.length && !other.length && all ? (
          <Empty icon='search' title='No matching files' />
        ) : (
          (
            [
              ['Top results', top],
              ['Other files', other]
            ] as const
          ).map(
            ([title, list]) =>
              list.length > 0 && (
                <section key={title}>
                  <h2 className='px-4 py-3 text-[15px] font-medium'>{title}</h2>
                  {list.slice(0, 200).map((entry) => (
                    <Row
                      key={entry.path}
                      volume='phone'
                      entry={entry}
                      select={select}
                      actions={actions}
                      onOpen={() => open(entry)}
                    />
                  ))}
                </section>
              )
          )
        )}
      </div>
    </>
  );
}

/* ------------------------------------------------------ viewer --------------------------------------------------- */

function Viewer({
  volume,
  path,
  back,
  actions
}: {
  volume: string;
  path: string;
  back: () => void;
  actions: FileActions;
}): React.JSX.Element {
  const [entry, setEntry] = useState<VStat | null>(null);
  useEffect(() => {
    let alive = true;
    const look = (): void => void vfs.stat(volume, path).then((found) => alive && setEntry(found));
    look();
    // Renamed, moved or deleted from its own menu: there is nothing to show here any more.
    const stop = vfs.watch(
      volume,
      (paths) =>
        paths.includes(path) &&
        void vfs.exists(volume, path).then((there) => (there ? look() : alive && back()))
    );
    return () => {
      alive = false;
      stop();
    };
  }, [volume, path, back]);
  return (
    <>
      <Bar title={basename(path)} back={back}>
        <IconBtn
          icon='share'
          label='Share'
          disabled={!entry}
          onClick={() => void share({ media: vfsUrl(volume, path), title: basename(path) })}
        />
        {entry && <More items={actions.menuFor({ volume, path }, entry)} />}
      </Bar>
      <div className='min-h-0 flex-1'>
        <FilePreview volume={volume} path={path} />
      </div>
    </>
  );
}
