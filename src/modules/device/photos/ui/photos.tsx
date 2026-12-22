import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { getApp, isInstalled, onBack, openApp, openUrl, share, toast } from '@/os/api';
import { useNow } from '@/kernel/clock';
import { basename, dirname, vfs } from '@/kernel/vfs';
import { bytes, duration, plural } from '@/ui/format';
import { importToPhone } from '@/ui/phone-files';
import { useLongPress } from '@/ui/gestures';
import { vfsUrl } from '@/ui/media';
import {
  Alert,
  AccountPicture,
  Btn,
  Empty,
  Icon,
  IconBtn,
  M3,
  More,
  Nav,
  Sheet,
  TAP,
  Prompt
} from '../../shared/kit';
import { DayGrid, dayName } from '../../shared/day-grid';
import { parseRoute, routeTo } from '../../shared/route';
import { Thumb, useThumb } from '../../shared/thumb';
import { GoogleWordmark } from '../../shared/wordmark';
import { categoryOf, exportToDevice } from '../../files/ops';
import { backUp } from '../../files/ui/actions';
import { daysLeft, deleteForever, moveToTrash, pathInTrash, restore, trash, TRASH } from '../../files/trash';
import {
  addToAlbum,
  folderName,
  photos,
  removeFromAlbum,
  searchPhotos,
  setFavourite,
  useLibrary
} from '../library';
import { AddToAlbum, AlbumPrompt } from './albums';
import { Collage } from './collage';
import { Editor } from './editor';
import { ConfirmDelete, Viewer } from './view';
import type { SurfaceProps } from '@/contracts/module';
import type { Photo } from '../library';
import type { IconName } from '../../shared/kit';

const LOOK = cn(M3, '[--page:#FFFFFF]! dark:[--page:#131314]!');
const NAV = [
  { id: '/', label: 'Photos', icon: 'photo', iconOn: 'photo_fill' },
  {
    id: '/collections',
    label: 'Collections',
    icon: 'collections_bookmark',
    iconOn: 'collections_bookmark_fill'
  },
  { id: '/search', label: 'Search', icon: 'search', iconOn: 'search' }
] as const;
type Go = SurfaceProps['navigate'];

/** The photos a list in the route stands for: 'all', 'fav', 'videos', 'folder:/Download', 'album:<id>', 'q:cat'. */
function useScope(scope: string, library: Photo[] | undefined): Photo[] {
  const albums = photos.use((s) => s.albums);
  const now = useNow(60_000);
  return useMemo(() => {
    const all = library ?? [];
    const [kind, rest] = [scope.split(':')[0], scope.slice(scope.indexOf(':') + 1)];
    if (kind === 'fav') return all.filter((photo) => photo.favourite);
    if (kind === 'videos') return all.filter((photo) => photo.kind === 'video');
    if (kind === 'folder') return all.filter((photo) => dirname(photo.path) === rest);
    if (kind === 'album') return all.filter((photo) => albums[rest]?.paths.includes(photo.path));
    if (kind === 'q') return searchPhotos(all, rest, now);
    if (kind === 'month') return all.filter((photo) => monthOf(photo.at) === rest);
    return all;
  }, [scope, library, albums, now]);
}
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
const monthOf = (at: number): string => MONTH.format(at);

export default function Photos({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const { pathname, segments, query } = parseRoute(path);
  const library = useLibrary();
  const volume = query.get('volume') ?? 'phone';
  const file = query.get('path') ?? '';
  const scope = query.get('in') ?? (pathname === '/list' ? 'all' : volume === 'phone' ? 'all' : 'one');
  const inScope = useScope(scope, library);
  const paths = useMemo(
    () => (scope === 'one' ? [file] : inScope.map((photo) => photo.path)),
    [scope, file, inScope]
  );
  const tab = NAV.find(({ id }) => id === pathname)?.id;

  let page: React.ReactNode;
  if (pathname === '/view')
    page = <Viewer volume={volume} path={file} scope={scope} list={paths} navigate={navigate} back={back} />;
  else if (pathname === '/edit')
    page = (
      <Editor
        key={file}
        volume={volume}
        path={file}
        onClose={back}
        onDone={(saved) =>
          navigate(routeTo('/view', { path: saved, in: volume === 'phone' ? scope : 'all' }), {
            replace: true
          })
        }
      />
    );
  else if (pathname === '/collage')
    page = (
      <Collage
        paths={query.getAll('p')}
        onClose={back}
        onDone={(saved) => navigate(routeTo('/view', { path: saved }), { replace: true })}
      />
    );
  else if (pathname === '/collections') page = <Collections library={library} go={navigate} />;
  else if (pathname === '/search')
    page = <SearchPage library={library} first={query.get('q') ?? ''} go={navigate} />;
  else if (pathname === '/trash') page = <TrashPage back={back} />;
  else if (pathname === '/list')
    page = <ListPage key={scope} scope={scope} items={inScope} ready={!!library} go={navigate} back={back} />;
  else if (pathname === '/' || segments[0] === 'u') page = <Timeline library={library} go={navigate} />;
  else page = <Timeline library={library} go={navigate} />;

  return (
    <div className={cn(LOOK, '@container relative h-full overflow-hidden bg-(--page)')}>
      <div className='flex h-full flex-col @min-[44rem]:flex-row'>
        <main className='flex min-h-0 min-w-0 flex-1 flex-col'>{page}</main>
        {(tab || pathname === '/') && (
          <Nav
            items={[...NAV]}
            active={tab ?? '/'}
            onSelect={(id) => navigate(id, { replace: true })}
            className='border-t border-(--hair) bg-(--page) @min-[44rem]:border-t-0'
          />
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------- selection -------------------------------------------------- */

function useChosen(): { chosen: string[]; set: (paths: string[]) => void; toggle: (path: string) => void } {
  const [chosen, set] = useState<string[]>([]);
  const any = chosen.length > 0;
  useEffect(() => (any ? onBack(() => (set([]), true)) : undefined), [any]);
  return {
    chosen,
    set,
    toggle: (path) => set((list) => (list.includes(path) ? list.filter((p) => p !== path) : [...list, path]))
  };
}
type Chosen = ReturnType<typeof useChosen>;

/** The card that comes up from below while something is chosen, as in the app. */
function ChosenSheet({
  select,
  items,
  album,
  go
}: {
  select: Chosen;
  items: Photo[];
  album?: string;
  go: Go;
}): React.JSX.Element | null {
  const { chosen, set } = select;
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  if (!chosen.length) return null;
  const mine = items.filter((photo) => chosen.includes(photo.path));
  const stills = mine.filter((photo) => photo.kind === 'image');
  const allStarred = mine.every((photo) => photo.favourite);
  const refs = chosen.map((path) => ({ volume: 'phone', path }));
  const buttons: ([IconName, string, () => void] | false)[] = [
    [
      'share',
      'Share',
      () =>
        void share({
          media: chosen.map((path) => vfsUrl('phone', path)),
          title: plural(chosen.length, 'photo')
        })
    ],
    ['playlist_add', 'Add to', () => setAdding(true)],
    [
      'delete',
      'Delete',
      () => {
        const count = chosen.length;
        set([]);
        void moveToTrash(refs).then((ids) =>
          toast(`${plural(count, 'item')} moved to trash`, { label: 'Undo', run: () => void restore(ids) })
        );
      }
    ],
    stills.length >= 2 &&
      stills.length <= 6 && [
        'grid_view',
        'Collage',
        () => {
          set([]);
          go(`/collage?${stills.map((photo) => `p=${encodeURIComponent(photo.path)}`).join('&')}`);
        }
      ],
    [
      allStarred ? 'star_fill' : 'star',
      allStarred ? 'Unstar' : 'Favourite',
      () => (setFavourite(chosen, !allStarred), set([]))
    ],
    !!album && ['remove', 'Remove', () => (removeFromAlbum(album, chosen), set([]))],
    ['add_to_drive', 'Drive', () => void backUp(refs).then(() => set([]))],
    [
      'download',
      'Download',
      () =>
        void exportToDevice(refs).then(
          ({ name }) => (toast(`${name} handed to your browser’s downloads`), set([]))
        )
    ],
    ['delete_forever', 'Delete for good', () => setAsking(true)]
  ];
  return (
    <div className='absolute inset-x-0 bottom-0 z-20 mx-auto max-w-2xl rounded-t-[28px] bg-(--high) pt-3 pb-5 shadow-[0_-2px_12px_rgb(0_0_0/0.2)]'>
      <div className='flex items-center gap-1 px-2'>
        <IconBtn icon='close' label='Clear selection' onClick={() => set([])} />
        <span className='flex-1 text-lg'>
          {chosen.length}{' '}
          <span className='text-sm text-(--sub)'>
            {bytes(mine.reduce((sum, photo) => sum + photo.size, 0))}
          </span>
        </span>
        <Btn onClick={() => set(items.map((photo) => photo.path))}>Select all</Btn>
      </div>
      <div className='mt-1 flex overflow-x-auto px-2 [scrollbar-width:none]'>
        {buttons.map(
          (button) =>
            button && (
              <button
                key={button[1]}
                type='button'
                onClick={button[2]}
                className={cn(
                  'flex w-21 shrink-0 flex-col items-center gap-1.5 rounded-2xl py-2.5 text-center text-xs',
                  TAP
                )}
              >
                <Icon name={button[0]} /> {button[1]}
              </button>
            )
        )}
      </div>
      {adding && (
        <AddToAlbum
          paths={chosen}
          onClose={() => {
            setAdding(false);
            set([]);
          }}
        />
      )}
      {asking && (
        <ConfirmDelete
          count={chosen.length}
          onClose={() => setAsking(false)}
          onDelete={() => {
            const doomed = chosen;
            setAsking(false);
            set([]);
            void Promise.all(doomed.map((path) => vfs.rm('phone', path))).then(() =>
              toast('Deleted for good')
            );
          }}
        />
      )}
    </div>
  );
}

function PhotoTile({
  photo,
  select,
  onOpen
}: {
  photo: Photo;
  select: Chosen;
  onOpen: () => void;
}): React.JSX.Element {
  const choosing = select.chosen.length > 0;
  const on = select.chosen.includes(photo.path);
  const press = useLongPress(() => select.toggle(photo.path));
  const film = useThumb('phone', photo.path, photo.mtime);
  return (
    <button
      type='button'
      {...press}
      aria-label={photo.name}
      aria-pressed={choosing ? on : undefined}
      onClick={() => (choosing ? select.toggle(photo.path) : onOpen())}
      className={cn(
        'absolute inset-0 overflow-hidden outline-none focus-visible:ring-3 focus-visible:ring-(--primary) focus-visible:ring-inset',
        on ? 'bg-(--active)' : 'bg-(--high)'
      )}
    >
      <Thumb
        volume='phone'
        path={photo.path}
        version={photo.mtime}
        className={cn('h-full w-full transition-transform duration-150', on && 'scale-80 rounded-2xl')}
      />
      {photo.kind === 'video' && (
        <span className='absolute top-2 right-2 flex items-center gap-1.5 text-xs font-medium text-white [text-shadow:0_0_4px_rgb(0_0_0/0.7)]'>
          {film?.durationMs !== undefined && duration(film.durationMs, 'clock').padStart(5, '0')}
          <span className='grid size-5 place-items-center rounded-full bg-white text-black'>
            <Icon name='play_arrow_fill' size={14} />
          </span>
        </span>
      )}
      {photo.favourite && !choosing && (
        <Icon name='star_fill' size={18} className='absolute bottom-1.5 left-1.5 text-white drop-shadow' />
      )}
      {choosing && (
        <Icon
          name={on ? 'check_circle_fill' : 'radio_button_unchecked'}
          className={cn(
            'absolute top-1.5 left-1.5 rounded-full',
            on ? 'bg-white text-[#0B57D0]' : 'text-white drop-shadow'
          )}
        />
      )}
    </button>
  );
}

const atOf = (photo: Photo): number => photo.at;
const pathOf = (photo: Photo): string => photo.path;

function Grid({
  items,
  scope,
  go,
  select,
  top,
  feature
}: {
  items: Photo[];
  scope: string;
  go: Go;
  select: Chosen;
  top?: React.ReactNode;
  feature?: boolean;
}): React.JSX.Element {
  const now = useNow(60_000);
  return (
    <DayGrid
      items={items}
      atOf={atOf}
      keyOf={pathOf}
      gap={3}
      tile={150}
      feature={feature}
      top={top}
      renderHead={(at, day) => {
        const on = day.every((photo) => select.chosen.includes(photo.path));
        const places = [...new Set(day.map((photo) => photo.place).filter(Boolean))];
        return (
          <div className='flex min-h-16 items-center justify-between py-2 pr-1 pl-[18px]'>
            <div>
              <h2 className='text-lg leading-6 font-medium'>{dayName(at, now)}</h2>
              {places.length > 0 && (
                <p className='text-[15px] leading-5 text-(--sub)'>{places.slice(0, 2).join(', ')}</p>
              )}
            </div>
            <IconBtn
              icon={on ? 'check_circle_fill' : 'check_circle'}
              label={`Select ${dayName(at, now)}`}
              pressed={on}
              className={on ? 'text-(--primary)' : 'text-(--sub)'}
              onClick={() =>
                select.set(
                  on
                    ? select.chosen.filter((path) => !day.some((photo) => photo.path === path))
                    : [...new Set([...select.chosen, ...day.map((photo) => photo.path)])]
                )
              }
            />
          </div>
        );
      }}
      renderTile={(photo) => (
        <PhotoTile
          photo={photo}
          select={select}
          onOpen={() => go(routeTo('/view', { path: photo.path, in: scope === 'all' ? '' : scope }))}
        />
      )}
    />
  );
}

/* ----------------------------------------------------- timeline -------------------------------------------------- */

function useImportPhotos(): { open: () => void; input: React.ReactNode } {
  const field = useRef<HTMLInputElement>(null);
  return {
    open: () => field.current?.click(),
    input: (
      <input
        ref={field}
        type='file'
        accept='image/*,video/*'
        multiple
        hidden
        onChange={(event) => {
          const list = [...(event.target.files ?? [])].map((file) => ({ file, relativePath: file.name }));
          event.target.value = '';
          if (!list.length) return;
          void importToPhone(list, { accept: 'image/*,video/*' }).then(({ files, skipped }) => {
            if (files.length) toast(`${plural(files.length, 'item')} added to Download`);
            for (const { name, reason } of skipped.slice(0, 2)) toast(`${name}: ${reason}`);
          });
        }}
      />
    )
  };
}

const hasCamera = (): boolean => !!getApp('camera') && isInstalled('camera');

/** Months with a few pictures of their own, and the days of earlier years. */
function memories(library: Photo[], now: number): { title: string; cover: Photo; to: string }[] {
  const out: { title: string; cover: Photo; to: string }[] = [];
  const today = new Date(now);
  const before = library.filter((photo) => {
    const day = new Date(photo.at);
    return (
      day.getMonth() === today.getMonth() &&
      Math.abs(day.getDate() - today.getDate()) <= 3 &&
      day.getFullYear() < today.getFullYear()
    );
  });
  for (const [year, list] of Map.groupBy(before, (photo) => new Date(photo.at).getFullYear())) {
    const ago = today.getFullYear() - year;
    out.push({
      title: ago === 1 ? 'One year ago' : `${ago} years ago`,
      cover: list[0],
      to: routeTo('/list', { in: `month:${monthOf(list[0].at)}` })
    });
  }
  const starred = library.filter((photo) => photo.favourite && photo.kind === 'image');
  if (starred.length >= 3)
    out.push({ title: 'Your favourites', cover: starred[0], to: routeTo('/list', { in: 'fav' }) });
  const months = Map.groupBy(
    library.filter((photo) => photo.kind === 'image'),
    (photo) => monthOf(photo.at)
  );
  for (const [month, list] of months)
    if (list.length >= 3 && month !== monthOf(now))
      out.push({
        title: month,
        cover: list.find((photo) => photo.favourite) ?? list[Math.floor(list.length / 2)],
        to: routeTo('/list', { in: `month:${month}` })
      });
  return out.slice(0, 10);
}

function Timeline({ library, go }: { library: Photo[] | undefined; go: Go }): React.JSX.Element {
  const select = useChosen();
  const bring = useImportPhotos();
  const [creating, setCreating] = useState(false);
  const [naming, setNaming] = useState(false);
  const now = useNow(3_600_000);
  const cards = useMemo(() => memories(library ?? [], now), [library, now]);
  const rows: [IconName, string, () => void][] = [
    ['photo_album', 'Album', () => setNaming(true)],
    ['grid_view', 'Collage', () => toast('Choose two to six photos, then tap Collage')],
    ['upload', 'Import from this device', bring.open],
    ...(hasCamera()
      ? ([['photo_camera', 'Take a photo', () => openApp('camera')]] as [IconName, string, () => void][])
      : [])
  ];
  return (
    <>
      <header className='flex h-16 shrink-0 items-center pr-3 pl-[18px]'>
        <h1 className='flex flex-1 items-center gap-1.5' aria-label='Google Photos'>
          <GoogleWordmark height={26} />
          <span className='pb-0.5 text-[22px] leading-none text-[#5F6368] dark:text-[#C4C7C5]'>Photos</span>
        </h1>
        <IconBtn icon='add' label='Create' onClick={() => setCreating(true)} />
        <button
          type='button'
          aria-label='Google Account'
          className={cn('ml-1 rounded-full', TAP)}
          onClick={() => openUrl('https://myaccount.google.com/', { preferApp: true })}
        >
          <AccountPicture size={34} />
        </button>
      </header>
      {library && !library.length ? (
        <Empty icon='photo_library' title='Nothing here yet'>
          <p className='mb-4'>
            Pictures and videos from the camera, your downloads and other apps show up here.
          </p>
          <div className='flex flex-wrap justify-center gap-2'>
            {hasCamera() && (
              <Btn look='filled' icon='photo_camera' onClick={() => openApp('camera')}>
                Take a photo
              </Btn>
            )}
            <Btn look='outlined' icon='upload' onClick={bring.open}>
              Import from this device
            </Btn>
          </div>
        </Empty>
      ) : (
        <Grid
          feature
          items={library ?? []}
          scope='all'
          go={go}
          select={select}
          top={
            cards.length > 0 ? (
              <div className='flex gap-[9px] overflow-x-auto px-[18px] pt-2 pb-5 [scrollbar-width:none]'>
                {cards.map(({ title, cover, to }) => (
                  <button
                    key={title}
                    type='button'
                    onClick={() => go(to)}
                    className='relative h-[183px] w-[137px] shrink-0 overflow-hidden rounded-[18px] text-left'
                  >
                    <Thumb volume='phone' path={cover.path} version={cover.mtime} className='h-full w-full' />
                    <span className='absolute inset-x-0 bottom-0 bg-linear-to-t from-black/65 to-transparent p-3.5 pt-12 text-base leading-[18px] font-medium text-white'>
                      {title}
                    </span>
                  </button>
                ))}
              </div>
            ) : undefined
          }
        />
      )}
      <ChosenSheet select={select} items={library ?? []} go={go} />
      <Sheet open={creating} onClose={() => setCreating(false)} label='Create' className={LOOK}>
        <h2 className='px-6 pb-2 text-lg'>Create new</h2>
        {rows.map(([icon, label, run]) => (
          <button
            key={label}
            type='button'
            onClick={() => {
              setCreating(false);
              if (label === 'Collage') {
                const stills = (library ?? []).filter((photo) => photo.kind === 'image');
                if (stills.length < 2) return toast('A collage needs at least two photos');
                select.set([stills[0].path]);
              }
              run();
            }}
            className={cn('flex h-14 w-full items-center gap-5 px-6 text-left', TAP)}
          >
            <Icon name={icon} className='text-(--sub)' /> {label}
          </button>
        ))}
      </Sheet>
      {naming && (
        <AlbumPrompt
          onClose={() => setNaming(false)}
          onDone={(id) => (setNaming(false), go(routeTo('/list', { in: `album:${id}` })))}
        />
      )}
      {bring.input}
    </>
  );
}

/* ---------------------------------------------------- collections ------------------------------------------------ */

function Collections({ library, go }: { library: Photo[] | undefined; go: Go }): React.JSX.Element {
  const albums = photos.use((s) => s.albums);
  const [naming, setNaming] = useState(false);
  const all = library ?? [];
  const folders = [...Map.groupBy(all, (photo) => dirname(photo.path))];
  const known = new Map(all.map((photo) => [photo.path, photo]));
  const quick: [IconName, string, string][] = [
    ['star', 'Favourites', routeTo('/list', { in: 'fav' })],
    ['delete', 'Trash', '/trash'],
    ['movie', 'Videos', routeTo('/list', { in: 'videos' })],
    ['photo_camera', 'Camera', routeTo('/list', { in: 'folder:/DCIM/Camera' })]
  ];
  const tile = (key: string, name: string, list: Photo[], to: string): React.JSX.Element => (
    <button key={key} type='button' onClick={() => go(to)} className='min-w-0 text-left'>
      <span className='relative block aspect-square overflow-hidden rounded-3xl bg-(--high)'>
        {list[0] ? (
          <Thumb
            volume='phone'
            path={list[0].path}
            version={list[0].mtime}
            className='absolute inset-0 h-full w-full'
          />
        ) : (
          <Icon
            name='photo_album'
            size={40}
            className='absolute top-1/2 left-1/2 -translate-1/2 text-(--sub)'
          />
        )}
      </span>
      <span className='mt-2 block truncate px-1 font-medium'>{name}</span>
      <span className='block px-1 text-sm text-(--sub)'>{plural(list.length, 'item')}</span>
    </button>
  );
  return (
    <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-10'>
      <header className='-mx-1 flex h-16 items-center'>
        <h1 className='flex-1 px-2 text-[26px]'>Collections</h1>
        <IconBtn icon='add' label='New album' onClick={() => setNaming(true)} />
      </header>
      <div className='grid grid-cols-2 gap-2 @3xl:grid-cols-4'>
        {quick.map(([icon, label, to]) => (
          <button
            key={label}
            type='button'
            onClick={() => go(to)}
            className={cn('flex h-13 items-center gap-3 rounded-2xl bg-(--high) px-4 font-medium', TAP)}
          >
            <Icon name={icon} size={22} /> {label}
          </button>
        ))}
      </div>
      <h2 className='pt-7 pb-3 text-lg font-medium'>Albums</h2>
      {Object.keys(albums).length ? (
        <div className='grid grid-cols-2 gap-x-3 gap-y-5 @2xl:grid-cols-4 @5xl:grid-cols-6'>
          {Object.values(albums)
            .sort((a, b) => b.at - a.at)
            .map((album) =>
              tile(
                album.id,
                album.name,
                album.paths.flatMap((path) => known.get(path) ?? []),
                routeTo('/list', { in: `album:${album.id}` })
              )
            )}
        </div>
      ) : (
        <div className='flex items-center gap-4 rounded-3xl bg-(--high) p-5'>
          <Icon name='photo_album' size={32} className='text-(--sub)' />
          <p className='flex-1 text-sm text-(--sub)'>Put photos together that belong together.</p>
          <Btn look='tonal' onClick={() => setNaming(true)}>
            New album
          </Btn>
        </div>
      )}
      {folders.length > 0 && <h2 className='pt-7 pb-3 text-lg font-medium'>On this device</h2>}
      <div className='grid grid-cols-2 gap-x-3 gap-y-5 @2xl:grid-cols-4 @5xl:grid-cols-6'>
        {folders.map(([dir, list]) =>
          tile(dir, folderName(list[0].path), list, routeTo('/list', { in: `folder:${dir}` }))
        )}
      </div>
      {naming && (
        <AlbumPrompt
          onClose={() => setNaming(false)}
          onDone={(id) => (setNaming(false), go(routeTo('/list', { in: `album:${id}` })))}
        />
      )}
    </div>
  );
}

function ListPage({
  scope,
  items,
  ready,
  go,
  back
}: {
  scope: string;
  items: Photo[];
  ready: boolean;
  go: Go;
  back: () => void;
}): React.JSX.Element {
  const [kind, rest] = [scope.split(':')[0], scope.slice(scope.indexOf(':') + 1)];
  const album = photos.use((s) => (kind === 'album' ? s.albums[rest] : undefined));
  const select = useChosen();
  const library = useLibrary();
  const [picking, setPicking] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const title =
    kind === 'fav'
      ? 'Favourites'
      : kind === 'videos'
        ? 'Videos'
        : kind === 'folder'
          ? folderName(`${rest}/x`)
          : kind === 'album'
            ? (album?.name ?? 'Album')
            : rest;
  if (picking && album)
    return (
      <PickPhotos
        title={`Add to ${album.name}`}
        items={(library ?? []).filter((photo) => !album.paths.includes(photo.path))}
        onClose={() => setPicking(false)}
        onDone={(paths) => (addToAlbum(album.id, paths), setPicking(false))}
      />
    );
  return (
    <>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='min-w-0 flex-1 truncate px-2 text-[22px]'>{title}</h1>
        {album && <IconBtn icon='add_photo_alternate' label='Add photos' onClick={() => setPicking(true)} />}
        {items.length > 0 && (
          <IconBtn
            icon='share'
            label='Share all'
            onClick={() =>
              void share({ media: items.slice(0, 20).map((photo) => vfsUrl('phone', photo.path)), title })
            }
          />
        )}
        {album && (
          <More
            items={[
              { label: 'Rename album', onSelect: () => setRenaming(true) },
              { label: 'Delete album', onSelect: () => setRemoving(true) }
            ]}
          />
        )}
      </header>
      {ready && !items.length ? (
        <Empty
          icon={kind === 'fav' ? 'star' : kind === 'videos' ? 'movie' : 'photo_album'}
          title={kind === 'fav' ? 'No favourites yet' : 'Nothing here yet'}
        >
          {kind === 'fav' && 'Tap the star on a photo to find it here.'}
          {album && (
            <Btn look='tonal' className='mt-3' onClick={() => setPicking(true)}>
              Add photos
            </Btn>
          )}
        </Empty>
      ) : (
        <Grid items={items} scope={scope} go={go} select={select} />
      )}
      <ChosenSheet select={select} items={items} album={album?.id} go={go} />
      {album && renaming && (
        <Prompt
          title='Rename album'
          label='Album title'
          initial={album.name}
          action='Save'
          onClose={() => setRenaming(false)}
          onDone={(name) => {
            photos.set((s) => void (s.albums[album.id].name = name));
            setRenaming(false);
          }}
        />
      )}
      {album && (
        <Alert
          open={removing}
          onClose={() => setRemoving(false)}
          title={`Delete ${album.name}?`}
          actions={
            <>
              <Btn onClick={() => setRemoving(false)}>Cancel</Btn>
              <Btn
                look='danger'
                onClick={() => {
                  photos.set((s) => void delete s.albums[album.id]);
                  back();
                }}
              >
                Delete album
              </Btn>
            </>
          }
        >
          The photos in it stay on your phone.
        </Alert>
      )}
    </>
  );
}

function PickPhotos({
  title,
  items,
  onClose,
  onDone
}: {
  title: string;
  items: Photo[];
  onClose: () => void;
  onDone: (paths: string[]) => void;
}): React.JSX.Element {
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => onBack(() => (onClose(), true)), [onClose]);
  return (
    <>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='close' label='Close' onClick={onClose} />
        <h1 className='min-w-0 flex-1 truncate px-2 text-xl'>
          {chosen.length ? `${chosen.length} selected` : title}
        </h1>
        <Btn look='filled' className='mr-2' disabled={!chosen.length} onClick={() => onDone(chosen)}>
          Add
        </Btn>
      </header>
      {items.length ? (
        <div className='thin-scrollbar grid min-h-0 flex-1 auto-rows-max grid-cols-3 gap-[3px] overflow-y-auto @2xl:grid-cols-6'>
          {items.map((photo) => {
            const on = chosen.includes(photo.path);
            return (
              <button
                key={photo.path}
                type='button'
                aria-label={photo.name}
                aria-pressed={on}
                onClick={() =>
                  setChosen(on ? chosen.filter((p) => p !== photo.path) : [...chosen, photo.path])
                }
                className='relative aspect-square bg-(--high)'
              >
                <Thumb
                  volume='phone'
                  path={photo.path}
                  version={photo.mtime}
                  className={cn(
                    'absolute inset-0 h-full w-full transition-transform',
                    on && 'scale-80 rounded-2xl'
                  )}
                />
                <Icon
                  name={on ? 'check_circle_fill' : 'radio_button_unchecked'}
                  className={cn(
                    'absolute top-1.5 left-1.5 rounded-full',
                    on ? 'bg-white text-[#0B57D0]' : 'text-white drop-shadow'
                  )}
                />
              </button>
            );
          })}
        </div>
      ) : (
        <Empty icon='photo_library' title='No other photos on this phone' />
      )}
    </>
  );
}

/* ------------------------------------------------------ search --------------------------------------------------- */

function SearchPage({
  library,
  first,
  go
}: {
  library: Photo[] | undefined;
  first: string;
  go: Go;
}): React.JSX.Element {
  const [text, setText] = useState(first);
  const query = useDeferredValue(text).trim();
  const found = useScope(`q:${query}`, library);
  const recent = photos.use((s) => s.searches);
  const select = useChosen();
  const all = library ?? [];
  const months = [...new Set(all.map((photo) => monthOf(photo.at)))].slice(0, 8);
  const places = [...new Set(all.map((photo) => photo.place).filter(Boolean))].slice(0, 6);
  const remember = (): void => {
    if (!query) return;
    go(routeTo('/search', { q: query }), { replace: true });
    if (found.length)
      photos.set(
        (s) => void (s.searches = [query, ...s.searches.filter((item) => item !== query)].slice(0, 8))
      );
  };
  return (
    <>
      <div className='shrink-0 p-3'>
        <div className='flex h-13 items-center rounded-full bg-(--high) pr-1 pl-4'>
          <Icon name='search' className='text-(--sub)' />
          <input
            autoFocus={!first}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onBlur={remember}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
            placeholder='Search your photos'
            aria-label='Search your photos'
            className='h-full min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-(--sub)'
          />
          {text && <IconBtn icon='close' label='Clear' onClick={() => setText('')} />}
        </div>
      </div>
      {query ? (
        found.length || !library ? (
          <Grid
            items={found}
            scope={`q:${query}`}
            go={go}
            select={select}
            top={<p className='px-[18px] pb-1 text-sm text-(--sub)'>{plural(found.length, 'result')}</p>}
          />
        ) : (
          <Empty icon='search' title={`Nothing found for “${query}”`}>
            Search by name, folder, place, or a date such as “July 2024”.
          </Empty>
        )
      ) : (
        <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-8'>
          {(
            [
              ['Recent', recent, 'history'],
              ['Places', places, 'location_on'],
              ['Dates', all.length ? ['Today', 'Yesterday', ...months] : [], 'calendar_today']
            ] as [string, string[], IconName][]
          ).map(
            ([title, list, icon]) =>
              list.length > 0 && (
                <section key={title}>
                  <h2 className='px-5 pt-4 pb-2 text-lg font-medium'>{title}</h2>
                  {list.map((item) => (
                    <button
                      key={item}
                      type='button'
                      onClick={() => setText(item)}
                      className={cn('flex h-13 w-full items-center gap-4 px-5 text-left', TAP)}
                    >
                      <Icon name={icon} size={22} className='text-(--sub)' /> {item}
                    </button>
                  ))}
                </section>
              )
          )}
          {library && !library.length && <Empty icon='search' title='There are no photos to search yet' />}
        </div>
      )}
      <ChosenSheet select={select} items={found} go={go} />
    </>
  );
}

/* ------------------------------------------------------- trash --------------------------------------------------- */

function TrashPage({ back }: { back: () => void }): React.JSX.Element {
  const items = trash.use((s) => s.items);
  const list = Object.values(items)
    .filter(
      (item) =>
        item.type === 'file' && item.volume === 'phone' && /^(images|videos)$/.test(categoryOf(item.from))
    )
    .sort((a, b) => b.at - a.at);
  const [chosen, setChosen] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const target = chosen.length ? chosen : list.map(({ id }) => id);
  return (
    <>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={chosen.length ? () => setChosen([]) : back} />
        <h1 className='flex-1 px-2 text-[22px]'>{chosen.length ? `${chosen.length} selected` : 'Trash'}</h1>
      </header>
      {list.length ? (
        <>
          <p className='px-[18px] pb-3 text-sm text-(--sub)'>Items are deleted for good after 30 days.</p>
          <div className='thin-scrollbar grid min-h-0 flex-1 auto-rows-max grid-cols-3 gap-[3px] overflow-y-auto @2xl:grid-cols-6'>
            {list.map((item) => {
              const on = chosen.includes(item.id);
              return (
                <button
                  key={item.id}
                  type='button'
                  aria-label={basename(item.from)}
                  aria-pressed={on}
                  onClick={() => setChosen(on ? chosen.filter((id) => id !== item.id) : [...chosen, item.id])}
                  className='relative aspect-square bg-(--high)'
                >
                  <Thumb
                    volume={TRASH}
                    path={pathInTrash(item)}
                    version={item.at}
                    className={cn(
                      'absolute inset-0 h-full w-full transition-transform',
                      on && 'scale-80 rounded-2xl'
                    )}
                  />
                  <span className='absolute bottom-1.5 left-2 text-xs font-medium text-white [text-shadow:0_0_4px_rgb(0_0_0/0.8)]'>
                    {plural(daysLeft(item), 'day')}
                  </span>
                  {on && (
                    <Icon
                      name='check_circle_fill'
                      className='absolute top-1.5 left-1.5 rounded-full bg-white text-[#0B57D0]'
                    />
                  )}
                </button>
              );
            })}
          </div>
          <footer className='flex shrink-0 gap-2 border-t border-(--hair) p-3'>
            <Btn look='outlined' className='flex-1' onClick={() => setAsking(true)}>
              {chosen.length ? 'Delete' : 'Empty trash'}
            </Btn>
            <Btn
              look='filled'
              className='flex-1'
              onClick={() =>
                void restore(target).then(
                  (done) => (setChosen([]), toast(`${plural(done.length, 'item')} restored`))
                )
              }
            >
              {chosen.length ? 'Restore' : 'Restore all'}
            </Btn>
          </footer>
        </>
      ) : (
        <Empty icon='delete' title='Trash is empty'>
          Photos and videos you delete stay here for 30 days.
        </Empty>
      )}
      {asking && (
        <ConfirmDelete
          count={target.length}
          onClose={() => setAsking(false)}
          onDelete={() => {
            setAsking(false);
            setChosen([]);
            void deleteForever(target);
          }}
        />
      )}
    </>
  );
}
