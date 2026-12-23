import { useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { continueWithGoogle, getApp, isInstalled, isOnline, openApp, openUrl, share, toast } from '@/os/api';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { basename, dirname, normalizePath, useDir, vfs } from '@/kernel/vfs';
import { BrandLogo } from '@/ui/brand-logo';
import { bytes, plural, shortDate, timeOfDay } from '@/ui/format';
import { filesFromDrop, freePath } from '@/ui/phone-files';
import { Avatar } from '@/ui/avatar';
import { useAccount } from '@/world/accounts';
import { sendEmail } from '@/world/comms';
import {
  AccountPicture,
  Alert,
  Btn,
  Empty,
  Icon,
  IconBtn,
  M3,
  More,
  Nav,
  Sheet,
  TAP
} from '../../shared/kit';
import { parseRoute, routeTo } from '../../shared/route';
import { files, isFavourite, noteOpened } from '../../files/state';
import { daysLeft, deleteForever, pathInTrash, restore, trash, TRASH } from '../../files/trash';
import { useTree } from '../../files/volumes';
import { openersFor } from '../../files/open';
import { exportToDevice, transfer } from '../../files/ops';
import { DRIVE_LIMIT, roomInDrive, useFileActions } from '../../files/ui/actions';
import { iconOf, isPicture } from '../../files/ui/look';
import { FilePreview } from '../../files/ui/preview';
import { Thumb } from '../../shared/thumb';
import {
  addressOf,
  arrange,
  drive,
  ensureLink,
  letIn,
  linkOf,
  matches,
  MODIFIED,
  placeName,
  setOpen,
  typeOf,
  TYPES,
  upload,
  VOLUME
} from '../drive';
import { removeShared, shared, SHARED } from '../shared';
import type { SurfaceProps } from '@/contracts/module';
import type { SourceFile } from '@/ui/phone-files';
import type { VStat } from '@/kernel/vfs';
import type { FileActions } from '../../files/ui/actions';
import type { IconName } from '../../shared/kit';
import type { SharedFile } from '../shared';
import type { DriveSort, DriveType, Filter } from '../drive';

const LOOK = cn(
  M3,
  '[--page:#F8FAFD]! [--surface:#FFFFFF]! [--high:#E9EEF6]! [--line:#C4C7C5]! [--folder:#444746] [--new:#FFFFFF]',
  'dark:[--page:#1B1B1B]! dark:[--surface:#131314]! dark:[--high:#282A2C]! dark:[--line:#404342]! dark:[--folder:#C4C7C5] dark:[--new:#444746]'
);
type Go = SurfaceProps['navigate'];
const SCROLL = 'thin-scrollbar min-h-0 flex-1 overflow-y-auto';

/** The time for today, else the date. */
const dateOf = (at: number, now: number): string =>
  new Date(at).toDateString() === new Date(now).toDateString() ? timeOfDay(at) : shortDate(at);
const folderPath = (path: string): string =>
  path === '/' ? '/drive/my-drive' : routeTo('/drive/my-drive', { path });

const TINT: Record<DriveType | 'other', string> = {
  folders: 'text-(--folder)',
  documents: 'text-[#4285F4]',
  images: 'text-[#EA4335]',
  videos: 'text-[#EA4335]',
  audio: 'text-[#EA4335]',
  notebooks: 'text-[#E37400] dark:text-[#FBBC04]',
  archives: 'text-(--sub)',
  other: 'text-[#4285F4]'
};
const FILLED: Partial<Record<IconName, IconName>> = {
  folder: 'folder_fill',
  image: 'image_fill',
  movie: 'movie_fill',
  music_note: 'music_note_fill',
  description: 'description_fill',
  folder_zip: 'folder_zip_fill'
};
function TypeIcon({
  entry,
  size = 24,
  className
}: {
  entry: Pick<VStat, 'path' | 'type'>;
  size?: number;
  className?: string;
}): React.JSX.Element {
  const icon = iconOf(entry);
  const tint = /\.(csv|tsv|xlsx?|ods)$/i.test(entry.path) ? 'text-[#34A853]' : TINT[typeOf(entry) ?? 'other'];
  return <Icon name={FILLED[icon] ?? icon} size={size} className={cn(tint, className)} />;
}

export default function Drive({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const account = useAccount('google');
  const { pathname, segments, query } = parseRoute(path);
  const actions = useFileActions();
  const [menu, setMenu] = useState(false);
  const select = query.get('select');
  const inDrive = segments[0] === 'drive' ? segments.slice(1) : segments;
  const folder = normalizePath(query.get('path') ?? (select ? dirname(select) : '/'));
  const link = drive.use((s) =>
    segments[0] === 'file' && segments[1] === 'd' ? s.links[segments[2]] : undefined
  );
  const page =
    segments[0] === 'file' ? 'file' : query.has('path') || select ? 'my-drive' : (inDrive[0] ?? 'home');

  if (page === 'file')
    return (
      <div className={cn(LOOK, 'dark @container relative flex h-full flex-col bg-[#1F1F1F]')}>
        <Viewer path={link?.path} volume={link?.volume} actions={actions} go={navigate} back={back} />
        {actions.ui}
      </div>
    );
  if (!account)
    return (
      <div
        className={cn(
          LOOK,
          'flex h-full flex-col items-center justify-center gap-4 overflow-y-auto bg-(--surface) px-8 text-center'
        )}
      >
        <BrandLogo brand='drive' size={72} variant='glyph' />
        <h1 className='text-[28px] leading-9'>Google Drive</h1>
        <p className='max-w-sm text-(--sub)'>
          Store, access and share your files. Every Google Account comes with 15 GB of storage.
        </p>
        <Btn
          look='filled'
          onClick={() => void continueWithGoogle({ service: 'google', appName: 'Google Drive' })}
        >
          Sign in
        </Btn>
      </div>
    );

  const term = page === 'search' ? (query.get('q') ?? '') : '';
  const tab =
    page === 'home' || page === 'recent'
      ? 'home'
      : page === 'starred'
        ? 'starred'
        : page === 'shared-with-me'
          ? 'shared'
          : page === 'my-drive'
            ? 'files'
            : '';
  return (
    <div className={cn(LOOK, '@container relative h-full bg-(--page)')}>
      <Uploads dir={page === 'my-drive' ? folder : '/'} go={navigate} actions={actions}>
        {(add) => (
          <div className='flex h-full flex-col'>
            <Header
              key={term}
              term={term}
              go={navigate}
              back={back}
              onMenu={() => setMenu(true)}
              inside={
                page === 'search' ||
                (page === 'my-drive' && folder !== '/') ||
                ['trash', 'quota'].includes(page)
              }
            />
            <div className='flex min-h-0 flex-1 @3xl:pr-4 @3xl:pb-4'>
              <Side
                page={page}
                folder={folder}
                go={navigate}
                add={add}
                className='hidden w-64 shrink-0 @3xl:flex'
              />
              <main className='relative flex min-w-0 flex-1 flex-col overflow-hidden bg-(--surface) @3xl:rounded-2xl'>
                {page === 'my-drive' ? (
                  <Folder key={folder} path={folder} select={select} go={navigate} actions={actions} />
                ) : page === 'search' ? (
                  <Search key={term} term={term} go={navigate} actions={actions} />
                ) : page === 'starred' ? (
                  <Starred go={navigate} actions={actions} />
                ) : page === 'shared-with-me' ? (
                  <SharedWithMe go={navigate} />
                ) : page === 'trash' ? (
                  <Trash />
                ) : page === 'quota' ? (
                  <Storage go={navigate} actions={actions} />
                ) : (
                  <Home recent={page === 'recent'} go={navigate} actions={actions} />
                )}
              </main>
            </div>
            {tab && (
              <div className='absolute right-4 bottom-24 z-10 @3xl:hidden'>
                {add(
                  <Icon name='add' size={28} />,
                  'grid size-14 place-items-center rounded-2xl bg-[#D3E3FD] text-[#041E49] shadow-lg dark:bg-[#0842A0] dark:text-[#D3E3FD]'
                )}
              </div>
            )}
            <Nav
              className='@3xl:hidden!'
              items={[
                { id: 'home', label: 'Home', icon: 'home', iconOn: 'home_fill' },
                { id: 'starred', label: 'Starred', icon: 'star', iconOn: 'star_fill' },
                { id: 'shared', label: 'Shared', icon: 'group', iconOn: 'group_fill' },
                { id: 'files', label: 'Files', icon: 'folder', iconOn: 'folder_fill' }
              ]}
              active={tab}
              onSelect={(id) =>
                navigate(
                  {
                    home: '/drive/home',
                    starred: '/drive/starred',
                    shared: '/drive/shared-with-me',
                    files: '/drive/my-drive'
                  }[id] ?? '/',
                  { replace: true }
                )
              }
            />
          </div>
        )}
      </Uploads>
      {menu && (
        <div className='absolute inset-0 z-40 flex @3xl:hidden'>
          <Side
            page={page}
            folder={folder}
            go={(to) => {
              setMenu(false);
              navigate(to);
            }}
            className='flex w-72 rounded-r-2xl bg-(--surface) pt-4 shadow-2xl'
          />
          <button
            type='button'
            aria-label='Close menu'
            onClick={() => setMenu(false)}
            className='flex-1 bg-black/40'
          />
        </div>
      )}
      {actions.ui}
    </div>
  );
}

/* ------------------------------------------------------ frame ---------------------------------------------------- */

function Header({
  term,
  go,
  back,
  onMenu,
  inside
}: {
  term: string;
  go: Go;
  back: () => void;
  onMenu: () => void;
  inside: boolean;
}): React.JSX.Element {
  const [text, setText] = useState(term);
  return (
    <header className='flex h-16 shrink-0 items-center gap-1 px-2 @3xl:px-4'>
      <button
        type='button'
        onClick={() => go('/drive/home')}
        className={cn(
          'hidden w-60 shrink-0 items-center gap-3 rounded-lg px-2 text-[22px] text-(--sub) @3xl:flex'
        )}
      >
        <BrandLogo brand='drive' size={36} variant='glyph' /> Drive
      </button>
      <span className='@3xl:hidden'>
        {inside ? (
          <IconBtn icon='arrow_back' label='Back' onClick={back} />
        ) : (
          <IconBtn icon='menu' label='Menu' onClick={onMenu} />
        )}
      </span>
      <form
        role='search'
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) go(routeTo('/drive/search', { q: text.trim() }));
        }}
        className='flex h-12 min-w-0 flex-1 items-center rounded-full bg-(--surface) pl-5 @3xl:max-w-[560px] @3xl:bg-(--high) @3xl:pl-2 dark:bg-(--high)'
      >
        <button
          type='submit'
          aria-label='Search'
          className='hidden size-10 place-items-center rounded-full @3xl:grid'
        >
          <Icon name='search' />
        </button>
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder='Search in Drive'
          aria-label='Search in Drive'
          enterKeyHint='search'
          className='min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-(--sub) @3xl:pl-2'
        />
        {text && (
          <IconBtn
            icon='close'
            label='Clear search'
            size={40}
            onClick={() => {
              setText('');
              if (term) go('/drive/home');
            }}
          />
        )}
      </form>
      <span className='hidden flex-1 @3xl:block' />
      <span className='hidden @3xl:block'>
        <IconBtn icon='settings' label='Settings' onClick={() => openApp('settings', '/apps/drive')} />
      </span>
      <button
        type='button'
        aria-label='Google Account'
        onClick={() => openUrl('https://myaccount.google.com/', { preferApp: true })}
        className={cn('mx-1 rounded-full', TAP)}
      >
        <AccountPicture />
      </button>
    </header>
  );
}

const driveUsed = (tree: VStat[] | undefined, binned: { size: number }[]): number =>
  [...(tree ?? []).filter((entry) => entry.type === 'file'), ...binned].reduce(
    (sum, { size }) => sum + size,
    0
  );
/** Mail counts as well: Google gives one allowance for both. */
const useAllowance = (drive: number): { used: number; mailBytes: number; limit: number } => {
  const { mailBytes, limit } = tryService('googleStorage')?.use() ?? { mailBytes: 0, limit: DRIVE_LIMIT };
  return { used: drive + mailBytes, mailBytes, limit };
};
const useBinned = (): ReturnType<typeof trash.get>['items'][string][] => {
  const items = trash.use((s) => s.items);
  return useMemo(
    () =>
      Object.values(items)
        .filter(({ volume }) => volume === VOLUME)
        .sort((a, b) => b.at - a.at),
    [items]
  );
};

type AddButton = (label: React.ReactNode, className: string) => React.ReactNode;

function Side({
  page,
  folder,
  go,
  add,
  className
}: {
  page: string;
  folder: string;
  go: Go;
  add?: AddButton;
  className?: string;
}): React.JSX.Element {
  const [open, setOpenTree] = useState(false);
  const top = useDir(VOLUME, '/');
  const { used, limit } = useAllowance(driveUsed(useTree(VOLUME), useBinned()));
  const row = (id: string, label: string, icon: IconName, to = `/drive/${id}`): React.JSX.Element => {
    const on = page === id;
    return (
      <button
        key={id}
        type='button'
        aria-current={on ? 'page' : undefined}
        onClick={() => go(to)}
        className={cn(
          'flex h-10 w-full items-center gap-4 rounded-full pl-7 text-sm @3xl:h-8',
          on && 'bg-(--active) font-medium text-(--on-active)',
          TAP
        )}
      >
        <Icon name={icon} size={20} /> {label}
      </button>
    );
  };
  return (
    <aside className={cn('thin-scrollbar flex-col overflow-y-auto px-4 pt-1 pb-4', className)}>
      {add && (
        <div className='pb-4'>
          {add(
            <>
              <Icon name='add' /> New
            </>,
            'flex h-14 items-center gap-3 rounded-2xl bg-(--new) pr-6 pl-4 text-sm font-medium shadow-[0_1px_3px_rgb(0_0_0/0.3),0_4px_8px_3px_rgb(0_0_0/0.12)] dark:shadow-none'
          )}
        </div>
      )}
      {row('home', 'Home', 'home')}
      <div className='relative pt-4'>
        {row('my-drive', 'My Drive', 'hard_drive')}
        {top?.some((entry) => entry.type === 'dir') && (
          <button
            type='button'
            aria-label={open ? 'Close My Drive' : 'Open My Drive'}
            aria-expanded={open}
            onClick={() => setOpenTree(!open)}
            className='absolute bottom-0 left-1 grid h-10 w-6 place-items-center @3xl:h-8'
          >
            <Icon name='arrow_right' size={20} className={cn('transition-transform', open && 'rotate-90')} />
          </button>
        )}
      </div>
      {open &&
        top
          ?.filter((entry) => entry.type === 'dir')
          .map((entry) => (
            <button
              key={entry.path}
              type='button'
              onClick={() => go(folderPath(entry.path))}
              className={cn(
                'flex h-10 w-full items-center gap-3 rounded-full pr-3 pl-12 text-left text-sm @3xl:h-8',
                page === 'my-drive' && folder === entry.path && 'bg-(--high)',
                TAP
              )}
            >
              <Icon name='folder_fill' size={20} className='shrink-0 text-(--folder)' />{' '}
              <span className='truncate'>{entry.name}</span>
            </button>
          ))}
      <div className='pt-4'>
        {row('shared-with-me', 'Shared with me', 'group')}
        {row('recent', 'Recent', 'schedule')}
        {row('starred', 'Starred', 'star')}
      </div>
      <div className='pt-4'>
        {row('trash', 'Trash', 'delete')}
        {row('quota', 'Storage', 'cloud')}
      </div>
      <p className='pt-3 pl-3 text-xs text-(--sub)'>
        {bytes(used)} of {bytes(limit)} used
      </p>
    </aside>
  );
}

/** "New" with everything behind it: uploads from the phone and from the real device, drops, folders, notebooks. */
function Uploads({
  dir,
  go,
  actions,
  children
}: {
  dir: string;
  go: Go;
  actions: FileActions;
  children: (add: AddButton) => React.ReactNode;
}): React.JSX.Element {
  const one = useRef<HTMLInputElement>(null);
  const whole = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<{ done: number; of: number } | null>(null);
  const [picking, setPicking] = useState(false);
  const free = roomInDrive;
  const show = { label: 'Show', run: () => go(folderPath(dir)) };
  const send = async (sources: SourceFile[]): Promise<void> => {
    if (!sources.length) return;
    if (!isOnline()) return toast('You’re offline. Connect to upload files.');
    setBusy({ done: 0, of: sources.length });
    try {
      const { paths, problem } = await upload(sources, dir, await free(), (done) =>
        setBusy({ done, of: sources.length })
      );
      toast(problem ?? `${plural(paths.length, 'upload')} complete`, problem ? undefined : show);
    } catch {
      toast('The upload did not work. Try again.');
    }
    setBusy(null);
  };
  const fromPhone = async (list: VStat[]): Promise<void> => {
    setPicking(false);
    if (!isOnline()) return toast('You’re offline. Connect to upload files.');
    if (list.reduce((sum, { size }) => sum + size, 0) > (await free()))
      return toast('Not enough storage in your Google Drive');
    await transfer(
      list.map(({ path }) => ({ volume: 'phone', path })),
      { volume: VOLUME, dir },
      'copy'
    ).then(
      (done) => toast(`${plural(done.length, 'upload')} complete`, show),
      () => toast('The upload did not work. Try again.')
    );
  };
  const field = (ref: React.RefObject<HTMLInputElement | null>, folder: boolean): React.JSX.Element => (
    <input
      ref={ref}
      type='file'
      multiple
      hidden
      {...(folder && { webkitdirectory: '' })}
      onChange={(event) => {
        const list = [...(event.target.files ?? [])].map((file) => ({
          file,
          relativePath: file.webkitRelativePath || file.name
        }));
        event.target.value = '';
        void send(list);
      }}
    />
  );
  const add: AddButton = (label, className) => (
    <More
      align='start'
      label='New'
      trigger={
        <button type='button' aria-label='New' className={cn(className, TAP)}>
          {label}
        </button>
      }
      items={[
        {
          label: 'New folder',
          icon: <Icon name='create_new_folder' />,
          onSelect: () => actions.start({ kind: 'folder', volume: VOLUME, dir })
        },
        'divider',
        {
          label: 'Upload from this phone',
          icon: <Icon name='smartphone' />,
          onSelect: () => setPicking(true)
        },
        {
          label: 'File upload',
          description: 'From your real device',
          icon: <Icon name='upload_file' />,
          onSelect: () => one.current?.click()
        },
        {
          label: 'Folder upload',
          description: 'From your real device',
          icon: <Icon name='drive_folder_upload' />,
          onSelect: () => whole.current?.click()
        },
        !!getApp('colab') && 'divider',
        !!getApp('colab') && {
          label: 'Google Colaboratory',
          icon: <BrandLogo brand='colab' size={24} variant='glyph' />,
          onSelect: () =>
            isInstalled('colab') ? openApp('colab') : openUrl('https://colab.research.google.com/')
        }
      ]}
    />
  );
  return (
    <div
      className='relative h-full'
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => event.currentTarget === event.target && setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        void filesFromDrop(event.dataTransfer).then(send);
      }}
    >
      {children(add)}
      {field(one, false)}
      {field(whole, true)}
      {over && (
        <div className='pointer-events-none absolute inset-3 z-30 grid place-items-end justify-center rounded-2xl border-2 border-(--primary) bg-(--primary)/10 pb-10'>
          <span className='rounded-full bg-(--primary) px-6 py-3 text-sm font-medium text-(--on-primary)'>
            Drop files to upload them to {basename(dir) || 'My Drive'}
          </span>
        </div>
      )}
      {busy && (
        <p
          role='status'
          className='absolute right-4 bottom-24 z-30 rounded-xl bg-(--surface) px-4 py-3 text-sm shadow-xl ring-1 ring-(--hair) @3xl:bottom-8'
        >
          Uploading {Math.min(busy.done + 1, busy.of)} of {busy.of}
        </p>
      )}
      {picking && <PhonePicker onClose={() => setPicking(false)} onDone={(list) => void fromPhone(list)} />}
    </div>
  );
}

function PhonePicker({
  onClose,
  onDone
}: {
  onClose: () => void;
  onDone: (list: VStat[]) => void;
}): React.JSX.Element {
  const all = useTree('phone');
  const [chosen, setChosen] = useState<string[]>([]);
  const list = useMemo(
    () =>
      all
        ?.filter((entry) => entry.type === 'file' && !/\/\./.test(entry.path))
        .sort((a, b) => b.mtime - a.mtime),
    [all]
  );
  return (
    <Sheet open onClose={onClose} label='Files on this phone' className={LOOK}>
      <h2 className='px-6 pb-2 text-lg'>Files on this phone</h2>
      <div className='thin-scrollbar max-h-96 overflow-y-auto'>
        {list?.length === 0 && <Empty icon='smartphone' title='No files on this phone' />}
        {list?.map((entry) => {
          const on = chosen.includes(entry.path);
          return (
            <button
              key={entry.path}
              type='button'
              aria-pressed={on}
              onClick={() =>
                setChosen(on ? chosen.filter((path) => path !== entry.path) : [...chosen, entry.path])
              }
              className={cn('flex h-16 w-full items-center gap-4 px-6 text-left', TAP)}
            >
              <Picture entry={entry} volume='phone' />
              <span className='min-w-0 flex-1'>
                <span className='block truncate text-sm font-medium'>{entry.name}</span>
                <span className='block truncate text-xs text-(--sub)'>
                  {bytes(entry.size)} · {dirname(entry.path).slice(1) || 'Internal storage'}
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
      <div className='flex justify-end gap-2 px-6 pt-3 pb-2'>
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn
          look='filled'
          disabled={!chosen.length}
          onClick={() => onDone((list ?? []).filter(({ path }) => chosen.includes(path)))}
        >
          Upload{chosen.length ? ` ${chosen.length}` : ''}
        </Btn>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------ lists ---------------------------------------------------- */

const Picture = ({
  entry,
  volume = VOLUME,
  size = 40
}: {
  entry: VStat;
  volume?: string;
  size?: number;
}): React.JSX.Element =>
  entry.type === 'file' && isPicture(entry.path) ? (
    <Thumb
      volume={volume}
      path={entry.path}
      version={entry.mtime}
      className='shrink-0 rounded-lg'
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className='grid shrink-0 place-items-center rounded-[10px] bg-(--page)'
      style={{ width: size, height: size }}
    >
      <TypeIcon entry={entry} />
    </span>
  );

const Title = ({ text, children }: { text: string; children?: React.ReactNode }): React.JSX.Element => (
  <div className='flex min-h-14 items-center gap-2 px-4 pt-2 @3xl:px-6'>
    <h1 className='min-w-0 flex-1 truncate text-xl @3xl:text-2xl'>{text}</h1>
    {children}
  </div>
);

function LayoutSwitch(): React.JSX.Element {
  const grid = drive.use((s) => s.grid);
  const half = (on: boolean, icon: IconName, label: string): React.JSX.Element => (
    <button
      type='button'
      aria-label={label}
      aria-pressed={on}
      onClick={() => drive.set((s) => void (s.grid = icon === 'grid_view'))}
      className={cn(
        'flex h-full w-14 items-center justify-center gap-1',
        on && 'bg-(--active) text-(--on-active)'
      )}
    >
      {on && <Icon name='check' size={16} />}
      <Icon name={icon} size={18} />
    </button>
  );
  return (
    <span className='flex h-8 shrink-0 divide-x divide-(--line) overflow-hidden rounded-full border border-(--line)'>
      {half(!grid, 'menu', 'List layout')}
      {half(grid, 'grid_view', 'Grid layout')}
    </span>
  );
}

function Filters({
  value,
  onChange
}: {
  value: Filter;
  onChange: (value: Filter) => void;
}): React.JSX.Element {
  const chip = <K extends keyof Filter>(
    key: K,
    name: string,
    choices: [NonNullable<Filter[K]>, string][]
  ): React.JSX.Element => {
    const chosen = choices.find(([id]) => id === value[key]);
    return (
      <span className='flex shrink-0'>
        <More
          align='start'
          label={name}
          trigger={
            <button
              type='button'
              className={cn(
                'flex h-8 items-center gap-1 rounded-lg border pr-2 pl-3 text-sm font-medium',
                chosen ? 'border-transparent bg-(--active) text-(--on-active)' : 'border-(--sub)',
                TAP
              )}
            >
              {chosen?.[1] ?? name} <Icon name='arrow_drop_down' size={20} />
            </button>
          }
          items={[
            ...choices.map(([id, label]) => ({
              label,
              checked: id === value[key],
              onSelect: () => onChange({ ...value, [key]: id })
            })),
            chosen && ('divider' as const),
            chosen && { label: 'Clear', onSelect: () => onChange({ ...value, [key]: undefined }) }
          ]}
        />
      </span>
    );
  };
  return (
    <div className='flex gap-2 overflow-x-auto px-4 py-2 [scrollbar-width:none] @3xl:px-6'>
      {chip('type', 'Type', TYPES)}
      {chip('modified', 'Modified', MODIFIED)}
    </div>
  );
}

const COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_40px] items-center gap-x-3 @3xl:grid-cols-[minmax(0,1fr)_120px_170px_80px_40px]';

interface ListProps {
  entries: VStat[];
  go: Go;
  actions: FileActions;
  /** Second line on a phone and third column of the table. */
  note?: (entry: VStat) => string;
  noteHead?: string;
  fixed?: boolean;
  select?: string | null;
}

function openEntry(entry: VStat, go: Go): void {
  if (entry.type === 'dir') return go(folderPath(entry.path));
  const colab =
    entry.path.endsWith('.ipynb') &&
    openersFor({ volume: VOLUME, path: entry.path }).find(({ appId }) => appId === 'colab');
  noteOpened({ volume: VOLUME, path: entry.path });
  if (colab) colab.run();
  else go(`/file/d/${ensureLink(entry.path)}/view`);
}

/** Rows or tiles, with sorting, choosing several and moving by dragging onto a folder. */
function Entries({
  entries,
  go,
  actions,
  note,
  noteHead = 'Date modified',
  fixed,
  select
}: ListProps): React.JSX.Element {
  const { grid, sort, down } = drive.use((s) => ({ grid: s.grid, sort: s.sort, down: s.down }));
  const now = useNow(60_000);
  const stars = files.use((s) => s.favourites);
  const links = drive.use((s) => s.links);
  const [chosen, setChosen] = useState<string[]>(select ? [select] : []);
  const [sharing, setSharing] = useState<VStat | null>(null);
  const [target, setTarget] = useState('');
  const list = fixed ? entries : arrange(entries, sort, down);
  const picked = list.filter(({ path }) => chosen.includes(path));
  const refs = picked.map(({ path }) => ({ volume: VOLUME, path }));
  const toggle = (path: string): void =>
    setChosen(chosen.includes(path) ? chosen.filter((other) => other !== path) : [...chosen, path]);
  const tap = (entry: VStat, event: React.MouseEvent): void => {
    if (event.ctrlKey || event.metaKey || chosen.some((path) => path !== select)) toggle(entry.path);
    else openEntry(entry, go);
  };
  const menu = (entry: VStat): React.JSX.Element => (
    <More
      size={40}
      label={`Actions for ${entry.name}`}
      items={[
        ...actions.menuFor({ volume: VOLUME, path: entry.path }, entry, {
          select: () => toggle(entry.path),
          share: () => setSharing(entry),
          star: true
        }),
        fixed && { label: 'Show file location', onSelect: () => go(routeTo('/', { select: entry.path })) }
      ]}
    />
  );
  const marks = (entry: VStat): React.JSX.Element => (
    <>
      {isFavourite(stars, { volume: VOLUME, path: entry.path }) && (
        <Icon name='star_fill' size={14} className='shrink-0 text-(--sub)' />
      )}
      {Object.values(links).some((link) => link.open && link.path === entry.path) && (
        <Icon name='group_fill' size={14} className='shrink-0 text-(--sub)' />
      )}
    </>
  );
  const drag = (entry: VStat): React.HTMLAttributes<HTMLElement> & { draggable: boolean } => ({
    draggable: true,
    onDragStart: (event) =>
      event.dataTransfer.setData(
        'application/x-drive',
        JSON.stringify(chosen.includes(entry.path) ? chosen : [entry.path])
      ),
    ...(entry.type === 'dir' && {
      onDragOver: (event) => {
        if (!event.dataTransfer.types.includes('application/x-drive')) return;
        event.preventDefault();
        setTarget(entry.path);
      },
      onDragLeave: () => setTarget(''),
      onDrop: (event) => {
        const data = event.dataTransfer.getData('application/x-drive');
        setTarget('');
        if (!data) return;
        event.preventDefault();
        event.stopPropagation();
        const items = (JSON.parse(data) as string[])
          .filter((path) => path !== entry.path)
          .map((path) => ({ volume: VOLUME, path }));
        setChosen([]);
        if (items.length) void actions.put(items, { volume: VOLUME, dir: entry.path }, 'move');
      }
    })
  });
  const head = (id: DriveSort, label: string, className = ''): React.JSX.Element => (
    <button
      type='button'
      onClick={() => drive.set((s) => void ([s.sort, s.down] = [id, sort === id ? !down : id !== 'name']))}
      className={cn('flex h-10 items-center gap-1 text-sm font-medium', className)}
    >
      {label}
      {sort === id && (
        <span className='grid size-6 place-items-center rounded-full bg-(--active) text-(--on-active)'>
          <Icon name={down ? 'arrow_downward' : 'arrow_upward'} size={16} />
        </span>
      )}
    </button>
  );
  const day = (entry: VStat): string => note?.(entry) ?? dateOf(entry.mtime, now);
  return (
    <>
      {picked.length > 0 && (
        <div className='sticky top-0 z-10 mx-2 mb-1 flex h-12 items-center rounded-full bg-(--high) px-1 @3xl:mx-6'>
          <IconBtn
            icon='close'
            label='Clear selection'
            size={40}
            iconSize={20}
            onClick={() => setChosen([])}
          />
          <span className='flex-1 text-sm font-medium'>{picked.length} selected</span>
          <IconBtn
            icon='download'
            label='Download to this device'
            size={40}
            iconSize={20}
            onClick={() =>
              void exportToDevice(refs).then(
                ({ name }) => toast(`${name} handed to your browser’s downloads`),
                () => toast('The download did not work.')
              )
            }
          />
          <IconBtn
            icon='drive_file_move'
            label='Move to'
            size={40}
            iconSize={20}
            onClick={() => actions.start({ kind: 'move', items: refs })}
          />
          <IconBtn
            icon='delete'
            label='Move to Trash'
            size={40}
            iconSize={20}
            onClick={() => void actions.trash(refs).then(() => setChosen([]))}
          />
        </div>
      )}
      {!fixed && (
        <div className={cn(COLUMNS, 'mx-4 @3xl:mx-6', !grid && '@3xl:border-b @3xl:border-(--line)')}>
          {head('name', 'Name')}
          {!grid && (
            <>
              <span className='hidden text-sm font-medium @3xl:block'>Owner</span>
              {head('modified', noteHead, 'hidden @3xl:flex')}
              {head('size', 'Size', 'hidden @3xl:flex')}
            </>
          )}
          <span className='@3xl:hidden'>
            <More
              size={40}
              label='Sort by'
              trigger={<IconBtn icon='sort' label='Sort by' size={40} iconSize={20} />}
              items={(
                [
                  ['name', 'Name'],
                  ['modified', 'Date modified'],
                  ['size', 'Storage used']
                ] as [DriveSort, string][]
              ).map(([id, label]) => ({
                label,
                checked: sort === id,
                onSelect: () =>
                  drive.set((s) => void ([s.sort, s.down] = [id, sort === id ? !down : id !== 'name']))
              }))}
            />
          </span>
        </div>
      )}
      {grid ? (
        <ul className='grid grid-cols-2 items-start gap-3 px-4 pt-2 pb-28 @2xl:grid-cols-3 @3xl:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] @3xl:px-6 @3xl:pb-8'>
          {list.map((entry) => (
            <li
              key={entry.path}
              {...drag(entry)}
              className={cn(
                'min-w-0 rounded-xl bg-(--page) @3xl:bg-(--high)',
                chosen.includes(entry.path) && 'bg-(--active)!',
                target === entry.path && 'outline-2 outline-(--primary)'
              )}
            >
              <div className='flex items-center pl-3'>
                <button
                  type='button'
                  onClick={(event) => tap(entry, event)}
                  className='flex h-12 min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium'
                >
                  <TypeIcon entry={entry} size={20} className='shrink-0' />{' '}
                  <span className='truncate'>{entry.name}</span> {marks(entry)}
                </button>
                {menu(entry)}
              </div>
              {entry.type === 'file' && (
                <button
                  type='button'
                  tabIndex={-1}
                  aria-hidden
                  onClick={(event) => tap(entry, event)}
                  className='mx-2 mb-2 grid aspect-[4/3] w-[calc(100%-16px)] place-items-center overflow-hidden rounded-md bg-(--surface)'
                >
                  {isPicture(entry.path) ? (
                    <Thumb volume={VOLUME} path={entry.path} version={entry.mtime} className='size-full' />
                  ) : (
                    <TypeIcon entry={entry} size={64} />
                  )}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <ul className='pb-28 @3xl:px-6 @3xl:pb-8'>
          {list.map((entry) => (
            <li
              key={entry.path}
              {...drag(entry)}
              className={cn(
                COLUMNS,
                'relative pr-1 pl-4 hover:bg-(--text)/4 @3xl:h-12 @3xl:pr-0 @3xl:pl-3 @3xl:after:absolute @3xl:after:right-0 @3xl:after:bottom-0 @3xl:after:left-14 @3xl:after:h-px @3xl:after:bg-(--line)',
                chosen.includes(entry.path) && 'bg-(--active)! text-(--on-active)',
                target === entry.path && 'outline-2 outline-(--primary)'
              )}
            >
              <button
                type='button'
                onClick={(event) => tap(entry, event)}
                className='flex h-16 min-w-0 items-center gap-4 text-left @3xl:h-12 @3xl:gap-5'
              >
                <span className='@3xl:hidden'>
                  <Picture entry={entry} />
                </span>
                <TypeIcon entry={entry} className='hidden shrink-0 @3xl:block' />
                <span className='min-w-0'>
                  <span className='flex min-w-0 items-center gap-1.5'>
                    <span className='truncate text-sm font-medium'>{entry.name}</span> {marks(entry)}
                  </span>
                  <span className='block truncate text-xs text-(--sub) @3xl:hidden'>
                    {note ? note(entry) : `Modified ${dateOf(entry.mtime, now)}`}
                  </span>
                </span>
              </button>
              <span className='hidden items-center gap-2 text-sm text-(--sub) @3xl:flex'>
                <AccountPicture size={24} /> me
              </span>
              <span className='hidden truncate text-sm text-(--sub) @3xl:block'>{day(entry)}</span>
              <span className='hidden text-sm text-(--sub) @3xl:block'>
                {entry.type === 'dir' ? '—' : bytes(entry.size)}
              </span>
              <span className='justify-self-end'>{menu(entry)}</span>
            </li>
          ))}
        </ul>
      )}
      {sharing && <ShareDialog entry={sharing} onClose={() => setSharing(null)} />}
    </>
  );
}

const copy = (text: string): void =>
  void navigator.clipboard.writeText(text).then(
    () => toast('Link copied'),
    () => toast('Your browser did not allow copying')
  );

const NOBODY: { email: string }[] = [];

function ShareDialog({
  entry,
  onClose
}: {
  entry: Pick<VStat, 'path' | 'name'>;
  onClose: () => void;
}): React.JSX.Element {
  const account = useAccount('google');
  const open = drive.use((s) => !!linkOf(entry.path, s.links)?.[1].open);
  const people = drive.use((s) => linkOf(entry.path, s.links)?.[1].people) ?? NOBODY;
  const [who, setWho] = useState('');
  const address = (): string => addressOf(ensureLink(entry.path));
  const invite = (): void => {
    const email = who.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast('Enter an email address');
    if (email === account?.email?.toLowerCase()) return toast('This file is yours already');
    letIn(entry.path, email);
    sendEmail({
      to: [{ name: email.split('@')[0], email }],
      subject: `Item shared with you: "${entry.name}"`,
      text: `I have shared an item with you in Google Drive.\n\n${entry.name}\n${address()}`
    });
    setWho('');
    toast(`Shared with ${email}`);
  };
  const choices = [
    { label: 'Restricted', checked: !open, onSelect: () => setOpen(entry.path, false) },
    { label: 'Anyone with the link', checked: open, onSelect: () => setOpen(entry.path, true) }
  ];
  return (
    <Alert
      open
      onClose={onClose}
      title={`Share “${entry.name}”`}
      className={LOOK}
      actions={
        <>
          <Btn look='outlined' icon='link' onClick={() => copy(address())}>
            Copy link
          </Btn>
          <Btn look='outlined' icon='share' onClick={() => void share({ url: address(), title: entry.name })}>
            Send
          </Btn>
          <Btn look='filled' onClick={onClose}>
            Done
          </Btn>
        </>
      }
    >
      <form
        className='flex gap-2 pb-5'
        onSubmit={(event) => {
          event.preventDefault();
          invite();
        }}
      >
        <input
          type='email'
          value={who}
          aria-label='Add people'
          placeholder='Add people by email address'
          autoCapitalize='none'
          autoComplete='off'
          onChange={({ target }) => setWho(target.value)}
          className='h-11 min-w-0 flex-1 rounded-lg border border-(--line) bg-transparent px-3 text-base text-(--text) outline-none focus:border-(--primary)'
        />
        <Btn type='submit' look='filled' disabled={!who.trim()}>
          Invite
        </Btn>
      </form>
      <p className='pb-2 text-base font-medium text-(--text)'>People with access</p>
      <div className='flex items-center gap-3 text-sm'>
        <AccountPicture />
        <span className='min-w-0 flex-1 text-(--text)'>
          <span className='block truncate font-medium'>{account?.displayName} (you)</span>
          <span className='block truncate text-xs text-(--sub)'>{account?.email}</span>
        </span>
        Owner
      </div>
      {people.map(({ email }) => (
        <div key={email} className='flex items-center gap-3 pt-3 text-sm'>
          <Avatar name={email} size={32} />
          <span className='min-w-0 flex-1 truncate text-(--text)'>{email}</span>
          <More
            label={`Access of ${email}`}
            items={[{ label: 'Remove access', onSelect: () => letIn(entry.path, email, false) }]}
            trigger={
              <button type='button' className='flex min-h-9 items-center'>
                Viewer <Icon name='arrow_drop_down' size={20} />
              </button>
            }
          />
        </div>
      ))}
      <p className='pt-5 pb-2 text-base font-medium text-(--text)'>General access</p>
      <div className='flex items-center gap-3 text-sm'>
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-full',
            open ? 'bg-[#C4EED0] text-[#0F5223]' : 'bg-(--high)'
          )}
        >
          <Icon name={open ? 'public' : 'lock'} size={18} />
        </span>
        <span className='min-w-0 flex-1'>
          <More
            align='start'
            label='General access'
            items={choices}
            trigger={
              <button type='button' className='flex items-center font-medium text-(--text)'>
                {open ? 'Anyone with the link' : 'Restricted'} <Icon name='arrow_drop_down' size={20} />
              </button>
            }
          />
          <span className='block text-xs'>
            {open
              ? 'Anyone on the internet with the link can view'
              : `Only ${people.length ? 'people with access' : 'you'} can open the file with the link`}
          </span>
        </span>
      </div>
    </Alert>
  );
}

/* ------------------------------------------------------ pages ---------------------------------------------------- */

function Home({ recent, go, actions }: { recent: boolean; go: Go; actions: FileActions }): React.JSX.Element {
  const tree = useTree(VOLUME);
  const opened = files.use((s) => s.opened);
  const [folders, setFolders] = useState(false);
  const now = useNow(60_000);
  const reasons = useMemo(
    () => new Map(opened.filter(({ volume }) => volume === VOLUME).map(({ path, at }) => [path, at])),
    [opened]
  );
  const last = ({ path, mtime }: VStat): number => Math.max(mtime, reasons.get(path) ?? 0);
  const list = tree
    ?.filter((entry) => (entry.type === 'dir') === (folders && !recent))
    .sort((a, b) => last(b) - last(a))
    .slice(0, recent ? 100 : 30);
  const reason = (entry: VStat): string => {
    const at = last(entry);
    return `You ${reasons.get(entry.path) === at ? 'opened' : 'edited'} · ${dateOf(at, now)}`;
  };
  return (
    <div className={SCROLL}>
      {recent ? (
        <Title text='Recent'>
          <LayoutSwitch />
        </Title>
      ) : (
        <>
          <h1 className='hidden pt-8 pb-6 text-center text-2xl @3xl:block'>Welcome to Drive</h1>
          <div className='flex items-center gap-3 px-4 py-3 @3xl:px-6'>
            <h2 className='hidden text-sm font-medium @3xl:block'>Suggested</h2>
            <span className='flex h-8 overflow-hidden rounded-full border border-(--line) text-sm font-medium'>
              {(['Files', 'Folders'] as const).map((name, i) => (
                <button
                  key={name}
                  type='button'
                  aria-pressed={folders === !!i}
                  onClick={() => setFolders(!!i)}
                  className={cn(
                    'flex items-center gap-1 px-4',
                    folders === !!i && 'bg-(--active) text-(--on-active)'
                  )}
                >
                  {folders === !!i && <Icon name='check' size={16} />} {name}
                </button>
              ))}
            </span>
            <span className='flex-1' />
            <LayoutSwitch />
          </div>
        </>
      )}
      {list?.length === 0 ? (
        <Welcome folders={folders} />
      ) : (
        list && <Entries key={String(folders)} entries={list} go={go} actions={actions} note={reason} fixed />
      )}
    </div>
  );
}

const Welcome = ({ folders }: { folders?: boolean }): React.JSX.Element => (
  <Empty
    icon={folders ? 'folder' : 'add_to_drive'}
    title={folders ? 'No folders yet' : 'A place for all of your files'}
  >
    Use New to {folders ? 'make a folder' : 'upload files'}, or drop {folders ? 'one' : 'them'} here.
  </Empty>
);

function Folder({
  path,
  select,
  go,
  actions
}: {
  path: string;
  select: string | null;
  go: Go;
  actions: FileActions;
}): React.JSX.Element {
  const entries = useDir(VOLUME, path);
  const [filter, setFilter] = useState<Filter>({});
  const parts = path.split('/').filter(Boolean);
  const shown = entries?.filter((entry) => matches(entry, filter));
  const self: VStat = { path, name: basename(path), type: 'dir', size: 0, mtime: 0 };
  return (
    <>
      <div className='flex min-h-14 items-center gap-2 px-4 pt-2 @3xl:px-6'>
        <nav
          aria-label='Folders'
          className='flex min-w-0 flex-1 items-center overflow-hidden text-xl @3xl:text-2xl'
        >
          {['', ...parts].map((name, i, all) => {
            const here = i === all.length - 1;
            const to = `/${parts.slice(0, i).join('/')}`;
            return (
              <span
                key={to + name}
                className={cn('min-w-0 items-center', here ? 'flex' : 'hidden shrink-0 @3xl:flex')}
              >
                {i > 0 && <Icon name='chevron_right' className='hidden shrink-0 text-(--sub) @3xl:block' />}
                {here && i > 0 ? (
                  <More
                    align='start'
                    items={actions.menuFor({ volume: VOLUME, path }, self, { star: true })}
                    trigger={
                      <button
                        type='button'
                        className={cn('flex min-w-0 items-center rounded-full px-2 py-1', TAP)}
                      >
                        <span className='truncate'>{name}</span>{' '}
                        <Icon name='arrow_drop_down' className='shrink-0' />
                      </button>
                    }
                  />
                ) : (
                  <button
                    type='button'
                    disabled={here}
                    onClick={() => go(folderPath(to))}
                    className='truncate rounded-full px-2 py-1'
                  >
                    {name || 'My Drive'}
                  </button>
                )}
              </span>
            );
          })}
        </nav>
        <LayoutSwitch />
      </div>
      {!!entries?.length && <Filters value={filter} onChange={setFilter} />}
      <div className={SCROLL}>
        {entries === null && <Empty icon='folder' title='This folder no longer exists' />}
        {entries?.length === 0 &&
          (path === '/' ? (
            <Welcome />
          ) : (
            <Empty icon='folder_open' title='This folder is empty'>
              Use New to add something, or drop files here.
            </Empty>
          ))}
        {!!entries?.length && !shown?.length && (
          <Empty icon='filter_list' title='None of your files matched these filters' />
        )}
        {!!shown?.length && <Entries entries={shown} go={go} actions={actions} select={select} />}
      </div>
    </>
  );
}

function Search({ term, go, actions }: { term: string; go: Go; actions: FileActions }): React.JSX.Element {
  const tree = useTree(VOLUME);
  const [filter, setFilter] = useState<Filter>({});
  const wanted = term.toLowerCase().split(/\s+/).filter(Boolean);
  const found = tree?.filter(
    (entry) => wanted.every((word) => entry.name.toLowerCase().includes(word)) && matches(entry, filter)
  );
  return (
    <>
      <Title text='Search results'>
        <LayoutSwitch />
      </Title>
      <Filters value={filter} onChange={setFilter} />
      <div className={SCROLL}>
        {found?.length === 0 && (
          <Empty icon='search_off' title='No results found'>
            Nothing in your Drive has “{term}” in its name
            {filter.type || filter.modified ? ' and fits the filters' : ''}.
          </Empty>
        )}
        {!!found?.length && (
          <Entries
            entries={found}
            go={go}
            actions={actions}
            note={(entry) => placeName(entry.path)}
            noteHead='Location'
          />
        )}
      </div>
    </>
  );
}

function Starred({ go, actions }: { go: Go; actions: FileActions }): React.JSX.Element {
  const tree = useTree(VOLUME);
  const stars = files.use((s) => s.favourites);
  const list = tree?.filter(({ path }) => isFavourite(stars, { volume: VOLUME, path }));
  return (
    <>
      <Title text='Starred'>
        <LayoutSwitch />
      </Title>
      <div className={SCROLL}>
        {list?.length === 0 && (
          <Empty icon='star' title='No starred files'>
            Add stars to files that you want to easily find later.
          </Empty>
        )}
        {!!list?.length && <Entries entries={list} go={go} actions={actions} />}
      </div>
    </>
  );
}

function Trash(): React.JSX.Element {
  const items = useBinned();
  const [asking, setAsking] = useState<string[] | null>(null);
  return (
    <>
      <Title text='Trash'>
        {items.length > 0 && <Btn onClick={() => setAsking(items.map(({ id }) => id))}>Empty trash</Btn>}
      </Title>
      {items.length > 0 && (
        <p className='mx-4 mb-2 rounded-xl bg-(--high) px-4 py-3 text-sm @3xl:mx-6'>
          Items in trash are deleted forever after 30 days
        </p>
      )}
      <div className={SCROLL}>
        {!items.length && (
          <Empty icon='delete' title='Trash is empty'>
            Items moved to the trash are deleted forever after 30 days.
          </Empty>
        )}
        <ul className='pb-8 @3xl:px-6'>
          {items.map((item) => {
            const entry: VStat = {
              path: pathInTrash(item),
              name: basename(item.from),
              type: item.type,
              size: item.size,
              mtime: item.at
            };
            return (
              <li
                key={item.id}
                className='flex h-16 items-center gap-4 pr-1 pl-4 @3xl:border-b @3xl:border-(--line)'
              >
                <Picture entry={entry} volume={TRASH} />
                <span className='min-w-0 flex-1'>
                  <span className='block truncate text-sm font-medium'>{entry.name}</span>
                  <span className='block truncate text-xs text-(--sub)'>
                    {bytes(item.size)} · from {placeName(item.from)} · {plural(daysLeft(item), 'day')} left
                  </span>
                </span>
                <More
                  size={40}
                  label={`Actions for ${entry.name}`}
                  items={[
                    {
                      label: 'Restore',
                      icon: <Icon name='restore_from_trash' />,
                      onSelect: () => void restore([item.id]).then(() => toast(`${entry.name} restored`))
                    },
                    {
                      label: 'Delete forever',
                      icon: <Icon name='delete_forever' />,
                      danger: true,
                      onSelect: () => setAsking([item.id])
                    }
                  ]}
                />
              </li>
            );
          })}
        </ul>
      </div>
      <Alert
        open={!!asking}
        onClose={() => setAsking(null)}
        title='Delete forever?'
        className={LOOK}
        actions={
          <>
            <Btn onClick={() => setAsking(null)}>Cancel</Btn>
            <Btn
              look='danger'
              onClick={() => {
                const ids = asking ?? [];
                setAsking(null);
                void deleteForever(ids).then(() => toast(`${plural(ids.length, 'item')} deleted forever`));
              }}
            >
              Delete forever
            </Btn>
          </>
        }
      >
        {plural(asking?.length ?? 0, 'item')} will be deleted forever. You can’t undo this.
      </Alert>
    </>
  );
}

function Storage({ go, actions }: { go: Go; actions: FileActions }): React.JSX.Element {
  const tree = useTree(VOLUME);
  const binned = useBinned();
  const inTrash = binned.reduce((sum, { size }) => sum + size, 0);
  const inDrive = driveUsed(tree, binned);
  const { used, mailBytes, limit } = useAllowance(inDrive);
  const largest = tree
    ?.filter((entry) => entry.type === 'file')
    .sort((a, b) => b.size - a.size)
    .slice(0, 100);
  return (
    <div className={SCROLL}>
      <Title text='Storage' />
      <div className='px-4 pb-4 @3xl:px-6'>
        <p className='pt-2 text-sm text-(--sub)'>
          <span className='text-[32px] leading-10 text-(--text)'>{bytes(used)}</span> of {bytes(limit)} used
        </p>
        <div
          role='meter'
          aria-label='Storage used'
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((used / limit) * 100)}
          className='mt-3 flex h-2 max-w-xl overflow-hidden rounded-full bg-(--high)'
        >
          <span
            className='bg-[#4285F4]'
            style={{ width: `${((inDrive - inTrash) / limit) * 100}%`, minWidth: inDrive > inTrash ? 4 : 0 }}
          />
          <span
            className='bg-[#EA4335]'
            style={{ width: `${(mailBytes / limit) * 100}%`, minWidth: mailBytes ? 4 : 0 }}
          />
          <span className='bg-[#FBBC04]' style={{ width: `${(inTrash / limit) * 100}%` }} />
        </div>
        <p className='flex gap-4 pt-3 text-xs text-(--sub)'>
          <span>Drive {bytes(inDrive - inTrash)}</span>
          <button
            type='button'
            onClick={() => openApp('gmail', '/search?q=larger%3A1M')}
            className='text-(--primary)'
          >
            Gmail {bytes(mailBytes)}
          </button>
          <button type='button' onClick={() => go('/drive/trash')} className='text-(--primary)'>
            Trash {bytes(inTrash)}
          </button>
        </p>
      </div>
      <h2 className='px-4 pt-2 pb-1 text-sm font-medium @3xl:px-6'>Files using Drive storage</h2>
      {largest?.length === 0 && <Welcome />}
      {!!largest?.length && (
        <Entries
          entries={largest}
          go={go}
          actions={actions}
          note={(entry) => placeName(entry.path)}
          noteHead='Location'
          fixed
        />
      )}
    </div>
  );
}

function SharedMenu({ item, onGone }: { item: SharedFile; onGone?: () => void }): React.JSX.Element {
  const name = basename(item.path);
  return (
    <More
      size={40}
      label={`Actions for ${name}`}
      items={[
        {
          label: 'Make a copy in My Drive',
          icon: <Icon name='file_copy' />,
          onSelect: () => void keepCopy(item)
        },
        {
          label: 'Download',
          icon: <Icon name='download' />,
          onSelect: () => handOver({ volume: SHARED, path: item.path })
        },
        {
          label: 'Copy link',
          icon: <Icon name='link' />,
          onSelect: () => copy(addressOf(item.id))
        },
        {
          label: 'Remove',
          icon: <Icon name='delete' />,
          onSelect: () => {
            removeShared(item);
            toast(`${name} removed`);
            onGone?.();
          }
        }
      ]}
    />
  );
}

async function keepCopy(item: SharedFile): Promise<void> {
  if (item.size > (await roomInDrive())) return toast('Not enough storage in your Google Drive');
  const path = await freePath(VOLUME, `/${basename(item.path)}`);
  await vfs.write(VOLUME, path, await vfs.read(SHARED, item.path));
  toast('Copy saved to My Drive', {
    label: 'Show',
    run: () => openApp('drive', routeTo('/drive/my-drive', { select: path }))
  });
}

const handOver = (ref: { volume: string; path: string }): void =>
  void exportToDevice([ref]).then(
    ({ name }) => toast(`${name} handed to your browser’s downloads`),
    () => toast('The download did not work.')
  );

function SharedWithMe({ go }: { go: Go }): React.JSX.Element {
  const items = shared.use((s) => s.items);
  const now = useNow(60_000);
  return (
    <>
      <Title text='Shared with me' />
      <div className={SCROLL}>
        {!items.length && (
          <Empty icon='group' title='Nothing has been shared with you'>
            Files that others share with you show up here.
          </Empty>
        )}
        <ul className='pb-24 @3xl:px-6'>
          {items.map((item) => {
            const name = basename(item.path);
            const entry: VStat = { path: item.path, name, type: 'file', size: item.size, mtime: item.at };
            return (
              <li key={item.id} className='flex items-center pr-1 @3xl:border-b @3xl:border-(--line)'>
                <button
                  type='button'
                  onClick={() => go(`/file/d/${item.id}/view`)}
                  className='flex min-h-16 min-w-0 flex-1 items-center gap-4 py-2 pl-4 text-left'
                >
                  <Picture entry={entry} volume={SHARED} />
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate text-sm font-medium'>{name}</span>
                    <span className='block truncate text-xs text-(--sub)'>
                      {item.from.name} shared · {dateOf(item.at, now)}
                    </span>
                    {item.note && <span className='block truncate text-xs text-(--sub)'>“{item.note}”</span>}
                  </span>
                  <span className='hidden text-xs text-(--sub) @3xl:block'>{bytes(item.size)}</span>
                </button>
                <SharedMenu item={item} />
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

function Viewer({
  path,
  volume = VOLUME,
  actions,
  go,
  back
}: {
  path?: string;
  /** Files of other people lie on a disk of their own. */
  volume?: string;
  actions: FileActions;
  go: Go;
  back: () => void;
}): React.JSX.Element {
  const account = useAccount('google');
  const foreign = shared.use((s) =>
    volume === SHARED ? s.items.find((item) => item.path === path) : undefined
  );
  const tree = useTree(volume);
  const [sharing, setSharing] = useState(false);
  const open = drive.use((s) =>
    Object.values(s.links).some((link) => link.open && link.volume === volume && link.path === path)
  );
  const entry = tree?.find((other) => other.path === path && other.type === 'file');
  if (!tree) return <span />;
  if (!path || !entry || (!account && !open))
    return (
      <>
        <div className='flex h-16 items-center px-2'>
          <IconBtn icon='arrow_back' label='Back' onClick={back} />
        </div>
        {path && entry ? (
          <Empty icon='lock' title='You need access'>
            Sign in with the account that owns this file.
            <Btn
              look='filled'
              className='mt-4'
              onClick={() => void continueWithGoogle({ service: 'google', appName: 'Google Drive' })}
            >
              Sign in
            </Btn>
          </Empty>
        ) : (
          <Empty icon='draft' title='Sorry, the file you have requested does not exist'>
            Make sure that you have the correct address and that the file still exists.
            <Btn look='outlined' className='mt-4' onClick={() => go('/drive/home')}>
              Go to Drive
            </Btn>
          </Empty>
        )}
      </>
    );
  const ref = { volume, path };
  const others = openersFor(ref).filter(({ appId }) => appId !== 'files');
  return (
    <>
      <header className='flex h-16 shrink-0 items-center gap-1 px-2'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <TypeIcon entry={entry} className='mr-2 shrink-0' />
        <h1 className='min-w-0 flex-1 truncate text-base'>{entry.name}</h1>
        {others.length > 0 && (
          <span className='hidden @lg:block'>
            <Btn look='outlined' onClick={others[0].run}>
              Open with {others[0].label}
            </Btn>
          </span>
        )}
        <IconBtn icon='download' label='Download to this device' onClick={() => handOver(ref)} />
        {foreign ? (
          <SharedMenu item={foreign} onGone={back} />
        ) : (
          <>
            <span className='hidden @lg:block'>
              <Btn look='filled' icon={open ? 'public' : 'lock'} onClick={() => setSharing(true)}>
                Share
              </Btn>
            </span>
            <More items={actions.menuFor(ref, entry, { share: () => setSharing(true), star: true })} />
          </>
        )}
      </header>
      {foreign && (
        <p className='flex shrink-0 items-center gap-2 px-4 pb-3 text-xs text-(--sub)'>
          <Avatar name={foreign.from.name} src={foreign.from.avatarUrl} size={24} />
          <span className='min-w-0 truncate'>
            {foreign.from.name} shared this with you{foreign.note && `: “${foreign.note}”`}
          </span>
        </p>
      )}
      <div className='min-h-0 flex-1 overflow-hidden bg-(--surface)'>
        <FilePreview volume={volume} path={path} />
      </div>
      {sharing && <ShareDialog entry={entry} onClose={() => setSharing(false)} />}
    </>
  );
}
