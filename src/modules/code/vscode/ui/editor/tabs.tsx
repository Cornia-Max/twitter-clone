import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { useLongPress } from '@/ui/gestures';
import { ContextMenu, Menu } from '@/ui/menu';
import { copyText } from '@/ui/code-block';
import { canPreview, keysOf, run, showSide } from '../../engine/commands';
import { enabled } from '../../engine/extensions';
import { keyFor } from '../../engine/docs';
import { relative, shellPath } from '../../engine/folders';
import { LETTER_COLOUR, marksOf, useScm } from '../../engine/scm';
import { code, live } from '../../engine/state';
import { activate, closeTabs, keep, moveTab, openTab, setOpen, split } from '../../engine/tabs';
import { canRun, runFile } from '../../engine/terminal';
import { MENU, MENU_ITEM, Tool } from '../kit';
import { Icon } from '../icon';
import { keyText } from '../../engine/keys';
import { fileName, TabIcon, titleOf } from './tab-names';
import type { Folder, Group, Tab } from '../../engine/types';
import type { MenuEntry } from '@/ui/menu';

/** Unfolds the directories above a file and shows the explorer. */
export function reveal(folder: Folder, path: string): void {
  for (let at = path.lastIndexOf('/'); at > folder.root.length; at = path.lastIndexOf('/', at - 1))
    setOpen(path.slice(0, at), true);
  showSide('explorer');
}

const TAB = 'text/x-vscode-tab';

function One({
  tab,
  group,
  at,
  index,
  front,
  focused,
  folder
}: {
  tab: Tab;
  group: Group;
  at: number;
  index: number;
  front: boolean;
  focused: boolean;
  folder: Folder | null;
}): React.JSX.Element {
  const dirty = code.use((s) => ({
    is: tab.kind === 'file' && !!folder && keyFor(folder.volume, tab.path) in s.drafts
  })).is;
  const { broken } = live.use((s) => ({
    broken:
      tab.kind === 'file' &&
      !!folder &&
      !!s.problems[keyFor(folder.volume, tab.path)]?.some(({ severity }) => severity === 'error')
  }));
  const state = useScm(folder);
  const mark = folder && 'path' in tab ? marksOf(folder, state).get(tab.path) : undefined;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [over, setOver] = useState(false);
  const press = useLongPress(setMenu);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (front) box.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [front]);
  const close = (ids: string[]): void => void closeTabs(folder, ids);
  const others = group.tabs.filter(({ id }) => id !== tab.id).map(({ id }) => id);
  const path = 'path' in tab ? tab.path : null;
  const items: MenuEntry[] = [
    { label: 'Close', hint: keyText(keysOf('file.close')), onSelect: () => close([tab.id]) },
    { label: 'Close Others', disabled: !others.length, onSelect: () => close(others) },
    {
      label: 'Close to the Right',
      disabled: index === group.tabs.length - 1,
      onSelect: () => close(group.tabs.slice(index + 1).map(({ id }) => id))
    },
    { label: 'Close All', onSelect: () => close(group.tabs.map(({ id }) => id)) },
    ...(folder && path
      ? ([
          'divider',
          { label: 'Copy Path', onSelect: () => void copyText(shellPath(folder, path)) },
          { label: 'Copy Relative Path', onSelect: () => void copyText(relative(folder, path)) },
          { label: 'Reveal in Explorer View', onSelect: () => reveal(folder, path) }
        ] as MenuEntry[])
      : []),
    'divider',
    !!tab.preview && { label: 'Keep Open', onSelect: () => keep(tab.id) },
    {
      label: 'Split Right',
      onSelect: () => {
        activate(at, tab.id);
        split();
      }
    }
  ];
  return (
    <div
      ref={box}
      {...press}
      role='tab'
      aria-selected={front}
      tabIndex={0}
      title={folder && path ? shellPath(folder, path) : titleOf(tab)}
      draggable
      onDragStart={(event) => event.dataTransfer.setData(TAB, tab.id)}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(TAB)) return;
        event.preventDefault();
        event.stopPropagation();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(false);
        moveTab(event.dataTransfer.getData(TAB), at, index);
      }}
      onClick={() => activate(at, tab.id)}
      onDoubleClick={() => keep(tab.id)}
      onAuxClick={(event) => event.button === 1 && close([tab.id])}
      onKeyDown={(event) => event.key === 'Enter' && activate(at, tab.id)}
      className={cn(
        'group/tab relative flex h-full shrink-0 cursor-pointer items-center gap-1.5 border-r border-(--v-line) pr-1 pl-2.5 text-[13px] select-none',
        front
          ? cn(
              'bg-(--v-editor)',
              focused ? 'shadow-[inset_0_2px_var(--v-accent)]' : 'shadow-[inset_0_2px_transparent]'
            )
          : 'text-(--v-dim) hover:bg-(--v-hover)',
        over && 'before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-(--v-accent)'
      )}
    >
      <TabIcon tab={tab} />
      <span
        className={cn('max-w-52 truncate', tab.preview && 'italic')}
        style={{
          color: broken
            ? 'var(--v-error)'
            : mark && tab.kind === 'file'
              ? LETTER_COLOUR[mark]
              : front
                ? 'var(--v-strong)'
                : undefined
        }}
      >
        {titleOf(tab)}
      </span>
      <button
        type='button'
        aria-label={`Close ${titleOf(tab)}`}
        onClick={(event) => {
          event.stopPropagation();
          close([tab.id]);
        }}
        className={cn(
          'group/x grid size-5 place-items-center rounded-[5px] hover:bg-(--v-button) pointer-coarse:size-8',
          !front && !dirty && 'opacity-0 group-hover/tab:opacity-100 focus:opacity-100'
        )}
      >
        {dirty && (
          <Icon name='circle-filled' className='group-hover/x:hidden pointer-fine:group-hover/tab:hidden' />
        )}
        <Icon name='close' className={dirty ? 'hidden pointer-fine:group-hover/tab:block' : ''} />
      </button>
      <ContextMenu
        at={menu}
        onClose={() => setMenu(null)}
        items={items}
        className={MENU}
        itemClassName={MENU_ITEM}
        dividerClassName='my-1 h-px bg-(--v-widget-line)'
      />
    </div>
  );
}

export function Tabs({
  group,
  at,
  focused,
  folder,
  splitting
}: {
  group: Group;
  at: number;
  focused: boolean;
  folder: Folder | null;
  splitting: boolean;
}): React.JSX.Element {
  const strip = useRef<HTMLDivElement>(null);
  const { disabled } = code.use((s) => ({ disabled: s.disabled }));
  const front = group.tabs.find(({ id }) => id === group.active);
  const path = front?.kind === 'file' ? front.path : null;
  useEffect(() => {
    const element = strip.current;
    // A mouse wheel moves the tabs sideways. React's own listener could not hold back the page.
    const wheel = (event: WheelEvent): void => {
      if (!element || element.scrollWidth <= element.clientWidth || event.deltaX) return;
      event.preventDefault();
      element.scrollLeft += event.deltaY;
    };
    element?.addEventListener('wheel', wheel, { passive: false });
    return () => element?.removeEventListener('wheel', wheel);
  }, []);
  return (
    <div className='flex h-[35px] shrink-0 bg-(--v-strip) shadow-[inset_0_-1px_var(--v-line)] pointer-coarse:h-10'>
      <div
        ref={strip}
        role='tablist'
        className='flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]'
        onDragOver={(event) => event.dataTransfer.types.includes(TAB) && event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          moveTab(event.dataTransfer.getData(TAB), at, group.tabs.length);
        }}
      >
        {group.tabs.map((tab, index) => (
          <One
            key={tab.id}
            tab={tab}
            group={group}
            at={at}
            index={index}
            front={tab.id === group.active}
            focused={focused}
            folder={folder}
          />
        ))}
      </div>
      <div className='flex shrink-0 items-center gap-0.5 px-1.5'>
        {folder && path && enabled('code-runner', disabled) && canRun(path) && (
          <Tool icon='play' label='Run File in Terminal' onClick={() => void runFile(folder, path)} />
        )}
        {path && canPreview(path) && (
          <Tool
            icon='open-preview'
            label='Open Preview to the Side'
            onClick={() =>
              openTab({ kind: /\.(md|markdown)$/i.test(path) ? 'markdown' : 'web', path }, { beside: true })
            }
          />
        )}
        {!splitting && front && (
          <Tool
            icon='split-horizontal'
            label='Split Editor Right'
            onClick={split}
            className='pointer-coarse:hidden'
          />
        )}
        <Menu
          trigger={<Tool icon='ellipsis' label='More Actions…' />}
          className={MENU}
          itemClassName={MENU_ITEM}
          dividerClassName='my-1 h-px bg-(--v-widget-line)'
          items={[
            path
              ? { label: 'Save', hint: keyText(keysOf('file.save')), onSelect: () => run('file.save') }
              : null,
            path
              ? { label: 'Find', hint: keyText(keysOf('edit.find')), onSelect: () => run('edit.find') }
              : null,
            path
              ? {
                  label: 'Go to Symbol…',
                  hint: keyText(keysOf('go.symbol')),
                  onSelect: () => run('go.symbol')
                }
              : null,
            path ? { label: `Download ${fileName(path)}`, onSelect: () => run('file.download') } : null,
            path ? 'divider' : null,
            splitting
              ? { label: 'Join Editor Groups', onSelect: () => run('view.join') }
              : front
                ? { label: 'Split Right', onSelect: split }
                : null,
            {
              label: 'Close Saved',
              hint: keyText(keysOf('file.closeSaved')),
              disabled: !group.tabs.length,
              onSelect: () => run('file.closeSaved')
            },
            {
              label: 'Close All',
              disabled: !group.tabs.length,
              onSelect: () =>
                void closeTabs(
                  folder,
                  group.tabs.map(({ id }) => id)
                )
            }
          ]}
        />
      </div>
    </div>
  );
}
