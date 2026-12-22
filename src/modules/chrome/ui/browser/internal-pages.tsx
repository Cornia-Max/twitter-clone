import { useMemo, useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { os, share } from '@/os/api';
import { bytes, timeOfDay } from '@/ui/format';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { hostOf, internalPage, parseInput } from '../../engine/address';
import {
  changeBookmark,
  currentEntry,
  forget,
  library,
  openTab,
  removeBookmark,
  reopenTab,
  tabs,
  tabTitle
} from '../../engine/browser';
import { download, removeDownload } from '../../engine/downloads';
import { Icon } from '../icon';
import { copyLink, open, openFile } from './actions';
import { ErrorPage } from './error-page';
import { Favicon } from './favicon';
import { IncognitoTab, NewTab } from './new-tab';
import type { ReactNode } from 'react';
import type { Bookmark, Download, Tab, Visit } from '../../engine/browser';
import type { IconName } from '../icon';

export function InternalPages({ tab, wide }: { tab: Tab; wide: boolean }): React.JSX.Element {
  const page = internalPage(currentEntry(tab).url);
  switch (page) {
    case 'history':
      return <History tab={tab} />;
    case 'bookmarks':
      return <Bookmarks tab={tab} />;
    case 'downloads':
      return <Downloads />;
    case 'settings':
      return <Settings />;
    case 'dino':
      return (
        <ErrorPage
          code='ERR_INTERNET_DISCONNECTED'
          host=''
          onReload={() => open(tab.id, 'chrome://newtab', { replace: true })}
        />
      );
    default:
      return tab.incognito ? <IncognitoTab tab={tab} wide={wide} /> : <NewTab tab={tab} wide={wide} />;
  }
}

const LINK = 'text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]';

function Frame({
  title,
  search,
  onSearch,
  action,
  children
}: {
  title: string;
  search?: string;
  onSearch?: (text: string) => void;
  action?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex h-full flex-col bg-white font-google text-[#1f1f1f] @3xl:bg-[#f8f9fa] dark:bg-[#1f1f1f] dark:text-[#e3e3e3]'>
      <header className='flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-4 pb-2 @3xl:px-8'>
        <h1 className='flex-1 text-[22px]'>{title}</h1>
        {action}
        {onSearch && (
          <label className='flex h-11 w-full items-center gap-3 rounded-full bg-[#eef1f8] px-4 @3xl:order-none @3xl:w-96 dark:bg-[#35363a]'>
            <Icon name='search' size={20} className='text-[#5f6368] dark:text-[#9aa0a6]' />
            <input
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder={`Search ${title.toLowerCase()}`}
              className='min-w-0 flex-1 bg-transparent text-[15px] outline-none'
            />
            {search && (
              <button aria-label='Clear search' onClick={() => onSearch('')}>
                <Icon name='close' size={20} />
              </button>
            )}
          </label>
        )}
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-4 pb-10 @3xl:px-8'>
        <div className='mx-auto w-full max-w-[720px]'>{children}</div>
      </div>
    </div>
  );
}

const Empty = ({ icon, title, text }: { icon: IconName; title: string; text: string }): React.JSX.Element => (
  <div className='flex flex-col items-center px-6 pt-24 text-center'>
    <Icon name={icon} size={56} className='text-[#a8c7fa]' />
    <p className='mt-4 text-lg'>{title}</p>
    <p className='mt-1 max-w-xs text-sm text-[#5f6368] dark:text-[#9aa0a6]'>{text}</p>
  </div>
);

const CARD =
  '@3xl:rounded-2xl @3xl:bg-white @3xl:px-2 @3xl:py-2 @3xl:shadow-[0_1px_2px_rgb(0_0_0/0.12)] @3xl:dark:bg-[#282a2d]';

function Row({
  url,
  icon,
  title,
  detail,
  trailing,
  onOpen
}: {
  url: string;
  icon?: string;
  title: string;
  detail: string;
  trailing?: ReactNode;
  onOpen: () => void;
}): React.JSX.Element {
  return (
    <li className='flex items-center'>
      <button onClick={onOpen} className='flex min-w-0 flex-1 items-center gap-4 py-2 text-left @3xl:px-2'>
        <span className='grid size-10 shrink-0 place-items-center rounded-full bg-[#eef1f8] dark:bg-[#35363a]'>
          <Favicon url={url} icon={icon} size={20} />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-[15px]'>{title}</span>
          <span className='block truncate text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>{detail}</span>
        </span>
      </button>
      {trailing}
    </li>
  );
}

const More = ({
  label,
  items
}: {
  label: string;
  items: React.ComponentProps<typeof Menu>['items'];
}): React.JSX.Element => (
  <Menu
    align='end'
    label={label}
    trigger={
      <button
        aria-label={label}
        className='grid size-10 shrink-0 place-items-center rounded-full text-[#5f6368] dark:text-[#9aa0a6]'
      >
        <Icon name='more_vert' size={20} />
      </button>
    }
    items={items}
  />
);

const dayOf = (at: number): string => {
  const today = new Date(clock.now()).setHours(0, 0, 0, 0);
  const day = new Date(at).setHours(0, 0, 0, 0);
  const date = new Date(at).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
  const days = Math.round((today - day) / 86_400_000);
  return days === 0 ? `Today - ${date}` : days === 1 ? `Yesterday - ${date}` : date;
};

const SPANS: [label: string, hours: number][] = [
  ['Last hour', 1],
  ['Last 24 hours', 24],
  ['Last 7 days', 168],
  ['Last 4 weeks', 672],
  ['All time', Infinity]
];

function ClearData({ open: shown, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const [span, setSpan] = useState(0);
  const [what, setWhat] = useState({ history: true, tabs: false, downloads: false });
  const { count } = library.use((s) => ({
    count: s.history.filter(({ at }) => clock.now() - at < SPANS[span][1] * 3_600_000).length
  }));
  const box = (key: keyof typeof what, title: string, text: string): React.JSX.Element => (
    <button
      role='checkbox'
      aria-checked={what[key]}
      onClick={() => setWhat({ ...what, [key]: !what[key] })}
      className='flex w-full items-start gap-4 py-2.5 text-left'
    >
      <Icon
        name={what[key] ? 'check_box' : 'check_box_outline_blank'}
        size={22}
        className='text-[#0b57d0] dark:text-[#a8c7fa]'
      />
      <span>
        <span className='block text-[15px]'>{title}</span>
        <span className='block text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>{text}</span>
      </span>
    </button>
  );
  const clear = (): void => {
    const from = clock.now() - SPANS[span][1] * 3_600_000;
    if (what.history) forget(({ at }) => at >= from);
    if (what.tabs) tabs.set((s) => void (s.closed = []));
    if (what.downloads) library.set((s) => void (s.downloads = s.downloads.filter(({ at }) => at < from)));
    onClose();
  };
  return (
    <Dialog
      open={shown}
      onClose={onClose}
      label='Delete browsing data'
      className='w-full max-w-md rounded-[28px] bg-white p-6 font-google text-[#1f1f1f] dark:bg-[#282a2d] dark:text-[#e3e3e3]'
    >
      <h2 className='text-xl'>Delete browsing data</h2>
      <div className='my-4 flex flex-wrap gap-2' role='radiogroup' aria-label='Time range'>
        {SPANS.map(([label], i) => (
          <button
            key={label}
            role='radio'
            aria-checked={i === span}
            onClick={() => setSpan(i)}
            className={cn(
              'h-8 rounded-lg border px-3 text-sm',
              i === span
                ? 'border-transparent bg-[#c2e7ff] text-[#004a77] dark:bg-[#004a77] dark:text-[#c2e7ff]'
                : 'border-[#c4c7c5] dark:border-[#5f6368]'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {box('history', 'Browsing history', count === 1 ? '1 page' : `${count} pages`)}
      {box('tabs', 'Recently closed tabs', 'They can no longer be reopened')}
      {box('downloads', 'Download list', 'The files stay on this device')}
      <div className='mt-5 flex justify-end gap-2'>
        <button className={cn(LINK, 'h-10 rounded-full px-4')} onClick={onClose}>
          Cancel
        </button>
        <button
          disabled={!Object.values(what).some(Boolean)}
          className='h-10 rounded-full bg-[#0b57d0] px-5 text-sm font-medium text-white disabled:opacity-40 dark:bg-[#a8c7fa] dark:text-[#062e6f]'
          onClick={clear}
        >
          Delete data
        </button>
      </div>
    </Dialog>
  );
}

function History({ tab }: { tab: Tab }): React.JSX.Element {
  const { history } = library.use((s) => ({ history: s.history }));
  const { closed } = tabs.use((s) => ({ closed: s.closed }));
  const [search, setSearch] = useState('');
  const [many, setMany] = useState(120);
  const [clearing, setClearing] = useState(false);
  const days = useMemo(() => {
    const wanted = search.toLowerCase().trim();
    const groups = new Map<string, Visit[]>();
    for (const visit of history
      .filter((v) => !wanted || `${v.title} ${v.url}`.toLowerCase().includes(wanted))
      .slice(0, many)) {
      const day = dayOf(visit.at);
      groups.set(day, [...(groups.get(day) ?? []), visit]);
    }
    return [...groups];
  }, [history, search, many]);

  return (
    <Frame title='History' search={search} onSearch={setSearch}>
      <button className={cn(LINK, 'py-3')} onClick={() => setClearing(true)}>
        Delete browsing data...
      </button>
      {!search && closed.length > 0 && (
        <section>
          <h2 className='pt-2 pb-1 text-sm font-medium text-[#5f6368] dark:text-[#9aa0a6]'>
            Recently closed
          </h2>
          <ul className={CARD}>
            {closed.slice(0, 5).map((one) => (
              <Row
                key={one.id}
                url={currentEntry(one).url}
                icon={currentEntry(one).icon}
                title={tabTitle(one)}
                detail={hostOf(currentEntry(one).url)}
                onOpen={() => reopenTab(one.id)}
              />
            ))}
          </ul>
        </section>
      )}
      {days.map(([day, visits]) => (
        <section key={day}>
          <h2 className='pt-5 pb-1 text-sm font-medium text-[#5f6368] dark:text-[#9aa0a6]'>{day}</h2>
          <ul className={CARD}>
            {visits.map((visit) => (
              <Row
                key={visit.id}
                url={visit.url}
                icon={visit.icon}
                title={visit.title}
                detail={`${timeOfDay(visit.at)} · ${hostOf(visit.url)}`}
                onOpen={() => open(tab.id, visit.url)}
                trailing={
                  <More
                    label={`Options for ${visit.title}`}
                    items={[
                      {
                        label: 'Open in new tab',
                        onSelect: () => void openTab(visit.url, { background: true })
                      },
                      {
                        label: `More from ${hostOf(visit.url)}`,
                        onSelect: () => setSearch(hostOf(visit.url))
                      },
                      { label: 'Copy link', onSelect: () => void copyLink(visit.url) },
                      { label: 'Remove from history', onSelect: () => forget(({ id }) => id === visit.id) }
                    ]}
                  />
                }
              />
            ))}
          </ul>
        </section>
      ))}
      {days.length === 0 &&
        (search ? (
          <Empty
            icon='search'
            title='No search results found'
            text='Try the name of the site or a word from its title.'
          />
        ) : (
          <Empty
            icon='history'
            title='You’ll find your history here'
            text='Pages you visit appear here, except those in Incognito tabs.'
          />
        ))}
      {many < history.length && !search && (
        <button className={cn(LINK, 'py-4')} onClick={() => setMany(many + 200)}>
          Show older pages
        </button>
      )}
      <ClearData open={clearing} onClose={() => setClearing(false)} />
    </Frame>
  );
}

const FIELD =
  'mt-1 h-12 w-full rounded-lg border border-[#747775] bg-transparent px-3.5 text-base outline-none focus:border-[#0b57d0] dark:focus:border-[#a8c7fa]';

export function BookmarkDialog({
  bookmark,
  onClose
}: {
  bookmark: Bookmark | null;
  onClose: () => void;
}): React.JSX.Element {
  const { folders } = library.use((s) => ({ folders: s.folders }));
  const [error, setError] = useState('');
  return (
    <Dialog
      open={!!bookmark}
      onClose={onClose}
      label='Edit bookmark'
      className='w-full max-w-sm rounded-[28px] bg-white p-6 font-google text-[#1f1f1f] dark:bg-[#282a2d] dark:text-[#e3e3e3]'
    >
      {bookmark && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const intent = parseInput(String(form.get('url')));
            if (intent?.kind !== 'url') return setError('Type a valid address');
            const own = String(form.get('new') ?? '').trim();
            const folder = own || String(form.get('folder'));
            if (own) library.set((s) => void (s.folders.includes(own) || s.folders.push(own)));
            changeBookmark(bookmark.id, {
              title: String(form.get('title')).trim() || intent.url,
              url: intent.url,
              folder
            });
            onClose();
          }}
        >
          <h2 className='text-xl'>Edit bookmark</h2>
          <label className='mt-5 block text-sm'>
            Name
            <input name='title' className={FIELD} defaultValue={bookmark.title} />
          </label>
          <label className='mt-4 block text-sm'>
            URL
            <input
              name='url'
              className={FIELD}
              defaultValue={bookmark.url}
              inputMode='url'
              autoCapitalize='off'
            />
          </label>
          {error && <p className='mt-1 text-sm text-[#b3261e] dark:text-[#f2b8b5]'>{error}</p>}
          <label className='mt-4 block text-sm'>
            Folder
            <select name='folder' className={FIELD} defaultValue={bookmark.folder}>
              {folders.map((folder) => (
                <option key={folder} className='text-black'>
                  {folder}
                </option>
              ))}
            </select>
          </label>
          <label className='mt-4 block text-sm'>
            Or a new folder
            <input name='new' className={FIELD} />
          </label>
          <div className='mt-6 flex items-center gap-2'>
            <button
              type='button'
              aria-label='Delete bookmark'
              className='grid size-10 place-items-center rounded-full'
              onClick={() => {
                removeBookmark(bookmark.id);
                onClose();
              }}
            >
              <Icon name='delete' size={22} />
            </button>
            <span className='flex-1' />
            <button type='button' className={cn(LINK, 'h-10 rounded-full px-4')} onClick={onClose}>
              Cancel
            </button>
            <button className='h-10 rounded-full bg-[#0b57d0] px-5 text-sm font-medium text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]'>
              Save
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function Bookmarks({ tab }: { tab: Tab }): React.JSX.Element {
  const { bookmarks, folders } = library.use((s) => ({ bookmarks: s.bookmarks, folders: s.folders }));
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Bookmark | null>(null);
  const wanted = search.toLowerCase().trim();
  const groups = folders
    .map((folder) => ({
      folder,
      items: bookmarks.filter(
        (b) => b.folder === folder && (!wanted || `${b.title} ${b.url}`.toLowerCase().includes(wanted))
      )
    }))
    .filter(({ items }) => items.length);
  return (
    <Frame title='Bookmarks' search={search} onSearch={setSearch}>
      {groups.map(({ folder, items }) => (
        <section key={folder}>
          <h2 className='flex items-center gap-2 pt-4 pb-1 text-sm font-medium text-[#5f6368] dark:text-[#9aa0a6]'>
            <Icon name='folder' size={18} />
            {folder}
          </h2>
          <ul className={CARD}>
            {items.map((bookmark) => (
              <Row
                key={bookmark.id}
                url={bookmark.url}
                title={bookmark.title}
                detail={hostOf(bookmark.url)}
                onOpen={() => open(tab.id, bookmark.url)}
                trailing={
                  <More
                    label={`Options for ${bookmark.title}`}
                    items={[
                      {
                        label: 'Open in new tab',
                        onSelect: () => void openTab(bookmark.url, { background: true })
                      },
                      { label: 'Edit', onSelect: () => setEditing(bookmark) },
                      { label: 'Copy link', onSelect: () => void copyLink(bookmark.url) },
                      { label: 'Delete', onSelect: () => removeBookmark(bookmark.id) }
                    ]}
                  />
                }
              />
            ))}
          </ul>
        </section>
      ))}
      {!groups.length &&
        (wanted ? (
          <Empty
            icon='search'
            title='No bookmarks found'
            text='Try the name of the site or a word from its title.'
          />
        ) : (
          <Empty icon='star' title='No bookmarks yet' text='Tap the star on a page to keep it here.' />
        ))}
      <BookmarkDialog bookmark={editing} onClose={() => setEditing(null)} />
    </Frame>
  );
}

const GLYPHS: [RegExp, IconName][] = [
  [/^image\//, 'image'],
  [/^video\//, 'videocam'],
  [/^audio\//, 'music_note'],
  [/html|xml|json|javascript|css/, 'code']
];

function Downloads(): React.JSX.Element {
  const { downloads } = library.use((s) => ({ downloads: s.downloads }));
  const line = (item: Download): string =>
    item.status === 'running'
      ? 'Downloading...'
      : item.status === 'failed'
        ? `Failed: ${item.error}`
        : `${bytes(item.sizeBytes)} · ${hostOf(item.url)}`;
  const total = downloads.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0);
  return (
    <Frame title='Downloads'>
      {downloads.length ? (
        <>
          <p className='py-2 text-sm text-[#5f6368] dark:text-[#9aa0a6]'>Using {bytes(total)}</p>
          <ul className={CARD}>
            {downloads.map((item) => (
              <li key={item.id} className='flex items-center'>
                <button
                  disabled={item.status !== 'done'}
                  onClick={() => openFile(item.path)}
                  className='flex min-w-0 flex-1 items-center gap-4 py-2 text-left @3xl:px-2'
                >
                  <span className='grid size-10 shrink-0 place-items-center rounded-lg bg-[#eef1f8] text-[#0b57d0] dark:bg-[#35363a] dark:text-[#a8c7fa]'>
                    <Icon name={GLYPHS.find(([kind]) => kind.test(item.mime))?.[1] ?? 'draft'} size={22} />
                  </span>
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate text-[15px]'>{item.name}</span>
                    <span
                      className={cn(
                        'block truncate text-[13px]',
                        item.status === 'failed'
                          ? 'text-[#b3261e] dark:text-[#f2b8b5]'
                          : 'text-[#5f6368] dark:text-[#9aa0a6]'
                      )}
                    >
                      {line(item)}
                    </span>
                  </span>
                </button>
                <More
                  label={`Options for ${item.name}`}
                  items={[
                    item.status === 'done' && {
                      label: 'Share',
                      onSelect: () => void share({ media: `vfs:phone:${item.path}`, title: item.name })
                    },
                    item.status === 'failed' && {
                      label: 'Try again',
                      onSelect: () => {
                        void removeDownload(item, false);
                        void download({ url: item.url, name: item.name });
                      }
                    },
                    { label: 'Remove from list', onSelect: () => void removeDownload(item, false) },
                    item.status === 'done' && {
                      label: 'Delete file',
                      danger: true,
                      onSelect: () => void removeDownload(item, true)
                    }
                  ]}
                />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Empty
          icon='download'
          title='You’ll find your downloads here'
          text='Files you save from websites land in the Download folder of this phone.'
        />
      )}
    </Frame>
  );
}

function Toggle({
  label,
  text,
  on,
  onChange
}: {
  label: string;
  text?: string;
  on: boolean;
  onChange: () => void;
}): React.JSX.Element {
  return (
    <button
      role='switch'
      aria-checked={on}
      onClick={onChange}
      className='flex w-full items-center gap-4 py-3.5 text-left @3xl:px-3'
    >
      <span className='flex-1'>
        <span className='block text-[15px]'>{label}</span>
        {text && <span className='block text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>{text}</span>}
      </span>
      <span
        className={cn(
          'flex h-7 w-12 shrink-0 items-center rounded-full px-1 transition-colors',
          on ? 'bg-[#0b57d0] dark:bg-[#a8c7fa]' : 'bg-[#c4c7c5] dark:bg-[#5f6368]'
        )}
      >
        <span
          className={cn(
            'size-5 rounded-full bg-white transition-transform dark:bg-[#131314]',
            on && 'translate-x-5'
          )}
        />
      </span>
    </button>
  );
}

function Settings(): React.JSX.Element {
  const s = library.use(
    ({ showDiscover, homeButton, bookmarksBar, hiddenTiles, hiddenSources, neverTranslate }) => ({
      showDiscover,
      homeButton,
      bookmarksBar,
      hidden: hiddenTiles.length + hiddenSources.length + neverTranslate.length
    })
  );
  const { theme } = os.use(({ theme }) => ({ theme }));
  const [clearing, setClearing] = useState(false);
  return (
    <Frame title='Settings'>
      <div className={CARD}>
        <Toggle
          label='Home button'
          text='Show it left of the address bar'
          on={s.homeButton}
          onChange={() => library.set((l) => void (l.homeButton = !l.homeButton))}
        />
        <Toggle
          label='Bookmarks bar'
          text='In a wide window'
          on={s.bookmarksBar}
          onChange={() => library.set((l) => void (l.bookmarksBar = !l.bookmarksBar))}
        />
        <Toggle
          label='Discover'
          text='Articles on the new tab page'
          on={s.showDiscover}
          onChange={() => library.set((l) => void (l.showDiscover = !l.showDiscover))}
        />
        <Toggle
          label='Dark theme'
          text='For the whole device'
          on={theme === 'dark'}
          onChange={() => os.set((o) => void (o.theme = o.theme === 'dark' ? 'light' : 'dark'))}
        />
      </div>
      <h2 className='pt-6 pb-1 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'>
        Privacy and security
      </h2>
      <div className={CARD}>
        <button className='block w-full py-3.5 text-left @3xl:px-3' onClick={() => setClearing(true)}>
          <span className='block text-[15px]'>Delete browsing data</span>
          <span className='block text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>
            History, recently closed tabs, download list
          </span>
        </button>
        {s.hidden > 0 && (
          <button
            className='block w-full py-3.5 text-left @3xl:px-3'
            onClick={() =>
              library.set((l) => {
                l.hiddenTiles = [];
                l.hiddenSources = [];
                l.hiddenStories = [];
                l.neverTranslate = [];
              })
            }
          >
            <span className='block text-[15px]'>Bring back everything hidden</span>
            <span className='block text-[13px] text-[#5f6368] dark:text-[#9aa0a6]'>
              Shortcuts, news sources, translation offers
            </span>
          </button>
        )}
      </div>
      <h2 className='pt-6 pb-1 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'>About this browser</h2>
      <div className={cn(CARD, 'text-[15px] leading-6')}>
        <p className='py-3 @3xl:px-3'>
          Real websites are shown as a read-only copy of the page: nothing you type there leaves this device.
          Sites that exist in this world, your own among them, work completely. The icon left of the address
          says which one you are looking at.
        </p>
      </div>
      <ClearData open={clearing} onClose={() => setClearing(false)} />
    </Frame>
  );
}
