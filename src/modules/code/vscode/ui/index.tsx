import { useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { os } from '@/os/api';
import { OverlayHost } from '@/os/surface';
import { codePalette } from '@/ui/code-theme';
import { bindings, run } from '../engine/commands';
import { follow } from '../engine/folders';
import { createMatcher, keyText, pressOf } from '../engine/keys';
import { useScmWatch } from '../engine/scm';
import { code, DEFAULTS, layoutOf, live } from '../engine/state';
import { openFile, openTab } from '../engine/tabs';
import { ActivityBar, StatusBar, TitleBar } from './bars';
import { Chat } from './chat';
import { EditorArea } from './editor/area';
import { Icon } from './icon';
import { Notices } from './notices';
import { Panel } from './panel/panel';
import { Quick } from './quick';
import { Explorer } from './side/explorer';
import { ExtensionsView, RemoteView, RunView } from './side/others';
import { Search } from './side/search';
import { SourceControl } from './side/scm';
import { lookOf, lookVars } from './theme';
import { NarrowContext } from './use';
import type { CSSProperties } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { Folder, SideView } from '../engine/types';

const NARROW = 768;

function SideView({ view, folder }: { view: SideView; folder: Folder | null }): React.JSX.Element {
  switch (view) {
    case 'explorer':
      return <Explorer folder={folder} />;
    case 'search':
      return <Search folder={folder} />;
    case 'scm':
      return <SourceControl folder={folder} />;
    case 'run':
      return <RunView folder={folder} />;
    case 'remote':
      return <RemoteView folder={folder} />;
    case 'extensions':
      return <ExtensionsView />;
  }
}

/** The line between two parts, to drag. */
function Sash({
  vertical,
  onMove
}: {
  vertical?: boolean;
  onMove: (event: React.PointerEvent) => void;
}): React.JSX.Element {
  return (
    <div
      role='separator'
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={cn(
        'relative z-10 shrink-0 touch-none hover:bg-(--v-accent) active:bg-(--v-accent)',
        vertical ? 'w-1 cursor-col-resize' : 'h-1 cursor-row-resize pointer-coarse:h-2'
      )}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={(event) => event.buttons && onMove(event)}
    />
  );
}

export default function VSCode({ path, surface, navigate }: SurfaceProps): React.JSX.Element {
  const device = os.use((s) => s.theme);
  const { folder, side, sideOpen, sideWidth, panelOpen, panelHeight, chatOpen, theme } = code.use((s) => ({
    folder: s.folder,
    side: s.side,
    sideOpen: s.sideOpen,
    sideWidth: s.sideWidth,
    panelOpen: s.panelOpen,
    panelHeight: s.panelHeight,
    chatOpen: s.chatOpen,
    theme: s.settings.theme ?? DEFAULTS.theme
  }));
  const { drawer } = live.use((s) => ({ drawer: s.drawer }));
  const [width, setWidth] = useState(0);
  const [full, setFull] = useState(false);
  const [bell, setBell] = useState(false);
  const [strip, setStrip] = useState(surface === 'web');
  const [chord, setChord] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const look = lookOf(theme, device);
  const narrow = width > 0 && width < NARROW;
  const style = useMemo(
    () =>
      ({
        ...codePalette(look.base),
        ...lookVars(look),
        '--v-guide': look.base === 'dark' ? '#ffffff1a' : '#0000001f'
      }) as CSSProperties,
    [look]
  );
  useScmWatch(folder);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const sizes = new ResizeObserver(() => setWidth(element.clientWidth));
    sizes.observe(element);
    return () => sizes.disconnect();
  }, []);

  // Links of other apps: a repository to clone, a disk or a machine to open.
  const followed = useRef('');
  useEffect(() => {
    // vscode.dev/github/<owner>/<repo>, as people type it.
    const repo = /^\/github\/([\w.-]+\/[\w.-]+)/.exec(path)?.[1];
    const query = repo ? `clone=${repo}` : path.split('?')[1];
    if (!query || followed.current === path) return;
    followed.current = path;
    void follow(new URLSearchParams(query)).then((file) => file && openFile(file));
    navigate('/', { replace: true });
  }, [path, navigate]);
  useEffect(() => {
    const { folder: current, settings } = code.get();
    if (
      !current &&
      !/\?|^\/github\//.test(path) &&
      { ...DEFAULTS, ...settings }.welcome &&
      !layoutOf().groups.some(({ tabs }) => tabs.length)
    )
      openTab({ kind: 'welcome' });
    // Only when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const match = createMatcher();
    // Before the editor and the terminal see it: both keep their keys to themselves.
    const listen = (event: KeyboardEvent): void => {
      const press = pressOf(event);
      if (!press || !(element.contains(event.target as Node) || event.target === document.body)) return;
      const inTerminal = !!(event.target as Element).closest?.('.xterm');
      const inField =
        !inTerminal &&
        !(event.target as Element).closest?.('.cm-content') &&
        (event.target as Element).matches?.('input, textarea');
      if (inTerminal && !/shift\+|`|f\d/.test(press) && !/^ctrl\+(j|b)$/.test(press)) return;
      const { command, waiting } = match(press, bindings());
      setChord(waiting ? `(${keyText(waiting)}) was pressed. Waiting for second key of chord...` : '');
      // Text editing keeps the browser's and CodeMirror's own behaviour, which knows about the clipboard.
      if (
        command &&
        (/^(edit\.(undo|redo|cut|copy|paste)|select\.all)$/.test(command) ||
          (inField && /^(edit|select)\./.test(command) && !/InFiles/.test(command)))
      )
        return;
      if (!command && !waiting) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (command) run(command);
    };
    addEventListener('keydown', listen, true);
    return () => removeEventListener('keydown', listen, true);
  }, []);

  const sidebar = (
    <div className='flex h-full min-w-0 flex-col bg-(--v-chrome) text-[13px]'>
      <SideView view={side} folder={folder} />
    </div>
  );
  const panel = (
    <Panel folder={folder} look={look} narrow={narrow} full={full} onFull={() => setFull(!full)} />
  );
  return (
    <NarrowContext value={narrow}>
      <div
        ref={box}
        style={style}
        className={cn(
          look.base,
          'relative flex h-full flex-col overflow-hidden bg-(--v-chrome) font-[system-ui,sans-serif] text-[13px] text-(--v-fg)'
        )}
      >
        <OverlayHost>
          {width > 0 && (
            <>
              {strip && (
                <div className='flex min-h-[26px] shrink-0 items-center bg-(--v-strips) px-3 text-xs'>
                  <Icon name='vscode' className='mr-1.5 text-[#1f9cf0]' />
                  <p className='min-w-0 flex-1 truncate'>
                    Visual Studio Code (Preview). Anywhere, anytime, entirely in your browser.
                  </p>
                  <button
                    type='button'
                    aria-label='Close banner'
                    className='grid size-6 place-items-center'
                    onClick={() => setStrip(false)}
                  >
                    <Icon name='close' />
                  </button>
                </div>
              )}
              <TitleBar folder={folder} narrow={narrow} />
              {narrow ? (
                <div className='relative flex min-h-0 flex-1 flex-col border-y border-(--v-frame)'>
                  <div className={cn('min-h-0 flex-1', panelOpen && full && 'hidden')}>
                    <EditorArea folder={folder} look={look} />
                  </div>
                  {panelOpen && (
                    <div className={cn('border-t border-(--v-frame)', full ? 'flex-1' : 'h-[45%]')}>
                      {panel}
                    </div>
                  )}
                  {drawer && (
                    <div className='absolute inset-0 z-20 flex'>
                      <div className='flex w-[min(340px,88%)] border-r border-(--v-frame) bg-(--v-chrome) shadow-2xl'>
                        <ActivityBar folder={folder} narrow />
                        <div className='min-w-0 flex-1'>{sidebar}</div>
                      </div>
                      <button
                        type='button'
                        aria-label='Close side bar'
                        className='flex-1 bg-black/40'
                        onClick={() => live.set((s) => void (s.drawer = false))}
                      />
                    </div>
                  )}
                  {chatOpen && (
                    <div className='absolute inset-0 z-20'>
                      <Chat folder={folder} base={look.base} />
                    </div>
                  )}
                </div>
              ) : (
                <div className='flex min-h-0 flex-1 px-1'>
                  <div className='flex overflow-hidden rounded-lg border border-(--v-frame)'>
                    <ActivityBar folder={folder} narrow={false} />
                    {sideOpen && <div style={{ width: Math.min(sideWidth, width * 0.5) }}>{sidebar}</div>}
                  </div>
                  <Sash
                    vertical
                    onMove={(event) => {
                      const start = box.current?.getBoundingClientRect().left ?? 0;
                      const next = event.clientX - start - 50;
                      code.set(
                        (s) =>
                          void Object.assign(
                            s,
                            next < 90
                              ? { sideOpen: false }
                              : { sideOpen: true, sideWidth: Math.max(170, next) }
                          )
                      );
                    }}
                  />
                  <div className='flex min-w-0 flex-1 flex-col'>
                    <div
                      className={cn(
                        'min-h-0 flex-1 overflow-hidden rounded-lg border border-(--v-frame)',
                        panelOpen && full && 'hidden'
                      )}
                    >
                      <EditorArea folder={folder} look={look} />
                    </div>
                    {panelOpen && (
                      <>
                        {!full && (
                          <Sash
                            onMove={(event) => {
                              const bottom = box.current?.getBoundingClientRect().bottom ?? 0;
                              const next = bottom - 26 - event.clientY;
                              code.set(
                                (s) =>
                                  void Object.assign(
                                    s,
                                    next < 60 ? { panelOpen: false } : { panelHeight: next }
                                  )
                              );
                            }}
                          />
                        )}
                        <div
                          className={cn(
                            'overflow-hidden rounded-lg border border-(--v-frame)',
                            full && 'flex-1'
                          )}
                          style={
                            full
                              ? undefined
                              : { height: `min(${Math.max(100, panelHeight)}px, 75%)`, flexShrink: 0 }
                          }
                        >
                          {panel}
                        </div>
                      </>
                    )}
                  </div>
                  {chatOpen && (
                    <div className='ml-1 w-[clamp(260px,28%,420px)] shrink-0 overflow-hidden rounded-lg border border-(--v-frame)'>
                      <Chat folder={folder} base={look.base} />
                    </div>
                  )}
                </div>
              )}
              {chord && (
                <p className='absolute bottom-0 left-1/3 z-30 bg-(--v-chrome) px-2 text-xs leading-[22px]'>
                  {chord}
                </p>
              )}
              <StatusBar folder={folder} narrow={narrow} bell={bell} onBell={() => setBell(!bell)} />
              <Notices all={bell} onClose={() => setBell(false)} />
            </>
          )}
          <Quick folder={folder} />
        </OverlayHost>
      </div>
    </NarrowContext>
  );
}
