import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { bus } from '@/kernel/bus';
import { onBack, os } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { useSwipe } from '@/ui/gestures';
import { hostOf, internalPage, NEW_TAB, queryOf, shownAddress } from '../../engine/address';
import { currentEntry, library, openTab, showTab, tabs, visibleTabs } from '../../engine/browser';
import { Icon, Incognito } from '../icon';
import { copyLink, enter, goBack, installedAppFor, open, openInApp } from './actions';
import { FindBar } from './find-bar';
import { LoadingBar } from './loading-bar';
import { MainMenu } from './main-menu';
import { useOmnibox } from './omnibox';
import { connectionOf, PageInfo } from './page-info';
import { PageTalk } from './page-talk';
import { photographTabs } from './page-picture';
import { offerAddressBar, usePage } from './page-state';
import { SuggestionList } from './suggestion-list';
import { Count, TabGrid } from './tab-grid';
import { TranslateBar } from './translate-bar';
import { useLanguageOffer } from './use-language-offer';
import { Favicon } from './favicon';
import type { ReactNode } from 'react';
import type { Tab } from '../../engine/browser';

const ROUND = 'grid size-11 shrink-0 place-items-center rounded-full';

/** The full-screen list behind the address bar while somebody types. */
function Typing({ tab, onClose }: { tab: Tab; onClose: () => void }): React.JSX.Element {
  const { url } = currentEntry(tab);
  const start = queryOf(url) ?? (internalPage(url) === 'newtab' ? '' : url);
  const box = useOmnibox({
    value: start,
    incognito: tab.incognito,
    autofill: true,
    onGo: (text) => {
      enter(tab.id, text);
      onClose();
    },
    onOpen: (to) => {
      open(tab.id, to);
      onClose();
    },
    onLeave: onClose
  });
  const { field, typed } = box;
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [field]);
  const { recent } = library.use((s) => ({ recent: s.history }));
  const searches = [...new Set(recent.slice(0, 200).flatMap((v) => queryOf(v.url) ?? []))].slice(0, 6);
  const page = internalPage(url) === null;
  return (
    <div
      className={cn(
        'absolute inset-0 z-20 flex flex-col font-google',
        tab.incognito
          ? 'dark bg-[#202124] text-[#e8eaed]'
          : 'bg-white text-[#1f1f1f] dark:bg-[#1f1f1f] dark:text-[#e3e3e3]'
      )}
    >
      <div className='flex h-14 shrink-0 items-center gap-1 px-2'>
        <button aria-label='Back' className={ROUND} onClick={onClose}>
          <Icon name='arrow_back' />
        </button>
        <span className='flex h-11 min-w-0 flex-1 items-center rounded-full bg-[#eef1f8] pl-4 dark:bg-[#35363a]'>
          <input
            {...box.props}
            placeholder='Search Google or type URL'
            aria-label='Search Google or type URL'
            className='min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[#5f6368] dark:placeholder:text-[#9aa0a6]'
          />
          {(typed ?? start) && (
            <button
              aria-label='Clear'
              className={ROUND}
              onClick={() => {
                box.change('');
                field.current?.focus();
              }}
            >
              <Icon name='close' size={20} />
            </button>
          )}
        </span>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        {typed ? (
          <SuggestionList
            id={box.listId}
            items={box.items}
            typed={typed}
            active={box.active}
            onPick={box.pick}
            onRefine={(text) => {
              box.change(`${text} `);
              field.current?.focus();
            }}
          />
        ) : (
          <>
            {page && (
              <div className='flex items-center gap-4 border-b border-black/8 py-3 pr-2 pl-5 dark:border-white/10'>
                <Favicon url={url} icon={currentEntry(tab).icon} size={20} />
                <span className='min-w-0 flex-1'>
                  <span className='block truncate text-[15px]'>{currentEntry(tab).title ?? hostOf(url)}</span>
                  <span className='block truncate text-[13px] text-[#0b57d0] dark:text-[#a8c7fa]'>
                    {url.replace(/^https?:\/\/(www\.)?/, '')}
                  </span>
                </span>
                <button aria-label='Copy link' className={ROUND} onClick={() => void copyLink(url)}>
                  <Icon name='content_copy' size={20} />
                </button>
                <button aria-label='Edit address' className={ROUND} onClick={() => box.change(url)}>
                  <Icon name='edit' size={20} />
                </button>
              </div>
            )}
            {!tab.incognito &&
              searches.map((query) => (
                <button
                  key={query}
                  className='flex min-h-13 w-full items-center gap-4 px-5 text-left'
                  onClick={() => {
                    enter(tab.id, query);
                    onClose();
                  }}
                >
                  <Icon name='history' size={20} className='text-[#5f6368] dark:text-[#9aa0a6]' />
                  <span className='min-w-0 flex-1 truncate'>{query}</span>
                </button>
              ))}
          </>
        )}
      </div>
    </div>
  );
}

/** Chrome as it is on an Android phone. */
export function PhoneChrome({ tab, children }: { tab: Tab; children: ReactNode }): React.JSX.Element {
  const { url } = currentEntry(tab);
  const page = usePage(tab.id);
  const inside = internalPage(url);
  const [typing, setTyping] = useState(false);
  const [switching, setSwitching] = useState(false);
  const openSwitcher = (): void => {
    const all = tabs.get().tabs;
    photographTabs((id) => {
      const one = all.find((other) => other.id === id);
      return one && currentEntry(one).url;
    });
    setSwitching(true);
  };
  const [finding, setFinding] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const [talk, setTalk] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const { home } = library.use((s) => ({ home: s.homeButton }));
  const { count } = tabs.use((s) => ({ count: visibleTabs(s).length }));
  const offer = useLanguageOffer(tab);
  useEffect(() => offerAddressBar(() => setTyping(true)), []);
  // A link from another app: nothing may lie over the page it leads to.
  useEffect(
    () =>
      bus.on('os.openUrl', () => {
        setTyping(false);
        setSwitching(false);
        setFinding(null);
      }),
    []
  );
  const layers = useRef({ typing, switching, finding });
  useEffect(() => void (layers.current = { typing, switching, finding }));

  useEffect(
    () =>
      onBack(() => {
        if (os.get().front !== 'chrome') return false;
        if (document.querySelector('[data-window="chrome"] [data-overlay-root] > *')) return false;
        const open = layers.current;
        if (open.typing) setTyping(false);
        else if (open.switching) setSwitching(false);
        else if (open.finding) setFinding(null);
        else return goBack();
        return true;
      }),
    []
  );

  const neighbour = (step: number): void => {
    const side = visibleTabs(tabs.get());
    const next = side[side.findIndex(({ id }) => id === tab.id) + step];
    if (next) showTab(next.id);
  };
  const swipe = useSwipe({
    onLeft: () => neighbour(1),
    onRight: () => neighbour(-1),
    onDown: () => openSwitcher()
  });

  const { host, rest } = shownAddress(url);
  const query = queryOf(url);
  const connection = connectionOf(page.kind, url);
  const app = inside ? undefined : installedAppFor(url);
  const incognito = tab.incognito;
  const actions = {
    onFind: () => setFinding(tab.id),
    onInfo: () => setInfo(true),
    onTranslate: () => setAsked(url),
    onTalk: () => setTalk(true)
  };
  const translating = asked === url || (!page.reader && !!offer && dismissed !== url);

  return (
    <div className={cn('relative flex h-full flex-col overflow-hidden', incognito && 'dark')}>
      <header
        {...swipe}
        className={cn(
          'relative flex h-14 shrink-0 items-center px-1.5 font-google',
          incognito
            ? 'bg-[#35363a] text-[#e8eaed]'
            : inside === 'newtab'
              ? 'bg-white text-[#444746] dark:bg-[#1f1f1f] dark:text-[#c4c7c5]'
              : 'bg-[#f3f6fc] text-[#444746] dark:bg-[#282a2d] dark:text-[#c4c7c5]'
        )}
      >
        {home && inside !== 'newtab' && (
          <button aria-label='Home' className={ROUND} onClick={() => open(tab.id, NEW_TAB)}>
            <Icon name='home' />
          </button>
        )}
        {inside === 'newtab' ? (
          <span className='flex-1 pl-3'>{incognito && <Incognito size={24} />}</span>
        ) : (
          <span
            className={cn(
              'flex h-10 min-w-0 flex-1 items-center rounded-full bg-white dark:bg-[#1f1f1f]',
              !home && 'ml-1.5'
            )}
          >
            <button
              aria-label={`Page info: ${connection.title}`}
              onClick={() => setInfo(true)}
              className='grid size-10 shrink-0 place-items-center'
              disabled={!!inside}
            >
              {query ? <Favicon url={url} size={18} /> : <Icon name={connection.icon} size={19} />}
            </button>
            <button
              aria-label='Address and search bar'
              onClick={() => setTyping(true)}
              className='h-full min-w-0 flex-1 truncate pr-3 text-left text-[15px] text-[#1f1f1f] dark:text-[#e3e3e3]'
            >
              {query ?? host}
              {!query && <span className='text-[#5f6368] dark:text-[#9aa0a6]'>{rest}</span>}
            </button>
          </span>
        )}
        <button aria-label='New tab' className={ROUND} onClick={() => void openTab(undefined, { incognito })}>
          <Icon name='add' />
        </button>
        <button
          aria-label={`Switch tabs, ${count} open`}
          className={cn(ROUND, 'w-10')}
          onClick={() => openSwitcher()}
        >
          <Count n={count} />
        </button>
        <MainMenu
          tab={tab}
          wide={false}
          {...actions}
          trigger={
            <button aria-label='More options' className={cn(ROUND, 'w-10')}>
              <Icon name='more_vert' />
            </button>
          }
        />
        <LoadingBar key={`${url}${page.turn}`} loading={page.loading && !inside} className='-bottom-px' />
      </header>
      {finding === tab.id && <FindBar tabId={tab.id} wide={false} onClose={() => setFinding(null)} />}
      <main className='relative min-h-0 flex-1'>{children}</main>
      {app && dismissed !== app.id && !translating && page.kind === 'site' && (
        <div className='flex h-13 shrink-0 items-center gap-3 border-t border-black/8 bg-white pr-1 pl-4 font-google text-sm text-[#1f1f1f] dark:border-white/10 dark:bg-[#282a2d] dark:text-[#e3e3e3]'>
          <Favicon url={url} size={22} />
          <span className='flex-1 truncate'>Open in the {app.name} app</span>
          <button
            className='h-10 rounded-full px-4 font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
            onClick={() => openInApp(url)}
          >
            Open
          </button>
          <button aria-label='Not now' className={ROUND} onClick={() => setDismissed(app.id)}>
            <Icon name='close' size={20} />
          </button>
        </div>
      )}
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
      {typing && <Typing key={tab.id} tab={tab} onClose={() => setTyping(false)} />}
      {switching && <TabGrid onClose={() => setSwitching(false)} />}
      <Dialog
        open={talk}
        onClose={() => setTalk(false)}
        label='What people say about this page'
        placement='sheet'
        className='w-full rounded-t-[28px] bg-white pt-3 pb-4 dark:bg-[#282a2d]'
      >
        <PageTalk tab={tab} onClose={() => setTalk(false)} />
      </Dialog>
      <Dialog
        open={info}
        onClose={() => setInfo(false)}
        label='Page info'
        placement='sheet'
        className='w-full rounded-t-[28px] bg-white pt-3 pb-4 dark:bg-[#282a2d]'
      >
        <PageInfo
          tab={tab}
          onClose={() => setInfo(false)}
          onForget={() => {
            setInfo(false);
            open(tab.id, 'chrome://history');
          }}
        />
      </Dialog>
    </div>
  );
}
