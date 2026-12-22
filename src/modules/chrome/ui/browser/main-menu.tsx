import cn from 'clsx';
import { openApp } from '@/os/api';
import { Menu, MenuItems } from '@/ui/menu';
import { internalPage } from '../../engine/address';
import {
  currentEntry,
  group,
  isBookmarked,
  library,
  move,
  openTab,
  patchTab,
  tabs,
  ungroup
} from '../../engine/browser';
import { Icon, Incognito } from '../icon';
import { installedAppFor, open, openInApp, savePage, sharePage, toggleBookmark } from './actions';
import { patchPage, reload, usePage } from './page-state';
import type { ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';
import type { IconName } from '../icon';
import type { Tab } from '../../engine/browser';

export interface MenuActions {
  onFind: () => void;
  onInfo: () => void;
  onTranslate: () => void;
  onTalk: () => void;
}

const icon = (name: IconName): React.JSX.Element => <Icon name={name} size={22} />;

export function menuEntries(
  tab: Tab,
  wide: boolean,
  page: ReturnType<typeof usePage>,
  actions: MenuActions
): MenuEntry[] {
  const { url } = currentEntry(tab);
  const inside = internalPage(url) !== null;
  const readable = page.kind === 'external';
  const app = inside ? undefined : installedAppFor(url);
  const go = (to: string): void => open(tab.id, to);
  const entries: MenuEntry[] = [
    {
      label: 'New tab',
      icon: icon('add'),
      hint: wide && 'Alt+T',
      onSelect: () => void openTab(undefined, { incognito: false })
    },
    {
      label: 'New Incognito tab',
      icon: <Incognito size={22} />,
      onSelect: () => void openTab(undefined, { incognito: true })
    },
    !tab.incognito &&
      (tab.groupId
        ? {
            label: 'Remove tab from group',
            icon: icon('tab_group'),
            onSelect: () => tabs.set((s) => ungroup(s, tab.id))
          }
        : {
            label: 'Add tab to new group',
            icon: icon('tab_group'),
            onSelect: () => tabs.set((s) => void group(s, [tab.id]))
          }),
    'divider',
    { label: 'History', icon: icon('history'), onSelect: () => go('chrome://history') },
    { label: 'Downloads', icon: icon('download_done'), onSelect: () => go('chrome://downloads') },
    { label: 'Bookmarks', icon: icon('bookmarks'), onSelect: () => go('chrome://bookmarks') },
    'divider',
    app && { label: `Open in ${app.name}`, icon: icon('open_in_new'), onSelect: () => openInApp(url) },
    !inside && {
      label: 'What people say about this page',
      icon: icon('forum'),
      onSelect: actions.onTalk
    },
    !inside && { label: 'Share...', icon: icon('share'), onSelect: () => sharePage(tab) },
    !inside && {
      label: 'Find in page',
      icon: icon('find_in_page'),
      hint: wide && 'Alt+F',
      onSelect: actions.onFind
    },
    readable && { label: 'Translate...', icon: icon('translate'), onSelect: actions.onTranslate },
    readable && {
      label: page.reader ? 'Hide Reading mode' : 'Show Reading mode',
      icon: icon('chrome_reader_mode'),
      onSelect: () => patchPage(tab.id, { reader: !page.reader, translateTo: undefined, blocked: undefined })
    },
    !inside && {
      label: wide ? 'Mobile site' : 'Desktop site',
      icon: icon(wide ? 'devices' : 'desktop_windows'),
      checked: !!tab.desktop,
      onSelect: () => patchTab(tab.id, { desktop: !tab.desktop })
    },
    'divider',
    { label: 'Settings', icon: icon('settings'), onSelect: () => go('chrome://settings') },
    { label: 'Device settings', icon: icon('devices'), onSelect: () => openApp('settings', '/') }
  ];
  const shown = entries.filter(Boolean);
  return shown.filter((entry, i) => entry !== 'divider' || shown[i - 1] !== 'divider');
}

function Zoom({ tab }: { tab: Tab }): React.JSX.Element {
  const zoom = tab.zoom ?? 100;
  const steps = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];
  const step = (by: number): void => {
    const at = steps.indexOf(zoom) + by;
    if (steps[at]) patchTab(tab.id, { zoom: steps[at] });
  };
  return (
    <div className='flex h-12 items-center pr-2 pl-4 text-[15px]'>
      <span className='flex-1'>Zoom</span>
      <button
        aria-label='Zoom out'
        disabled={zoom <= 50}
        onClick={() => step(-1)}
        className='grid size-10 place-items-center rounded-full hover:bg-black/6 disabled:opacity-35 dark:hover:bg-white/10'
      >
        <Icon name='zoom_out' size={20} />
      </button>
      <button
        className='w-12 text-center text-sm tabular-nums'
        aria-label='Reset zoom'
        onClick={() => patchTab(tab.id, { zoom: 100 })}
      >
        {zoom}%
      </button>
      <button
        aria-label='Zoom in'
        disabled={zoom >= 200}
        onClick={() => step(1)}
        className='grid size-10 place-items-center rounded-full hover:bg-black/6 disabled:opacity-35 dark:hover:bg-white/10'
      >
        <Icon name='zoom_in' size={20} />
      </button>
    </div>
  );
}

function Round({
  name,
  label,
  disabled,
  onClick
}: {
  name: IconName;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className='grid h-12 flex-1 place-items-center rounded-full bg-[#eef1f8] hover:bg-[#e1e7f3] disabled:opacity-35 dark:bg-white/8'
    >
      <Icon name={name} size={22} />
    </button>
  );
}

/** The three dots. The row of round buttons is Android's; a wide window has them in its toolbar. */
export function MainMenu({
  tab,
  wide,
  trigger,
  ...actions
}: MenuActions & { tab: Tab; wide: boolean; trigger: ReactNode }): React.JSX.Element {
  const page = usePage(tab.id);
  const { url } = currentEntry(tab);
  const { marked } = library.use((s) => ({ marked: !!isBookmarked(url, s.bookmarks) }));
  const inside = internalPage(url) !== null;
  const real = page.kind === 'external' || page.kind === 'deployment';
  return (
    <Menu
      align='end'
      label='Chrome menu'
      trigger={trigger}
      className={cn(
        'w-[270px] overflow-y-auto rounded-2xl bg-white py-2 font-google text-[#1f1f1f] shadow-[0_6px_24px_rgb(0_0_0/0.28)] dark:bg-[#282a2d] dark:text-[#e3e3e3]',
        wide && 'w-[300px] rounded-xl'
      )}
    >
      {(close) => {
        const then = (run: () => void) => () => {
          close();
          run();
        };
        return (
          <>
            {!wide && (
              <div className='flex gap-1.5 px-3 pt-1 pb-2'>
                <Round
                  name='arrow_forward'
                  label='Forward'
                  disabled={tab.index >= tab.entries.length - 1}
                  onClick={then(() => void move(tab.id, 1))}
                />
                <Round
                  name={marked ? 'star_fill' : 'star'}
                  label={marked ? 'Remove bookmark' : 'Bookmark'}
                  disabled={inside}
                  onClick={then(() => toggleBookmark(tab))}
                />
                <Round
                  name='download'
                  label='Download page'
                  disabled={!real}
                  onClick={then(() => void savePage(tab))}
                />
                <Round name='info' label='Page info' disabled={inside} onClick={then(actions.onInfo)} />
                <Round name='refresh' label='Reload' onClick={then(() => reload(tab.id))} />
              </div>
            )}
            <MenuItems
              items={menuEntries(tab, wide, page, actions)}
              close={close}
              itemClassName={cn(
                'flex items-center gap-4 px-4 text-[15px] focus:bg-black/6 dark:focus:bg-white/10',
                wide ? 'min-h-10 text-sm' : 'min-h-12'
              )}
              dividerClassName='my-1.5 h-px bg-black/10 dark:bg-white/12'
            />
            {!inside && page.kind !== 'offline' && <Zoom tab={tab} />}
          </>
        );
      }}
    </Menu>
  );
}
