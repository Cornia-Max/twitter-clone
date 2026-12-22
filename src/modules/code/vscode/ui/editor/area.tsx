import { useRef, useState } from 'react';
import cn from 'clsx';
import { code, EMPTY, layoutOf } from '../../engine/state';
import { activate, focusGroup } from '../../engine/tabs';
import { useNarrow } from '../use';
import { Breadcrumbs } from './breadcrumbs';
import { DiffEditor } from './diff-editor';
import { ExtensionPage } from './extension-page';
import { FileEditor } from './file-editor';
import { MarkdownPreview, WebPreview } from './previews';
import { SettingsEditor } from './settings';
import { ShortcutsEditor } from './shortcuts';
import { Tabs } from './tabs';
import { Watermark, Welcome } from './welcome';
import type { Folder, Group, Tab } from '../../engine/types';
import type { Look } from '../theme';

function Content({
  tab,
  folder,
  group,
  visible,
  look
}: {
  tab: Tab;
  folder: Folder | null;
  group: number;
  visible: boolean;
  look: Look;
}): React.JSX.Element | null {
  switch (tab.kind) {
    case 'file':
      return folder && <FileEditor folder={folder} tab={tab} group={group} visible={visible} look={look} />;
    case 'diff':
      return folder && <DiffEditor folder={folder} tab={tab} />;
    case 'web':
      return folder && <WebPreview folder={folder} path={tab.path} />;
    case 'markdown':
      return folder && <MarkdownPreview folder={folder} path={tab.path} base={look.base} />;
    case 'extension':
      return <ExtensionPage id={tab.extension} base={look.base} />;
    case 'welcome':
      return <Welcome />;
    case 'settings':
      return <SettingsEditor />;
    case 'keys':
      return <ShortcutsEditor />;
  }
}

/** Files that were in front lately stay mounted, hidden: coming back finds the caret and the undo history. */
const KEEP = 8;

function EditorGroup({
  group,
  at,
  focused,
  splitting,
  folder,
  look
}: {
  group: Group;
  at: number;
  focused: boolean;
  splitting: boolean;
  folder: Folder | null;
  look: Look;
}): React.JSX.Element {
  const [visited, setVisited] = useState<string[]>([]);
  const front = group.tabs.find(({ id }) => id === group.active);
  if (front && visited[0] !== front.id)
    setVisited([front.id, ...visited.filter((id) => id !== front.id)].slice(0, KEEP));
  const mounted = group.tabs.filter(
    (tab) => tab === front || (tab.kind === 'file' && visited.includes(tab.id))
  );
  return (
    <section
      aria-label={`Editor group ${at + 1}`}
      className='flex h-full min-w-0 flex-1 flex-col bg-(--v-editor)'
      onPointerDownCapture={() => focusGroup(at)}
    >
      {group.tabs.length > 0 && (
        <Tabs group={group} at={at} focused={focused} folder={folder} splitting={splitting} />
      )}
      {folder && front?.kind === 'file' && (
        <Breadcrumbs folder={folder} path={front.path} focused={focused} />
      )}
      <div className='relative min-h-0 flex-1'>
        {mounted.map((tab) => (
          // Previews of one tab are different files: a new path starts a new editor.
          <div
            key={`${tab.id}${'path' in tab ? tab.path : ''}`}
            className={cn('absolute inset-0', tab !== front && 'invisible')}
            inert={tab !== front}
          >
            <Content tab={tab} folder={folder} group={at} visible={tab === front} look={look} />
          </div>
        ))}
        {!front && <Watermark />}
      </div>
    </section>
  );
}

/** One or two groups side by side. A phone shows the focused one and a switch. */
export function EditorArea({ folder, look }: { folder: Folder | null; look: Look }): React.JSX.Element {
  const { layout = EMPTY } = code.use((s) => ({ layout: layoutOf(s) }));
  const narrow = useNarrow();
  const [share, setShare] = useState(0.5);
  const box = useRef<HTMLDivElement>(null);
  const { groups, focused } = layout;
  const two = groups.length > 1;
  return (
    <div ref={box} className='flex h-full min-w-0 flex-col'>
      {narrow && two && (
        <div
          className='flex h-9 shrink-0 gap-1 bg-(--v-chrome) p-1'
          role='tablist'
          aria-label='Editor groups'
        >
          {groups.map((group, i) => (
            <button
              key={i}
              type='button'
              role='tab'
              aria-selected={i === focused}
              onClick={() => (group.active ? activate(i, group.active) : focusGroup(i))}
              className={cn(
                'flex-1 truncate rounded px-2 text-xs',
                i === focused ? 'bg-(--v-select)' : 'text-(--v-dim)'
              )}
            >
              Group {i + 1}
            </button>
          ))}
        </div>
      )}
      <div className='flex min-h-0 flex-1'>
        {groups.map((group, i) => (
          <div
            key={i}
            className={cn('relative min-w-0', narrow && i !== focused && 'hidden')}
            style={{ flex: !two || narrow ? '1 1 0%' : `${i ? 1 - share : share} 1 0%` }}
          >
            {i > 0 && !narrow && (
              <div
                role='separator'
                aria-orientation='vertical'
                className='absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none border-l border-transparent before:absolute before:inset-y-0 before:left-1 before:w-px before:bg-(--v-line) hover:before:w-0.5 hover:before:bg-(--v-accent)'
                onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                onPointerMove={(event) => {
                  const frame = event.buttons && box.current?.getBoundingClientRect();
                  if (frame)
                    setShare(Math.min(0.8, Math.max(0.2, (event.clientX - frame.left) / frame.width)));
                }}
              />
            )}
            <EditorGroup
              group={group}
              at={i}
              focused={i === focused}
              splitting={two}
              folder={folder}
              look={look}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
