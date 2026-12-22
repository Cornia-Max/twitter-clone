import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { Menu } from '@/ui/menu';
import { hostOf, internalPage } from '../../engine/address';
import {
  closeTab,
  currentEntry,
  group,
  GROUP_COLOURS,
  openTab,
  reopenTab,
  showTab,
  tabs,
  tabTitle,
  ungroup,
  visibleTabs
} from '../../engine/browser';
import { Icon, Incognito } from '../icon';
import { closeWithUndo, open, toggleBookmark } from './actions';
import { Favicon } from './favicon';
import { HoldMenu } from './hold-menu';
import { Preview } from './preview';
import type { GroupColour, Tab, TabGroup } from '../../engine/browser';

export function GroupDialog({
  group: edited,
  onClose
}: {
  group: TabGroup | null;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Dialog
      open={!!edited}
      onClose={onClose}
      label='Tab group'
      className='w-full max-w-xs rounded-[28px] bg-white p-6 font-google text-[#1f1f1f] dark:bg-[#282a2d] dark:text-[#e3e3e3]'
    >
      {edited && (
        <>
          <h2 className='text-xl'>Tab group</h2>
          <input
            aria-label='Name of the group'
            placeholder='Name this group'
            defaultValue={edited.name}
            onChange={(event) => {
              const name = event.target.value.slice(0, 40);
              tabs.set((s) => void (s.groups[edited.id] && (s.groups[edited.id].name = name)));
            }}
            className='mt-4 h-12 w-full rounded-lg border border-[#747775] bg-transparent px-3.5 text-base outline-none'
          />
          <div className='mt-4 flex flex-wrap gap-2.5'>
            {(Object.keys(GROUP_COLOURS) as GroupColour[]).map((colour) => (
              <button
                key={colour}
                aria-label={colour}
                onClick={() =>
                  tabs.set((s) => void (s.groups[edited.id] && (s.groups[edited.id].colour = colour)))
                }
                className='size-9 rounded-full border-2 border-transparent focus:border-current'
                style={{ background: GROUP_COLOURS[colour][0] }}
              />
            ))}
          </div>
          <button
            className='mt-6 ml-auto block h-10 rounded-full px-4 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
            onClick={onClose}
          >
            Done
          </button>
        </>
      )}
    </Dialog>
  );
}

function Card({
  tab,
  current,
  selecting,
  selected,
  colour,
  onOpen,
  onSelect
}: {
  tab: Tab;
  current: boolean;
  selecting: boolean;
  selected: boolean;
  colour?: GroupColour;
  onOpen: () => void;
  onSelect: () => void;
}): React.JSX.Element {
  const { url, icon } = currentEntry(tab);
  const dark = tab.incognito;
  return (
    <HoldMenu
      label={tabTitle(tab)}
      items={[
        { label: 'Select tabs', icon: <Icon name='select_all' size={20} />, onSelect },
        !dark &&
          !tab.groupId && {
            label: 'Add to new group',
            icon: <Icon name='tab_group' size={20} />,
            onSelect: () => tabs.set((s) => void group(s, [tab.id]))
          },
        !!tab.groupId && {
          label: 'Remove from group',
          icon: <Icon name='tab_group' size={20} />,
          onSelect: () => tabs.set((s) => ungroup(s, tab.id))
        },
        !internalPage(url) && {
          label: 'Bookmark',
          icon: <Icon name='star' size={20} />,
          onSelect: () => toggleBookmark(tab)
        },
        { label: 'Close', icon: <Icon name='close' size={20} />, onSelect: () => closeWithUndo(tab) }
      ]}
    >
      <div
        data-tab-card={tab.id}
        className={cn(
          'relative overflow-hidden rounded-2xl p-1.5',
          current
            ? 'bg-[#0b57d0] text-white dark:bg-[#a8c7fa] dark:text-[#062e6f]'
            : dark
              ? 'bg-[#3c4043] text-[#e8eaed]'
              : 'bg-[#e3e9f5] text-[#1f1f1f] dark:bg-[#35363a] dark:text-[#e3e3e3]',
          selected && 'outline-3 outline-[#0b57d0] dark:outline-[#a8c7fa]'
        )}
        style={colour && !current ? { boxShadow: `inset 0 0 0 2px ${GROUP_COLOURS[colour][0]}` } : undefined}
      >
        <div className='flex h-9 items-center gap-2 pl-1.5'>
          {dark && internalPage(url) ? <Incognito size={16} /> : <Favicon url={url} icon={icon} size={16} />}
          <span className='min-w-0 flex-1 truncate text-[13px]'>{tabTitle(tab)}</span>
          {selecting ? (
            <Icon name={selected ? 'check_box' : 'check_box_outline_blank'} size={20} className='mr-1.5' />
          ) : (
            <button
              aria-label={`Close ${tabTitle(tab)}`}
              onClick={() => closeWithUndo(tab)}
              className='relative z-10 grid size-9 place-items-center rounded-full'
            >
              <Icon name='close' size={18} />
            </button>
          )}
        </div>
        <button
          aria-label={`${selecting ? 'Select' : 'Open'} ${tabTitle(tab)}`}
          onClick={selecting ? onSelect : onOpen}
          className='block w-full before:absolute before:inset-0'
        >
          <Preview tab={tab} />
        </button>
      </div>
    </HoldMenu>
  );
}

/** Android's tab switcher. */
export function TabGrid({ onClose }: { onClose: () => void }): React.JSX.Element {
  const state = tabs.use((s) => s);
  const [search, setSearch] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const shown = visibleTabs(state).filter(
    (tab) =>
      !search ||
      `${tabTitle(tab)} ${hostOf(currentEntry(tab).url)}`.toLowerCase().includes(search.toLowerCase())
  );
  const counts = [visibleTabs(state, false).length, visibleTabs(state, true).length];
  const current = state.incognito ? state.incognitoId : state.activeId;
  const dark = state.incognito;
  const toggle = (id: string): void =>
    setSelected((list) => (list?.includes(id) ? list.filter((one) => one !== id) : [...(list ?? []), id]));
  const groups = [...new Set(shown.map(({ groupId }) => groupId))];
  const closeAll = (): void => {
    const all = visibleTabs(state);
    all.forEach(({ id }) => closeTab(id));
    if (!dark)
      toast(`${all.length} tabs closed`, {
        label: 'Undo',
        run: () => all.forEach(({ id }) => reopenTab(id))
      });
  };

  return (
    <div
      className={cn(
        'absolute inset-0 z-20 flex flex-col font-google',
        dark
          ? 'dark bg-[#202124] text-[#e8eaed]'
          : 'bg-[#f8fafd] text-[#1f1f1f] dark:bg-[#1f1f1f] dark:text-[#e3e3e3]'
      )}
      role='dialog'
      aria-label='Open tabs'
    >
      <div className='flex h-14 shrink-0 items-center gap-1 px-2'>
        {selected ? (
          <>
            <button
              aria-label='Cancel selection'
              className='grid size-11 place-items-center'
              onClick={() => setSelected(null)}
            >
              <Icon name='arrow_back' />
            </button>
            <span className='flex-1 px-1'>
              {selected.length ? `${selected.length} selected` : 'Select tabs'}
            </span>
            {!dark && (
              <button
                aria-label='Group the selected tabs'
                disabled={!selected.length}
                className='grid size-11 place-items-center disabled:opacity-35'
                onClick={() => {
                  let id: string | undefined;
                  tabs.set((s) => void (id = group(s, selected)));
                  setSelected(null);
                  if (id) setNaming(id);
                }}
              >
                <Icon name='tab_group' />
              </button>
            )}
            <button
              aria-label='Close the selected tabs'
              disabled={!selected.length}
              className='grid size-11 place-items-center disabled:opacity-35'
              onClick={() => {
                selected.forEach(closeTab);
                setSelected(null);
              }}
            >
              <Icon name='close' />
            </button>
          </>
        ) : (
          <>
            <button
              className='flex h-11 items-center gap-2 rounded-full pr-3 pl-2 text-[15px] font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
              onClick={() => {
                openTab(undefined, { incognito: dark });
                onClose();
              }}
            >
              <Icon name='add' /> New tab
            </button>
            <span className='flex-1' />
            <div
              role='tablist'
              aria-label='Kinds of tabs'
              className='flex rounded-full bg-black/6 p-1 dark:bg-white/10'
            >
              {[false, true].map((side) => (
                <button
                  key={String(side)}
                  role='tab'
                  aria-selected={dark === side}
                  aria-label={side ? `Incognito tabs, ${counts[1]}` : `Tabs, ${counts[0]}`}
                  onClick={() => {
                    if (side && !counts[1]) openTab(undefined, { incognito: true });
                    else tabs.set((s) => void (s.incognito = side));
                  }}
                  className={cn(
                    'grid h-9 min-w-13 place-items-center rounded-full',
                    dark === side && 'bg-white shadow-sm dark:bg-[#5f6368]'
                  )}
                >
                  {side ? <Incognito size={22} /> : <Count n={counts[0]} />}
                </button>
              ))}
            </div>
            <span className='flex-1' />
            <Menu
              align='end'
              label='Tab options'
              trigger={
                <button aria-label='Tab options' className='grid size-11 place-items-center rounded-full'>
                  <Icon name='more_vert' />
                </button>
              }
              items={[
                { label: 'Select tabs', onSelect: () => setSelected([]) },
                { label: 'Search tabs', onSelect: () => setSearch('') },
                state.closed.length > 0 &&
                  !dark && { label: 'Reopen closed tab', onSelect: () => reopenTab() },
                {
                  label: dark ? 'Close Incognito tabs' : 'Close all tabs',
                  disabled: !shown.length,
                  onSelect: closeAll
                },
                {
                  label: 'Delete browsing data',
                  onSelect: () => {
                    const id = current ?? openTab();
                    open(id, 'chrome://history');
                    onClose();
                  }
                }
              ]}
            />
          </>
        )}
      </div>
      {search !== null && (
        <label className='mx-4 mb-2 flex h-11 shrink-0 items-center gap-3 rounded-full bg-black/6 px-4 dark:bg-white/10'>
          <Icon name='search' size={20} />
          <input
            autoFocus
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder='Search your tabs'
            className='min-w-0 flex-1 bg-transparent outline-none'
          />
          <button aria-label='Close search' onClick={() => setSearch(null)}>
            <Icon name='close' size={20} />
          </button>
        </label>
      )}
      <div className='min-h-0 flex-1 overflow-y-auto px-3 pb-6'>
        {groups.map((id) => {
          const members = shown.filter(({ groupId }) => groupId === id);
          const about = id ? state.groups[id] : undefined;
          return (
            <section key={id ?? 'loose'} className='pb-3'>
              {about && (
                <button
                  className='flex h-10 items-center gap-2 px-1 text-sm font-medium'
                  onClick={() => setNaming(about.id)}
                >
                  <span
                    className='size-3 rounded-full'
                    style={{ background: GROUP_COLOURS[about.colour][0] }}
                  />
                  {about.name || `${members.length} ${members.length === 1 ? 'tab' : 'tabs'}`}
                  <Icon name='edit' size={16} className='opacity-60' />
                </button>
              )}
              <div className='grid grid-cols-2 gap-3 @2xl:grid-cols-4'>
                {members.map((tab) => (
                  <Card
                    key={tab.id}
                    tab={tab}
                    current={tab.id === current && !selected}
                    selecting={!!selected}
                    selected={!!selected?.includes(tab.id)}
                    colour={about?.colour}
                    onSelect={() => toggle(tab.id)}
                    onOpen={() => {
                      showTab(tab.id);
                      onClose();
                    }}
                  />
                ))}
              </div>
            </section>
          );
        })}
        {!shown.length && (
          <div className='flex flex-col items-center px-8 pt-32 text-center'>
            <Icon name='tab' size={56} className='text-[#a8c7fa]' />
            <p className='mt-4 text-lg'>{search ? 'No tabs found' : 'You’ll find your tabs here'}</p>
            <p className='mt-1 text-sm opacity-70'>
              {search ? 'Try another word.' : 'Open tabs to visit different pages at the same time.'}
            </p>
          </div>
        )}
      </div>
      <GroupDialog group={naming ? (state.groups[naming] ?? null) : null} onClose={() => setNaming(null)} />
    </div>
  );
}

export const Count = ({ n }: { n: number }): React.JSX.Element => (
  <span className='grid size-[19px] place-items-center rounded-[5px] border-2 border-current text-[10px] leading-none font-bold'>
    {n > 99 ? ':D' : n}
  </span>
);
