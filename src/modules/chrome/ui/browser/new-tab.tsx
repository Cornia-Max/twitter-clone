import { useMemo, useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { os, toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { Dialog } from '@/ui/dialog';
import { parseInput } from '../../engine/address';
import { library, mostVisited, openTab } from '../../engine/browser';
import { GoogleLogo } from '../google-logo';
import { GoogleLens, GoogleMic, Icon, Incognito } from '../icon';
import { AppsMenu } from '../search/apps-menu';
import { canListen, enter, listen, open, searchWithPicture } from './actions';
import { Discover } from './discover';
import { Favicon } from './favicon';
import { typeAddress } from './page-state';
import { HoldMenu } from './hold-menu';
import { OmniboxField } from './omnibox';
import type { Tab } from '../../engine/browser';

interface Tile {
  url: string;
  title: string;
  pinned?: boolean;
}

const DEFAULTS: Tile[] = [
  { url: 'https://www.youtube.com/', title: 'YouTube' },
  { url: 'https://mail.google.com/', title: 'Gmail' },
  { url: 'https://news.google.com/', title: 'News' },
  { url: 'https://x.com/', title: 'X' },
  { url: 'https://huggingface.co/', title: 'Hugging Face' },
  { url: 'https://github.com/', title: 'GitHub' },
  { url: 'https://news.ycombinator.com/', title: 'Hacker News' },
  { url: 'https://en.wikipedia.org/', title: 'Wikipedia' }
];

function useTiles(limit: number): Tile[] {
  const { history, pinned, hidden } = library.use((s) => ({
    history: s.history,
    pinned: s.pinned,
    hidden: s.hiddenTiles
  }));
  return useMemo(() => {
    const key = (url: string): string => new URL(url).hostname.replace(/^www\./, '');
    const visited = mostVisited(history, clock.now(), hidden).map(({ url, title }): Tile => {
      const known = DEFAULTS.find((tile) => key(tile.url) === key(url));
      const name = key(url).split('.').slice(-2, -1)[0] ?? title;
      return { url, title: known?.title ?? name[0].toUpperCase() + name.slice(1) };
    });
    const seen = new Set<string>();
    return [...pinned.map((tile) => ({ ...tile, pinned: true })), ...visited, ...DEFAULTS]
      .filter((tile) => {
        const id = tile.pinned ? tile.url : key(tile.url);
        if (seen.has(id) || (!tile.pinned && hidden.includes(id))) return false;
        seen.add(id);
        return true;
      })
      .slice(0, limit);
  }, [history, pinned, hidden, limit]);
}

function hide(tile: Tile): void {
  const host = new URL(tile.url).hostname.replace(/^www\./, '');
  const before = library.get();
  library.set((s) => {
    if (tile.pinned) s.pinned = s.pinned.filter(({ url }) => url !== tile.url);
    else s.hiddenTiles.push(host);
  });
  toast('Shortcut removed', {
    label: 'Undo',
    run: () =>
      library.set((s) => {
        s.pinned = before.pinned;
        s.hiddenTiles = before.hiddenTiles;
      })
  });
}

function TileDialog({
  tile,
  onClose
}: {
  tile: Tile | 'new' | null;
  onClose: () => void;
}): React.JSX.Element {
  const field =
    'mt-1 h-12 w-full rounded-lg border border-[#747775] bg-transparent px-3.5 text-base outline-none focus:border-2 focus:border-[#0b57d0] dark:focus:border-[#a8c7fa]';
  const save = (form: FormData): void => {
    const intent = parseInput(String(form.get('url') ?? ''));
    if (intent?.kind !== 'url') return toast('Type a valid address');
    const title = String(form.get('title') ?? '').trim() || new URL(intent.url).hostname;
    library.set((s) => {
      const old = s.pinned.find(({ url }) => tile !== 'new' && url === tile?.url);
      if (old) Object.assign(old, { title, url: intent.url });
      else if (!s.pinned.some(({ url }) => url === intent.url)) s.pinned.push({ title, url: intent.url });
    });
    onClose();
  };
  return (
    <Dialog
      open={!!tile}
      onClose={onClose}
      label='Shortcut'
      className='w-full max-w-sm rounded-[28px] bg-white p-6 font-google text-[#1f1f1f] dark:bg-[#282a2d] dark:text-[#e3e3e3]'
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save(new FormData(event.currentTarget));
        }}
      >
        <h2 className='text-xl'>{tile === 'new' ? 'Add shortcut' : 'Edit shortcut'}</h2>
        <label className='mt-5 block text-sm'>
          Name
          <input name='title' className={field} defaultValue={tile && tile !== 'new' ? tile.title : ''} />
        </label>
        <label className='mt-4 block text-sm'>
          URL
          <input
            name='url'
            className={field}
            defaultValue={tile && tile !== 'new' ? tile.url : ''}
            required
            inputMode='url'
            autoCapitalize='off'
          />
        </label>
        <div className='mt-6 flex justify-end gap-2 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'>
          <button type='button' className='h-10 rounded-full px-4' onClick={onClose}>
            Cancel
          </button>
          <button className='h-10 rounded-full bg-[#0b57d0] px-5 text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]'>
            Done
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Tiles({ wide, onOpen }: { wide: boolean; onOpen: (url: string) => void }): React.JSX.Element {
  const tiles = useTiles(wide ? 9 : 8);
  const [editing, setEditing] = useState<Tile | 'new' | null>(null);
  return (
    <>
      <ul
        className={cn(wide ? 'flex max-w-[620px] flex-wrap justify-center' : 'grid grid-cols-4 gap-y-3')}
        aria-label='Shortcuts'
      >
        {tiles.map((tile) => (
          <li key={tile.url} className={cn(wide && 'w-28')}>
            <HoldMenu
              label={tile.title}
              items={[
                { label: 'Open in new tab', onSelect: () => void openTab(tile.url, { background: true }) },
                {
                  label: 'Open in Incognito tab',
                  onSelect: () => void openTab(tile.url, { incognito: true })
                },
                'divider',
                tile.pinned && { label: 'Edit shortcut', onSelect: () => setEditing(tile) },
                { label: 'Remove', onSelect: () => hide(tile) }
              ]}
            >
              <button
                onClick={() => onOpen(tile.url)}
                className={cn(
                  'group flex w-full flex-col items-center rounded-xl text-[#1f1f1f] dark:text-[#e3e3e3]',
                  wide && 'px-1 pt-4 pb-3 hover:bg-black/4 dark:hover:bg-white/8'
                )}
              >
                <span className='grid size-12 place-items-center rounded-full bg-[#edf1fa] dark:bg-[#35363a]'>
                  <Favicon url={tile.url} size={24} />
                </span>
                <span className='mt-2 w-full truncate px-1 text-center text-xs'>{tile.title}</span>
              </button>
            </HoldMenu>
          </li>
        ))}
        {wide && (
          <li className='w-28'>
            <button
              onClick={() => setEditing('new')}
              className='flex w-full flex-col items-center rounded-xl px-1 pt-4 pb-3 text-[#1f1f1f] hover:bg-black/4 dark:text-[#e3e3e3] dark:hover:bg-white/8'
            >
              <span className='grid size-12 place-items-center rounded-full bg-[#edf1fa] dark:bg-[#35363a]'>
                <Icon name='add' size={24} />
              </span>
              <span className='mt-2 text-xs'>Add shortcut</span>
            </button>
          </li>
        )}
      </ul>
      <TileDialog tile={editing} onClose={() => setEditing(null)} />
    </>
  );
}

const Tools = ({ tab }: { tab: Tab }): React.JSX.Element => (
  <span className='flex shrink-0 items-center'>
    {canListen() && (
      <button
        aria-label='Search by voice'
        className='grid size-11 place-items-center'
        onClick={() => listen((text) => enter(tab.id, text))}
      >
        <GoogleMic size={22} />
      </button>
    )}
    <button
      aria-label='Search with your camera or photos'
      className='grid size-11 place-items-center'
      onClick={() => void searchWithPicture(tab.id)}
    >
      <GoogleLens size={22} />
    </button>
  </span>
);

/** The new tab page. On a phone the search pill hands over to the address bar, as it does in the real one. */
export function NewTab({ tab, wide }: { tab: Tab; wide: boolean }): React.JSX.Element {
  const account = useAccount('google');
  const { theme } = os.use((s) => ({ theme: s.theme }));
  const go = (url: string): void => open(tab.id, url);
  const logo = theme === 'dark' ? '#e3e3e3' : undefined;

  if (!wide)
    return (
      <div className='h-full overflow-y-auto bg-white px-4 font-google dark:bg-[#1f1f1f]'>
        <div className='flex justify-center pt-6 pb-7'>
          <GoogleLogo width={176} colour={logo} />
        </div>
        <div className='flex h-[52px] items-center rounded-full bg-[#eef1f8] pr-1 pl-5 dark:bg-[#35363a]'>
          <button
            onClick={typeAddress}
            className='h-full flex-1 text-left text-base text-[#444746] dark:text-[#c4c7c5]'
          >
            Search Google or type URL
          </button>
          <Tools tab={tab} />
        </div>
        <div className='pt-5 pb-3'>
          <Tiles wide={false} onOpen={go} />
        </div>
        <Discover onOpen={go} />
      </div>
    );

  return (
    <div className='h-full overflow-y-auto bg-white font-google dark:bg-[#1f2023]'>
      <div className='flex h-15 items-center justify-end gap-1 px-5 text-[13px] text-[#1f1f1f] dark:text-[#e3e3e3]'>
        <button className='px-2 hover:underline' onClick={() => go('https://mail.google.com/')}>
          Gmail
        </button>
        <button className='px-2 hover:underline' onClick={() => go('https://www.google.com/imghp')}>
          Images
        </button>
        <AppsMenu onOpen={go} />
        <button
          aria-label='Google Account'
          className='ml-1 rounded-full'
          onClick={() => go(account ? 'https://myaccount.google.com/' : 'https://accounts.google.com/')}
        >
          <Avatar src={account?.avatarUrl} name={account?.displayName ?? 'Sign in'} size={32} />
        </button>
      </div>
      <div className='flex flex-col items-center px-6 pt-10'>
        <GoogleLogo width={272} colour={logo} />
        <OmniboxField
          value=''
          placeholder='Search Google or type a URL'
          onGo={(text) => enter(tab.id, text)}
          onOpen={go}
          className='mt-8 h-12 w-full max-w-[561px] rounded-full bg-white pl-4 text-base shadow-[0_1px_6px_rgb(32_33_36/0.28)] data-[open=true]:rounded-b-none dark:bg-[#35363a]'
          inputClassName='pl-3 text-base text-[#1f1f1f] dark:text-[#e3e3e3]'
          leading={<Icon name='search' size={20} className='text-[#5f6368] dark:text-[#9aa0a6]' />}
          trailing={<Tools tab={tab} />}
        />
        <div className='mt-7'>
          <Tiles wide onOpen={go} />
        </div>
        <div className='mt-8 w-full max-w-[1040px]'>
          <Discover onOpen={go} columns />
        </div>
      </div>
    </div>
  );
}

const LIST = 'mt-2 list-disc space-y-1 pl-5';

export function IncognitoTab({ tab, wide }: { tab: Tab; wide: boolean }): React.JSX.Element {
  const [block, setBlock] = useState(true);
  return (
    <div className='h-full overflow-y-auto bg-[#202124] font-google text-[#9aa0a6]'>
      <div className='mx-auto max-w-[640px] px-6 pt-10 pb-10 text-[15px] leading-6 @3xl:pt-16'>
        <span className='mx-auto grid size-[72px] place-items-center rounded-full bg-[#3c4043] text-[#e8eaed]'>
          <Incognito size={46} />
        </span>
        <h1 className='mt-6 text-2xl text-[#e8eaed] @3xl:text-center'>You’ve gone Incognito</h1>
        {!wide && (
          <button
            onClick={typeAddress}
            className='mt-5 h-[52px] w-full rounded-full bg-[#35363a] px-5 text-left text-base'
          >
            Search Google or type URL
          </button>
        )}
        <p className='mt-5'>
          Others who use this device won’t see your activity, so you can browse more privately. Downloads,
          bookmarks and reading list items will be saved.
        </p>
        <div className='mt-6 grid gap-6 @xl:grid-cols-2'>
          <div>
            <p>Chrome won’t save:</p>
            <ul className={LIST}>
              <li>Your browsing history</li>
              <li>Cookies and site data</li>
              <li>Information entered in forms</li>
            </ul>
          </div>
          <div>
            <p>Your activity might still be visible to:</p>
            <ul className={LIST}>
              <li>Websites you visit</li>
              <li>Your employer or school</li>
              <li>Your internet service provider</li>
            </ul>
          </div>
        </div>
        <button
          className='mt-5 text-[#8ab4f8] underline-offset-2 hover:underline'
          onClick={() => open(tab.id, 'https://support.google.com/chrome/answer/95464')}
        >
          Learn more
        </button>
        <button
          role='switch'
          aria-checked={block}
          onClick={() => setBlock(!block)}
          className='mt-6 flex w-full items-center gap-4 rounded-2xl bg-[#292a2d] p-4 text-left'
        >
          <span className='flex-1'>
            <span className='block text-[#e8eaed]'>Block third-party cookies</span>
            <span className='block text-sm'>
              When on, sites can’t use cookies that track you across the web. Features on some sites may
              break.
            </span>
          </span>
          <span
            className={cn(
              'flex h-6 w-10 shrink-0 items-center rounded-full px-1',
              block ? 'bg-[#8ab4f8]' : 'bg-[#5f6368]'
            )}
          >
            <span
              className={cn(
                'size-4 rounded-full bg-[#202124] transition-transform',
                block && 'translate-x-4'
              )}
            />
          </span>
        </button>
      </div>
    </div>
  );
}
