import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { onBack, openUrl, os, osUi, share, toast } from '@/os/api';
import { tryService } from '@/kernel/services';
import { ANDROID_MONO, copyToClipboard, findUrls, TerminalPane, useKeyboardInset } from '@/ui/terminal';
import { LivePage } from '@/ui/live-page';
import { config } from '../engine/config';
import { fnKey, namedKey, withModifiers } from '../engine/key-codes';
import { issueText, WIKI } from '../engine/report';
import { APP, kill, newSession, remove, rename, step, switchTo, terminalOf } from '../engine/sessions';
import { changeFontSize, fontSizeOf, prefs, service } from '../engine/state';
import { answerStorage } from '../engine/storage';
import {
  AlertDialog,
  AlertIcon,
  ListDialog,
  MessageDialog,
  ProgressDialog,
  TextInputDialog
} from './dialogs';
import { Drawer } from './drawer';
import { ExtraKeysBar } from './extra-keys-bar';
import { ring } from './bell';
import { StoragePermission } from './permission';
import { Report } from './report';
import { Settings } from './settings';
import { useSticky } from './sticky';
import { useBootstrap } from './use-bootstrap';
import { useKeepScreenOn } from './use-keep-screen-on';
import { useVolumeKeys } from './use-volume-keys';
import type { SurfaceProps } from '@/contracts/module';
import type { TerminalPaneHandle } from '@/ui/terminal';
import type { ExtraKey } from '../engine/extra-keys';
import type { Modifiers } from '../engine/key-codes';
import type { NewSession } from '../engine/sessions';
import type { OpenSession } from '../engine/state';
import type { DrawerHandle } from './drawer';

type Open =
  | { kind: 'menu' }
  | { kind: 'urls'; urls: string[] }
  | { kind: 'kill' }
  | { kind: 'styling' }
  | { kind: 'full' }
  | { kind: 'rename'; session: OpenSession }
  | { kind: 'named' }
  | { kind: 'report'; transcript: string };

const KEY_NAMES: Record<string, string> = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  Home: 'HOME',
  End: 'END',
  PageUp: 'PGUP',
  PageDown: 'PGDN',
  Delete: 'DEL',
  Insert: 'INS',
  Backspace: 'BKSP',
  Tab: 'TAB',
  Enter: 'ENTER',
  Escape: 'ESC'
};
const EDGE = 28;

const coarse = (): boolean => matchMedia('(any-pointer: coarse)').matches;
const isFront = (): boolean => os.get().front === APP;

export default function Termux({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const drawer = useRef<DrawerHandle>(null);
  const panes = useRef(new Map<string, TerminalPaneHandle>());
  const { sessions, current, asksStorage } = service.use();
  const settings = prefs.use();
  const c = config.use();
  const deviceTheme = os.use((s) => s.theme);
  const front = os.use((s) => s.front === APP);
  const [dialog, setDialog] = useState<Open | null>(null);
  const [report, setReport] = useState('');
  const sticky = useSticky();
  const covered = useKeyboardInset(root);
  const installing = useBootstrap();

  const [route, query = ''] = path.split('?');
  const pane = (): TerminalPaneHandle | undefined => panes.current.get(service.get().current ?? '');
  const running = terminalOf(current);
  const dark = c.nightMode === 'system' ? deviceTheme === 'dark' : c.nightMode === 'true';
  const session = sessions.find((s) => s.id === current);

  const send = useCallback((data: string): void => {
    const { current: id } = service.get();
    terminalOf(id)?.input(data);
    panes.current.get(id ?? '')?.scroll(Number.MAX_SAFE_INTEGER);
  }, []);
  const open = useCallback(
    (options?: NewSession): string | null => {
      const id = newSession(options);
      if (!id) setDialog({ kind: 'full' });
      return id;
    },
    [setDialog]
  );
  const toggleToolbar = useCallback((): void => {
    toast(prefs.get().toolbar ? 'Disabling Terminal Toolbar' : 'Enabling Terminal Toolbar');
    prefs.set((s) => void (s.toolbar = !s.toolbar));
  }, []);
  const toggleKeyboard = useCallback((): void => {
    if (config.get().keyboardButtonDisables) {
      prefs.set((s) => void (s.softKeyboard = !s.softKeyboard));
      return panes.current.get(service.get().current ?? '')?.focus();
    }
    const terminal = panes.current.get(service.get().current ?? '');
    if (coarse() && terminal?.focused()) terminal.blur();
    else terminal?.focus();
  }, []);

  /* ------------------------------------------------- keys ------------------------------------------------- */

  const volume = useVolumeKeys(front && c.volumeKeys === 'virtual');
  const cursorKeys = (): boolean => !!pane()?.modes().cursorKeys;

  const typeWith = (data: string, mods: Modifiers & { fn?: boolean }): string | null => {
    if (mods.fn && [...data].length === 1) {
      const result = fnKey(data, cursorKeys());
      if ('send' in result) return result.send;
      if (result.app === 'toolbar') toggleToolbar();
      else osUi.set((s) => void (s.volumeUntil = Date.now() + 2500));
      return null;
    }
    return withModifiers(data, mods);
  };
  const modifiers = (): Modifiers & { fn: boolean } => {
    const held = sticky.take();
    return { ...held, ctrl: held.ctrl || volume.current.down, fn: held.fn || volume.current.up };
  };
  const onType = (data: string): string | null => {
    if (session?.ended) {
      if (/[\r\n]/.test(data)) remove(session.id);
      return null;
    }
    // Pastes and what xterm made of special keys are no typed characters.
    return [...data].length === 1 ? typeWith(data, modifiers()) : data;
  };

  const pressKey = (key: string, mods: Modifiers & { fn?: boolean }): void => {
    if (key === 'KEYBOARD') return toggleKeyboard();
    if (key === 'DRAWER') return drawer.current?.isOpen() ? drawer.current.close() : drawer.current?.open();
    if (key === 'PASTE') return void pane()?.paste();
    if (key === 'SCROLL') return pane()?.scroll(-1);
    if (session?.ended) {
      if (key === 'ENTER') remove(session.id);
      return;
    }
    const named = namedKey(key, mods, cursorKeys());
    if (named !== null) return send(named);
    for (const ch of key) {
      const data = typeWith(ch, mods);
      if (data) send(data);
    }
  };
  const onExtraKey = (key: ExtraKey): void => {
    const held = modifiers();
    if (!key.macro) return pressKey(key.key, held);
    let mods: Modifiers & { fn?: boolean } = {};
    for (const part of key.key.split(' ')) {
      if (part === 'CTRL') mods.ctrl = true;
      else if (part === 'ALT') mods.alt = true;
      else if (part === 'SHIFT') mods.shift = true;
      else if (part === 'FN') mods.fn = true;
      else if (part) {
        pressKey(part, mods);
        mods = {};
      }
    }
  };

  /* ------------------------------------------------- menu ------------------------------------------------- */

  const urls = (): void => {
    const found = findUrls(pane()?.transcript() ?? '').map((one) => one.url);
    setDialog({ kind: 'urls', urls: [...new Set(found)].reverse() });
  };
  const onHardwareKey = (event: KeyboardEvent): boolean => {
    const down = event.type === 'keydown';
    const key = event.key.toLowerCase();
    if (event.ctrlKey && event.altKey && c.hardwareShortcuts) {
      const handled: Record<string, () => void> = {
        n: () => step(1),
        arrowdown: () => step(1),
        p: () => step(-1),
        arrowup: () => step(-1),
        arrowright: () => drawer.current?.open(),
        arrowleft: () => drawer.current?.close(),
        k: toggleKeyboard,
        m: () => setDialog({ kind: 'menu' }),
        r: () => session && setDialog({ kind: 'rename', session }),
        c: () => open(),
        u: urls,
        v: () => void pane()?.paste(),
        '+': () => changeFontSize(1),
        '=': () => changeFontSize(1),
        '-': () => changeFontSize(-1)
      };
      const action = /^[1-9]$/.test(key)
        ? () => {
            const target = sessions[Number(key) - 1];
            if (target) switchTo(target.id);
          }
        : handled[key];
      if (!action) return false;
      if (down) action();
      return true;
    }
    if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      const { create, next, previous, rename: name } = c.shortcuts;
      const action =
        key === create
          ? () => open()
          : key === next
            ? () => step(1)
            : key === previous
              ? () => step(-1)
              : key === name
                ? () => session && setDialog({ kind: 'rename', session })
                : undefined;
      if (action) {
        if (down) action();
        return true;
      }
    }
    const named = KEY_NAMES[event.key];
    const { state } = sticky;
    const held = Object.values(state).some((s) => s !== 'off') || volume.current.down;
    if (!down || !named || !held || session?.ended) return false;
    const mods = modifiers();
    send(namedKey(named, { ...mods, shift: mods.shift || event.shiftKey }, cursorKeys()) ?? '');
    return true;
  };

  /* --------------------------------------------- back and edges -------------------------------------------- */

  const backState = useRef({ route, dialog, escape: false });
  useLayoutEffect(() => {
    backState.current = { route, dialog, escape: c.backKey === 'escape' };
  });
  useEffect(
    () =>
      onBack(() => {
        if (!isFront() || backState.current.dialog || backState.current.route !== '/') return false;
        if (drawer.current?.isOpen()) {
          drawer.current.close();
          return true;
        }
        if (!backState.current.escape) return false;
        send('\x1b');
        return true;
      }),
    [send]
  );

  useEffect(() => {
    // From the left edge the finger pulls the drawer out. The capture phase comes before the phone's Back gesture.
    let start: { x: number; y: number; at: number; pulling: boolean; scale: number } | null = null;
    const inside = (event: PointerEvent): number | null => {
      const box = area.current?.getBoundingClientRect();
      const { shade, recents, drawer: apps, locked } = osUi.get();
      if (!box || !area.current || !isFront() || shade || recents || apps || locked) return null;
      if (backState.current.dialog || backState.current.route !== '/' || drawer.current?.isOpen())
        return null;
      const scale = box.width / area.current.offsetWidth || 1;
      const x = (event.clientX - box.left) / scale;
      return x > -6 && x < EDGE && event.clientY > box.top && event.clientY < box.bottom ? scale : null;
    };
    const down = (event: PointerEvent): void => {
      const scale = event.button === 0 && event.isPrimary ? inside(event) : null;
      if (!scale) return;
      event.stopPropagation();
      // A mouse selects text from the first column on; only the margin beside it pulls the drawer.
      const left = area.current?.getBoundingClientRect().left ?? 0;
      if (event.pointerType === 'mouse' && event.clientX - left > 4 * scale) return;
      start = { x: event.clientX, y: event.clientY, at: event.timeStamp, pulling: false, scale };
    };
    const noSelection = (event: MouseEvent): void => {
      if (!start) return;
      event.stopPropagation();
      event.preventDefault();
      panes.current.get(service.get().current ?? '')?.focus();
    };
    const move = (event: PointerEvent): void => {
      if (!start) return;
      const dx = (event.clientX - start.x) / start.scale;
      if (!start.pulling && dx > 8 && dx > Math.abs(event.clientY - start.y) / start.scale)
        start.pulling = true;
      if (start.pulling) drawer.current?.drag(Math.max(0, Math.min(1, dx / 240)));
    };
    const up = (event: PointerEvent): void => {
      if (!start) return;
      const { pulling, x, at, scale } = start;
      start = null;
      if (!pulling) return;
      const dx = (event.clientX - x) / scale;
      const far = dx > 120 || (dx > 30 && event.timeStamp - at < 300);
      if (event.type === 'pointerup' && far) drawer.current?.open();
      else drawer.current?.close();
    };
    addEventListener('pointerdown', down, true);
    addEventListener('mousedown', noSelection, true);
    addEventListener('pointermove', move, true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', up, true);
    return () => {
      removeEventListener('pointerdown', down, true);
      removeEventListener('mousedown', noSelection, true);
      removeEventListener('pointermove', move, true);
      removeEventListener('pointerup', up, true);
      removeEventListener('pointercancel', up, true);
    };
  }, []);

  /* ------------------------------------------- opening and routes ------------------------------------------ */

  const asked = useRef('');
  useEffect(() => {
    if (installing || !front || route !== '/') return;
    const params = new URLSearchParams(query);
    const machineId = params.get('machine') ?? undefined;
    const command = params.get('cmd');
    if (machineId || command) {
      if (asked.current === path) return;
      asked.current = path;
      navigate('/', { replace: true });
    } else asked.current = '';
    queueMicrotask(() => {
      const { sessions: now, current: shown } = service.get();
      let id = shown;
      const machine = machineId ? tryService('compute')?.machine(machineId) : undefined;
      if (machineId && machine?.status !== 'running') {
        toast(`${machine?.name || 'This machine'} is not running`);
        if (!now.length) open();
        return;
      }
      if (machineId) {
        const before = now.find((s) => {
          const terminal = terminalOf(s.id);
          return terminal?.machineId === machineId && terminal.status === 'running';
        });
        id = before?.id ?? open({ machineId });
        if (id) switchTo(id, true);
      } else if (!now.length || (command && !/^(?:ba)?sh$/.test(terminalOf(shown)?.foreground ?? '')))
        id = open();
      if (command && id) typeAtPrompt(id, command, () => panes.current.get(id));
    });
  }, [installing, front, route, query, path, navigate, open]);

  useEffect(() => {
    if (!front || !current || route !== '/' || dialog || installing) return;
    if (c.hideKeyboardOnStart && coarse()) return;
    const timer = setTimeout(() => panes.current.get(current)?.focus(), 60);
    return () => clearTimeout(timer);
  }, [front, current, route, dialog, installing, c.hideKeyboardOnStart]);

  useKeepScreenOn(settings.keepScreenOn && front);

  /* -------------------------------------------------- view ------------------------------------------------- */

  const look = useMemo(
    () => ({
      theme: c.theme,
      fontFamily: `${c.font ? `'${c.font}', ` : ''}${ANDROID_MONO}, monospace`,
      cursorStyle: c.cursorStyle,
      scrollback: c.transcriptRows
    }),
    [c]
  );
  const close = (): void => setDialog(null);
  const transcript = (): string => pane()?.transcript() ?? '';

  return (
    <div
      ref={root}
      className='relative flex h-full flex-col overflow-hidden select-none'
      style={{ background: c.theme.background, paddingBottom: settings.marginAdjustment ? covered : 0 }}
    >
      <div ref={area} className='relative min-h-0 flex-1' style={{ marginInline: 3, marginBlock: c.marginY }}>
        <div className='absolute inset-y-0' style={{ insetInline: c.marginX - 3 }}>
          {sessions.map(({ id }) => {
            const terminal = terminalOf(id);
            return (
              terminal && (
                <div key={id} className={cn('absolute inset-0', id !== current && 'hidden')}>
                  <TerminalPane
                    ref={(handle) => {
                      if (handle) panes.current.set(id, handle);
                      else panes.current.delete(id);
                    }}
                    session={terminal}
                    {...look}
                    fontSize={fontSizeOf(settings.fontSize)}
                    lineHeight={1}
                    cursorWidth={fontSizeOf(settings.fontSize) * 0.15}
                    cursorInactiveStyle={c.cursorStyle}
                    cursorBlink={c.cursorBlinkRate > 0}
                    autoFocus={id === current && !(c.hideKeyboardOnStart && coarse())}
                    avoidKeyboard={false}
                    softKeyboard={settings.softKeyboard}
                    selectionBar='always'
                    selectionActions={[{ label: 'More…', onSelect: () => setDialog({ kind: 'menu' }) }]}
                    onLink={c.openUrlOnTap ? (url) => openUrl(url) : null}
                    onType={onType}
                    onKey={onHardwareKey}
                    onBell={() => ring(c.bell)}
                    onPinch={changeFontSize}
                    onMenu={() => setDialog({ kind: 'menu' })}
                    sideways={(x) => {
                      const box = area.current?.getBoundingClientRect();
                      if (!box || !area.current) return false;
                      return (x - box.left) / (box.width / area.current.offsetWidth || 1) < EDGE;
                    }}
                    label='Terminal'
                  />
                </div>
              )
            );
          })}
        </div>
        <Drawer
          ref={drawer}
          dark={dark}
          onSettings={() => navigate('/settings')}
          onKeyboard={toggleKeyboard}
          onToolbar={toggleToolbar}
          onNew={() => open()}
          onNewNamed={() => setDialog({ kind: 'named' })}
          onRename={(one) => setDialog({ kind: 'rename', session: one })}
          onOpenChange={(isOpen) => !isOpen && pane()?.focus()}
        />
      </div>
      {settings.toolbar && (
        <ExtraKeysBar
          rows={c.extraKeys}
          heightScale={c.toolbarHeight}
          sticky={sticky}
          onKey={onExtraKey}
          onText={(text) => {
            if (session?.ended) remove(session.id);
            else send(text || '\r');
          }}
          onPage={(page) => page === 'keys' && pane()?.focus()}
        />
      )}

      {route.startsWith('/settings') && <Settings path={route} navigate={navigate} back={back} />}
      {route === '/help' && (
        <div className='absolute inset-0 z-30 bg-white'>
          <LivePage url={WIKI} className='h-full w-full' />
        </div>
      )}
      {route === '/report' && report && <Report text={report} back={back} />}

      {installing && <ProgressDialog message='Installing bootstrap packages…' />}
      {asksStorage && <StoragePermission onAnswer={answerStorage} />}
      {dialog?.kind === 'menu' && (
        <ListDialog
          label='Terminal menu'
          onClose={close}
          entries={[
            { key: 'url', label: 'Select URL', onSelect: urls },
            {
              key: 'share',
              label: 'Share transcript',
              onSelect: () => {
                close();
                void share({ title: 'Terminal transcript', text: transcript() });
              }
            },
            {
              key: 'reset',
              label: 'Reset',
              onSelect: () => {
                close();
                pane()?.reset();
                toast('Terminal reset');
              }
            },
            {
              key: 'kill',
              label: `Kill process (${running?.pid ?? 0})`,
              disabled: !running || !!session?.ended,
              onSelect: () => setDialog({ kind: 'kill' })
            },
            { key: 'style', label: 'Style', onSelect: () => setDialog({ kind: 'styling' }) },
            {
              key: 'screen',
              label: 'Keep screen on',
              checked: settings.keepScreenOn,
              onSelect: () => {
                close();
                prefs.set((s) => void (s.keepScreenOn = !s.keepScreenOn));
              }
            },
            {
              key: 'help',
              label: 'Help',
              onSelect: () => {
                close();
                navigate('/help');
              }
            },
            {
              key: 'settings',
              label: 'Settings',
              onSelect: () => {
                close();
                navigate('/settings');
              }
            },
            {
              key: 'report',
              label: 'Report Issue',
              onSelect: () => setDialog({ kind: 'report', transcript: transcript() })
            }
          ]}
        />
      )}
      {dialog?.kind === 'urls' &&
        (dialog.urls.length ? (
          <ListDialog
            title='Click URL to copy or long press to open'
            label='Select URL'
            onClose={close}
            entries={dialog.urls.map((url) => ({
              key: url,
              label: url,
              onSelect: () => {
                close();
                void copyToClipboard(url);
                toast('URL copied to clipboard');
              },
              onHold: () => {
                close();
                openUrl(url);
              }
            }))}
          />
        ) : (
          <AlertDialog label='Select URL' onClose={close}>
            No URL found in the terminal.
          </AlertDialog>
        ))}
      {dialog?.kind === 'kill' && (
        <AlertDialog
          label='Kill process'
          icon={<AlertIcon />}
          title='Really kill this session?'
          onClose={close}
          negative={{ label: 'No', onClick: close }}
          positive={{
            label: 'Yes',
            onClick: () => {
              close();
              if (current) kill(current);
            }
          }}
        />
      )}
      {dialog?.kind === 'styling' && (
        <AlertDialog
          label='Style'
          onClose={close}
          negative={{ label: 'Cancel', onClick: close }}
          positive={{
            label: 'Install',
            onClick: () => {
              close();
              openUrl('https://f-droid.org/en/packages/com.termux.styling/');
            }
          }}
        >
          The Termux:Styling Plugin App is not installed.
        </AlertDialog>
      )}
      {dialog?.kind === 'full' && (
        <AlertDialog
          label='Max terminals reached'
          title='Max terminals reached'
          onClose={close}
          positive={{ label: 'OK', onClick: close }}
        >
          Close down existing ones before creating new.
        </AlertDialog>
      )}
      {dialog?.kind === 'rename' && (
        <TextInputDialog
          title='Set session name'
          initial={dialog.session.name}
          onClose={close}
          positive={{ label: 'Set', run: (name) => rename(dialog.session.id, name) }}
        />
      )}
      {dialog?.kind === 'named' && (
        <TextInputDialog
          title='New named session'
          onClose={close}
          positive={{ label: 'Create', run: (name) => void open({ name }) }}
          neutral={{ label: 'Failsafe', run: (name) => void open({ name, failsafe: true }) }}
        />
      )}
      {dialog?.kind === 'report' && (
        <MessageDialog
          title='Termux Report Issue'
          message='Add termux debug info to report?'
          onClose={close}
          positive={{ label: 'Yes', onClick: () => makeReport(dialog.transcript, true) }}
          negative={{ label: 'No', onClick: () => makeReport(dialog.transcript, false) }}
        />
      )}
    </div>
  );

  function makeReport(text: string, debug: boolean): void {
    close();
    toast('Generating Report');
    setReport(issueText(text, debug));
    navigate('/report');
  }
}

/** Puts a command on the prompt without sending it. Waits for the prompt, or gives up waiting after a while. */
function typeAtPrompt(id: string, command: string, pane: () => TerminalPaneHandle | undefined): void {
  let tries = 0;
  const timer = setInterval(() => {
    const ready = /[$#]$/.test(pane()?.transcript().trimEnd() ?? '');
    if (!ready && ++tries < 80) return;
    clearInterval(timer);
    terminalOf(id)?.input(command.replace(/[\r\n]+$/, ''));
  }, 100);
}
