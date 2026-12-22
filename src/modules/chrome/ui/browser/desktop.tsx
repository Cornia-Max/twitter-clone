import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { onBack, os } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { Popover } from '@/ui/popover';
import { hostOf, internalPage, NEW_TAB, queryOf, shownAddress } from '../../engine/address';
import {
  BAR,
  currentEntry,
  group,
  GROUP_COLOURS,
  isBookmarked,
  library,
  move,
  openTab,
  placeTab,
  removeBookmark,
  reopenTab,
  showTab,
  tabs,
  tabTitle,
  ungroup,
  visibleTabs
} from '../../engine/browser';
import { Icon, Incognito } from '../icon';
import {
  closeWithUndo,
  enter,
  goBack,
  installedAppFor,
  open,
  openInApp,
  savePage,
  sharePage,
  toggleBookmark
} from './actions';
import { Favicon } from './favicon';
import { FindBar } from './find-bar';
import { HoldMenu } from './hold-menu';
import { BookmarkDialog } from './internal-pages';
import { LoadingBar } from './loading-bar';
import { MainMenu } from './main-menu';
import { OmniboxField } from './omnibox';
import { connectionOf, PageInfo } from './page-info';
import { PageTalk } from './page-talk';
import { offerAddressBar, reload, usePage } from './page-state';
import { GroupDialog } from './tab-grid';
import { TranslateBar } from './translate-bar';
import { useLanguageOffer } from './use-language-offer';
import type { ReactNode } from 'react';
import type { Bookmark, Tab } from '../../engine/browser';

const TOOL =
  'grid size-9 shrink-0 place-items-center rounded-full hover:bg-black/8 disabled:opacity-35 disabled:hover:bg-transparent dark:hover:bg-white/10';

function StripTab({ tab, active }: { tab: Tab; active: boolean }): React.JSX.Element {
  const { url, icon } = currentEntry(tab);
  const { loading, kind } = usePage(tab.id);
  const title = tabTitle(tab);
  const busy = loading && kind === 'external' && active;
  return (
    <HoldMenu
      label={title}
      className={cn('group/tab relative h-[34px] w-60 min-w-0 shrink', active && 'z-10')}
      items={[
        { label: 'New tab to the right', onSelect: () => void openTab(undefined, { openerId: tab.id }) },
        !tab.incognito &&
          (tab.groupId
            ? { label: 'Remove from group', onSelect: () => tabs.set((s) => ungroup(s, tab.id)) }
            : { label: 'Add tab to new group', onSelect: () => tabs.set((s) => void group(s, [tab.id])) }),
        'divider',
        { label: 'Reload', onSelect: () => reload(tab.id) },
        {
          label: 'Duplicate',
          onSelect: () => void openTab(url, { openerId: tab.id, incognito: tab.incognito })
        },
        !internalPage(url) && {
          label: isBookmarked(url) ? 'Remove bookmark' : 'Bookmark tab',
          onSelect: () => toggleBookmark(tab, BAR)
        },
        'divider',
        { label: 'Close', onSelect: () => closeWithUndo(tab) },
        {
          label: 'Close other tabs',
          onSelect: () =>
            visibleTabs(tabs.get())
              .filter(({ id }) => id !== tab.id)
              .forEach(closeWithUndo)
        },
        { label: 'Reopen closed tab', disabled: !tabs.get().closed.length, onSelect: () => reopenTab() }
      ]}
    >
      <div
        role='tab'
        aria-selected={active}
        tabIndex={0}
        title={`${title}\n${hostOf(url)}`}
        draggable
        onDragStart={(event) => event.dataTransfer.setData('text/x-tab', tab.id)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          placeTab(event.dataTransfer.getData('text/x-tab'), tab.id);
        }}
        onClick={() => showTab(tab.id)}
        onAuxClick={(event) => event.button === 1 && closeWithUndo(tab)}
        onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && showTab(tab.id)}
        className={cn(
          'flex h-full cursor-default items-center gap-2 overflow-hidden pr-1.5 pl-3 text-xs select-none',
          active
            ? 'rounded-t-[10px] bg-white text-[#1f1f1f] dark:bg-[#35363f] dark:text-[#e3e3e3]'
            : 'mb-1 h-[30px]! rounded-lg text-[#444746] hover:bg-white/45 dark:text-[#c4c7c5] dark:hover:bg-white/8'
        )}
      >
        {busy ? (
          <span className='size-4 shrink-0 animate-spin rounded-full border-2 border-[#0b57d0] border-t-transparent dark:border-[#a8c7fa] dark:border-t-transparent' />
        ) : tab.incognito && internalPage(url) ? (
          <Incognito size={16} />
        ) : (
          <Favicon url={url} icon={icon} size={16} />
        )}
        <span className='min-w-0 flex-1 truncate'>{title}</span>
        <button
          aria-label={`Close ${title}`}
          onClick={(event) => {
            event.stopPropagation();
            closeWithUndo(tab);
          }}
          className={cn(
            'grid size-5 shrink-0 place-items-center rounded-full hover:bg-black/10 dark:hover:bg-white/15',
            !active && 'opacity-0 group-hover/tab:opacity-100 focus:opacity-100'
          )}
        >
          <Icon name='close' size={15} />
        </button>
      </div>
    </HoldMenu>
  );
}

function TabSearch(): React.JSX.Element {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const [text, setText] = useState('');
  const state = tabs.use((s) => s);
  const match = (tab: Tab): boolean =>
    `${tabTitle(tab)} ${currentEntry(tab).url}`.toLowerCase().includes(text.toLowerCase());
  const close = (): void => {
    setAnchor(null);
    setText('');
  };
  const row = (tab: Tab, onPick: () => void): React.JSX.Element => (
    <button
      key={tab.id}
      onClick={() => {
        close();
        onPick();
      }}
      className='flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-black/6 dark:hover:bg-white/8'
    >
      <Favicon url={currentEntry(tab).url} icon={currentEntry(tab).icon} size={16} />
      <span className='min-w-0'>
        <span className='block truncate text-[13px]'>{tabTitle(tab)}</span>
        <span className='block truncate text-xs text-[#5f6368] dark:text-[#9aa0a6]'>
          {hostOf(currentEntry(tab).url) || 'Chrome'}
        </span>
      </span>
    </button>
  );
  const open = visibleTabs(state).filter(match);
  const closed = state.incognito ? [] : state.closed.filter(match).slice(0, 8);
  return (
    <>
      <button
        aria-label='Search tabs'
        className='mr-1 grid size-7 shrink-0 place-items-center rounded-lg bg-white/50 hover:bg-white/80 dark:bg-white/8 dark:hover:bg-white/15'
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <Icon name='keyboard_arrow_down' size={18} />
      </button>
      <Popover
        open={!!anchor}
        anchor={anchor}
        onClose={close}
        label='Search tabs'
        className='w-80 rounded-xl bg-white p-2 font-google text-[#1f1f1f] shadow-[0_6px_24px_rgb(0_0_0/0.28)] dark:bg-[#282a2d] dark:text-[#e3e3e3]'
      >
        <label className='flex h-10 items-center gap-2 px-2'>
          <Icon name='search' size={18} />
          <input
            autoFocus
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder='Search tabs'
            className='min-w-0 flex-1 bg-transparent text-sm outline-none'
          />
        </label>
        <div className='max-h-96 overflow-y-auto'>
          <p className='px-3 pt-2 pb-1 text-xs font-medium text-[#5f6368] dark:text-[#9aa0a6]'>Open tabs</p>
          {open.map((tab) => row(tab, () => showTab(tab.id)))}
          {!open.length && <p className='px-3 py-2 text-[13px]'>No open tab matches.</p>}
          {closed.length > 0 && (
            <p className='px-3 pt-3 pb-1 text-xs font-medium text-[#5f6368] dark:text-[#9aa0a6]'>
              Recently closed
            </p>
          )}
          {closed.map((tab) => row(tab, () => reopenTab(tab.id)))}
        </div>
      </Popover>
    </>
  );
}

function Strip({ incognito }: { incognito: boolean }): React.JSX.Element {
  const state = tabs.use((s) => s);
  const [naming, setNaming] = useState<string | null>(null);
  const active = incognito ? state.incognitoId : state.activeId;
  const shown = visibleTabs(state);
  return (
    <div className='flex h-10 shrink-0 items-end bg-[#d3e3fd] pr-2 pl-2 font-google text-[#1f1f1f] dark:bg-[#191c22] dark:text-[#e3e3e3]'>
      <span className='flex h-full items-center'>
        <TabSearch />
      </span>
      <div role='tablist' aria-label='Tabs' className='flex h-full min-w-0 items-end gap-0.5'>
        {shown.map((tab, i) => {
          const about =
            tab.groupId && tab.groupId !== shown[i - 1]?.groupId ? state.groups[tab.groupId] : undefined;
          return (
            <span key={tab.id} className='contents'>
              {about && (
                <button
                  onClick={() => setNaming(about.id)}
                  aria-label={`Tab group ${about.name}`}
                  className='mb-2 h-5 max-w-32 min-w-4 shrink-0 truncate rounded-md px-1.5 text-[11px] font-medium text-white dark:text-[#202124]'
                  style={{ background: GROUP_COLOURS[about.colour][os.get().theme === 'dark' ? 1 : 0] }}
                >
                  {about.name}
                </button>
              )}
              <StripTab tab={tab} active={tab.id === active} />
            </span>
          );
        })}
      </div>
      <span className='flex h-full items-center'>
        <button
          aria-label='New tab'
          className='ml-1 grid size-7 shrink-0 place-items-center rounded-full hover:bg-black/8 dark:hover:bg-white/10'
          onClick={() => void openTab(undefined, { incognito })}
        >
          <Icon name='add' size={18} />
        </button>
      </span>
      <span className='flex-1' />
      {(incognito || visibleTabs(state, true).length > 0) && (
        <button
          className='mb-1 flex h-8 items-center gap-2 rounded-full px-3 text-xs font-medium hover:bg-black/8 dark:hover:bg-white/10'
          onClick={() => tabs.set((s) => void (s.incognito = !s.incognito))}
        >
          {!incognito && <Incognito size={18} />}
          {incognito ? 'Back to your tabs' : `${visibleTabs(state, true).length} in Incognito`}
        </button>
      )}
      <GroupDialog group={naming ? (state.groups[naming] ?? null) : null} onClose={() => setNaming(null)} />
    </div>
  );
}

function Bar({ tab }: { tab: Tab }): React.JSX.Element | null {
  const { bookmarks, shown } = library.use((s) => ({ bookmarks: s.bookmarks, shown: s.bookmarksBar }));
  const [editing, setEditing] = useState<Bookmark | null>(null);
  if (!shown) return null;
  const mine = bookmarks.filter(({ folder }) => folder === BAR);
  return (
    <div
      role='toolbar'
      aria-label='Bookmarks bar'
      className='flex h-9 shrink-0 items-center overflow-hidden border-b border-black/8 bg-white px-2 font-google text-xs text-[#1f1f1f] dark:border-white/10 dark:bg-[#35363f] dark:text-[#e3e3e3]'
    >
      {mine.length ? (
        mine.map((bookmark) => (
          <HoldMenu
            key={bookmark.id}
            label={bookmark.title}
            items={[
              { label: 'Open in new tab', onSelect: () => void openTab(bookmark.url, { background: true }) },
              { label: 'Edit...', onSelect: () => setEditing(bookmark) },
              { label: 'Delete', onSelect: () => removeBookmark(bookmark.id) }
            ]}
          >
            <button
              onClick={() => open(tab.id, bookmark.url)}
              className='flex h-7 max-w-44 items-center gap-2 rounded-full px-2.5 hover:bg-black/6 dark:hover:bg-white/10'
            >
              <Favicon url={bookmark.url} size={16} />
              <span className='truncate'>{bookmark.title}</span>
            </button>
          </HoldMenu>
        ))
      ) : (
        <span className='px-2 text-[#5f6368] dark:text-[#9aa0a6]'>
          For quick access, place your bookmarks here: press the star in the address bar.
        </span>
      )}
      <span className='flex-1' />
      <button
        onClick={() => open(tab.id, 'chrome://bookmarks')}
        className='flex h-7 shrink-0 items-center gap-2 rounded-full px-2.5 hover:bg-black/6 dark:hover:bg-white/10'
      >
        <Icon name='folder' size={16} /> All Bookmarks
      </button>
      <BookmarkDialog bookmark={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

/** Chrome in a wide window. */
export function DesktopChrome({ tab, children }: { tab: Tab; children: ReactNode }): React.JSX.Element {
  const { url } = currentEntry(tab);
  const page = usePage(tab.id);
  const inside = internalPage(url);
  const account = useAccount('google');
  const { mark, home } = library.use((s) => ({ mark: isBookmarked(url, s.bookmarks), home: s.homeButton }));
  const [finding, setFinding] = useState<string | null>(null);
  const [info, setInfo] = useState<Element | null>(null);
  const [talk, setTalk] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const field = useRef<{ focus: () => void; blur: () => void }>(null);
  const root = useRef<HTMLDivElement>(null);
  const offer = useLanguageOffer(tab);
  useEffect(() => offerAddressBar(() => field.current?.focus()), []);

  useEffect(
    () =>
      onBack(
        () =>
          os.get().front === 'chrome' &&
          !document.querySelector('[data-window="chrome"] [data-overlay-root] > *') &&
          goBack()
      ),
    []
  );
  const isNew = inside === 'newtab';
  useEffect(() => {
    if (isNew) field.current?.focus();
    else field.current?.blur();
  }, [tab.id, isNew, url]);

  useEffect(() => {
    const keys = (event: KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey || !root.current?.offsetParent) return;
      const run = {
        KeyT: () => void openTab(undefined, { incognito: tab.incognito }),
        KeyW: () => closeWithUndo(tab),
        KeyL: () => field.current?.focus(),
        KeyF: () => !inside && setFinding(tab.id),
        KeyR: () => reload(tab.id),
        ArrowLeft: () => void move(tab.id, -1),
        ArrowRight: () => void move(tab.id, 1)
      }[event.code];
      if (!run) return;
      event.preventDefault();
      run();
    };
    document.addEventListener('keydown', keys);
    return () => document.removeEventListener('keydown', keys);
  }, [tab, inside]);

  const connection = connectionOf(page.kind, url);
  const { host, rest } = shownAddress(url);
  const query = queryOf(url);
  const app = inside ? undefined : installedAppFor(url);
  const translating = asked === url || (!page.reader && !!offer && dismissed !== url);

  return (
    <div ref={root} className={cn('relative flex h-full flex-col overflow-hidden', tab.incognito && 'dark')}>
      <Strip incognito={!!tab.incognito} />
      <div className='relative flex h-12 shrink-0 items-center gap-0.5 bg-white px-2 font-google text-[#474747] dark:bg-[#35363f] dark:text-[#c7c7c7]'>
        <button
          aria-label='Back'
          title='Back'
          className={TOOL}
          disabled={tab.index === 0}
          onClick={() => void move(tab.id, -1)}
        >
          <Icon name='arrow_back' size={20} />
        </button>
        <button
          aria-label='Forward'
          title='Forward'
          className={TOOL}
          disabled={tab.index >= tab.entries.length - 1}
          onClick={() => void move(tab.id, 1)}
        >
          <Icon name='arrow_forward' size={20} />
        </button>
        <button aria-label='Reload' title='Reload' className={TOOL} onClick={() => reload(tab.id)}>
          <Icon name='refresh' size={20} />
        </button>
        {home && (
          <button aria-label='Home' title='Home' className={TOOL} onClick={() => open(tab.id, NEW_TAB)}>
            <Icon name='home' size={20} />
          </button>
        )}
        <OmniboxField
          inputRef={field}
          value={isNew ? '' : (query ?? url)}
          placeholder='Search Google or type a URL'
          incognito={tab.incognito}
          autofill
          onGo={(text) => enter(tab.id, text)}
          onOpen={(to) => open(tab.id, to)}
          className='mx-1.5 h-[34px] min-w-0 flex-1 rounded-full bg-[#edf2fa] pr-1 pl-1 has-[input:focus]:bg-white has-[input:focus]:ring-2 has-[input:focus]:ring-[#0b57d0] data-[open=true]:rounded-b-none data-[open=true]:shadow-[0_2px_8px_rgb(0_0_0/0.2)] data-[open=true]:ring-0 dark:bg-[#1f1f27] dark:has-[input:focus]:bg-[#1f1f27] dark:has-[input:focus]:ring-[#a8c7fa]'
          inputClassName='pl-2 text-[14px] text-[#1f1f1f] dark:text-[#e3e3e3]'
          display={
            query ?? (
              <>
                {host}
                <span className='text-[#5f6368] dark:text-[#9aa0a6]'>{rest}</span>
              </>
            )
          }
          leading={
            inside === 'newtab' ? (
              <span className='grid size-7 place-items-center'>
                <Favicon url='https://www.google.com/' size={16} />
              </span>
            ) : (
              <button
                aria-label={`Page info: ${connection.title}`}
                title={connection.title}
                onClick={(event) => setInfo(event.currentTarget)}
                className='grid size-7 shrink-0 place-items-center rounded-full bg-white hover:bg-black/6 dark:bg-[#35363f] dark:hover:bg-white/10'
              >
                <Icon name={connection.icon} size={16} />
              </button>
            )
          }
          trailing={
            !inside && (
              <>
                {app && (
                  <button
                    aria-label={`Open in ${app.name}`}
                    title={`Open in ${app.name}`}
                    className='grid size-7 place-items-center rounded-full hover:bg-black/8 dark:hover:bg-white/10'
                    onClick={() => openInApp(url)}
                  >
                    <Icon name='open_in_new' size={17} />
                  </button>
                )}
                {page.kind === 'external' && (
                  <button
                    aria-label='Translate'
                    title='Translate this page'
                    className='grid size-7 place-items-center rounded-full hover:bg-black/8 dark:hover:bg-white/10'
                    onClick={() => setAsked(url)}
                  >
                    <Icon name='translate' size={17} />
                  </button>
                )}
                <button
                  aria-label={mark ? 'Remove bookmark' : 'Bookmark this tab'}
                  title='Bookmark this tab'
                  className='grid size-7 place-items-center rounded-full hover:bg-black/8 dark:hover:bg-white/10'
                  onClick={() => toggleBookmark(tab, BAR)}
                >
                  <Icon
                    name={mark ? 'star_fill' : 'star'}
                    size={18}
                    className={cn(mark && 'text-[#0b57d0] dark:text-[#a8c7fa]')}
                  />
                </button>
              </>
            )
          }
        />
        {(page.kind === 'external' || page.kind === 'deployment') && (
          <button
            aria-label='Download page'
            title='Download page'
            className={TOOL}
            onClick={() => void savePage(tab)}
          >
            <Icon name='download' size={20} />
          </button>
        )}
        {!inside && (
          <button aria-label='Share' title='Share' className={TOOL} onClick={() => sharePage(tab)}>
            <Icon name='share' size={19} />
          </button>
        )}
        {tab.incognito ? (
          <span className='mx-1 flex h-8 items-center gap-2 rounded-full bg-white/10 px-3 text-xs'>
            <Incognito size={18} /> Incognito
          </span>
        ) : (
          <button
            aria-label='You'
            title={account?.displayName ?? 'Sign in'}
            className='mx-1 rounded-full'
            onClick={() =>
              open(tab.id, account ? 'https://myaccount.google.com/' : 'https://accounts.google.com/')
            }
          >
            <Avatar src={account?.avatarUrl} name={account?.displayName ?? '?'} size={26} />
          </button>
        )}
        <MainMenu
          tab={tab}
          wide
          onFind={() => setFinding(tab.id)}
          onInfo={() => undefined}
          onTranslate={() => setAsked(url)}
          onTalk={() => setTalk(true)}
          trigger={
            <button aria-label='Customize and control Chrome' className={TOOL}>
              <Icon name='more_vert' size={20} />
            </button>
          }
        />
        <LoadingBar key={`${url}${page.turn}`} loading={page.loading && !inside} className='-bottom-px' />
      </div>
      <Bar tab={tab} />
      <main className='relative min-h-0 flex-1'>
        {children}
        {finding === tab.id && <FindBar tabId={tab.id} wide onClose={() => setFinding(null)} />}
      </main>
      {translating && (
        <TranslateBar
          tab={tab}
          from={offer}
          onClose={() => {
            setAsked(null);
            setDismissed(url);
          }}
        />
      )}
      <Dialog
        open={talk}
        onClose={() => setTalk(false)}
        label='What people say about this page'
        className='w-[440px] rounded-2xl bg-white pt-4 pb-4 dark:bg-[#282a2d]'
      >
        <PageTalk tab={tab} onClose={() => setTalk(false)} />
      </Dialog>
      <Popover
        open={!!info}
        anchor={info}
        onClose={() => setInfo(null)}
        label='Page info'
        className='w-[336px] rounded-2xl bg-white shadow-[0_6px_24px_rgb(0_0_0/0.28)] dark:bg-[#282a2d]'
      >
        <PageInfo
          tab={tab}
          onClose={() => setInfo(null)}
          onForget={() => {
            setInfo(null);
            open(tab.id, 'chrome://history');
          }}
        />
      </Popover>
    </div>
  );
}
