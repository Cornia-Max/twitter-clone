import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import '@xterm/xterm/css/xterm.css';
import { openUrl } from '@/os/api';
import { copyToClipboard, readClipboard } from './clipboard';
import { FindBar } from './find-bar';
import { CONSOLE_MONO, loadTerminalFont } from './fonts';
import { useKeyboardInset } from './keyboard-inset';
import { TerminalScreen } from './screen';
import { findInTerminal } from './search';
import { SelectionLayer } from './selection';
import { CONSOLE_DARK } from './themes';
import type { TerminalPaneProps } from '../terminal';
import type { ScreenHooks, ScreenSelection } from './screen';

const openLink = (url: string): void => openUrl(url);

/** See `TerminalPane` in src/ui/terminal.tsx. */
export default function TerminalView({
  session,
  theme = CONSOLE_DARK,
  fontFamily = CONSOLE_MONO,
  fontSize = 13,
  lineHeight,
  cursorStyle,
  cursorWidth,
  cursorInactiveStyle,
  cursorBlink = true,
  scrollback,
  autoFocus,
  softKeyboard = true,
  avoidKeyboard = true,
  findable = true,
  selectionBar = 'touch',
  selectionActions,
  onLink = openLink,
  onType,
  onKey,
  onTap,
  onBell,
  onPinch,
  onMenu,
  sideways,
  onCopied,
  onSelecting,
  className,
  label = 'Terminal',
  ref
}: TerminalPaneProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const screen = useRef<TerminalScreen | null>(null);
  const [ready, setReady] = useState<TerminalScreen | null>(null);
  const [finding, setFinding] = useState(false);
  const [selection, setSelection] = useState<{
    at: ScreenSelection;
    byTouch: boolean;
    view: string;
    width: number;
    height: number;
  } | null>(null);
  const pointer = useRef('');
  const covered = useKeyboardInset(root);

  const look = {
    theme,
    fontFamily,
    fontSize,
    lineHeight,
    cursorStyle,
    cursorWidth,
    cursorInactiveStyle,
    cursorBlink,
    scrollback
  };
  const lookKey = JSON.stringify(look);

  const hooks = useRef<ScreenHooks>({});
  const latest = useRef({ look, autoFocus, onCopied });
  const showSelection = useCallback((): void => {
    const current = screen.current;
    const box = host.current;
    if (!current || !box) return;
    const at = current.selection;
    setSelection((before) => {
      if (!at) return null;
      const byTouch = before ? before.byTouch : pointer.current !== 'mouse';
      const view = `${current.term.buffer.active.viewportY} ${at.start.x},${at.start.y} ${at.end.x},${at.end.y} ${current.cell.width}`;
      if (before?.view === view) return before;
      return { at, byTouch, view, width: box.clientWidth, height: box.clientHeight };
    });
  }, []);
  useLayoutEffect(() => {
    latest.current = { look, autoFocus, onCopied };
    hooks.current = {
      onType,
      onLink: onLink ?? undefined,
      onTap,
      onBell,
      onPinch,
      onMenu,
      sideways,
      mouseHold: selectionBar === 'always',
      onView: showSelection,
      onKey: (event) => {
        if (onKey?.(event)) return true;
        const find = event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'f';
        if (!findable || !find) return false;
        if (event.type === 'keydown') setFinding(true);
        return true;
      }
    };
  });

  useEffect(() => {
    let gone = false;
    const { fontFamily: family, fontSize: size } = latest.current.look;
    void loadTerminalFont(family, size).then(() => {
      if (gone || !host.current) return;
      const made = new TerminalScreen(host.current, session, latest.current.look, () => hooks.current);
      made.onCopy = (text) => {
        void copyToClipboard(text);
        latest.current.onCopied?.(text);
      };
      screen.current = made;
      setReady(made);
      if (latest.current.autoFocus) made.term.focus();
    });
    return () => {
      gone = true;
      screen.current?.dispose();
      screen.current = null;
      setReady(null);
      setSelection(null);
      setFinding(false);
    };
  }, [session]);

  useEffect(() => {
    void loadTerminalFont(latest.current.look.fontFamily, latest.current.look.fontSize).then(() =>
      screen.current?.setLook(latest.current.look)
    );
  }, [lookKey]);

  useEffect(() => {
    const field = screen.current?.term.textarea;
    if (field) field.inputMode = softKeyboard ? 'text' : 'none';
  }, [ready, softKeyboard]);

  const selecting = !!selection;
  useEffect(() => onSelecting?.(selecting), [selecting, onSelecting]);

  const paste = useCallback(async (text?: string): Promise<void> => {
    const content = text ?? (await readClipboard());
    if (content) screen.current?.term.paste(content);
  }, []);
  useImperativeHandle(
    ref,
    () => ({
      focus: () => screen.current?.term.focus(),
      blur: () => screen.current?.term.blur(),
      focused: () => !!screen.current && document.activeElement === screen.current.term.textarea,
      type: (data) => screen.current?.type(data),
      paste,
      copy: () => screen.current?.copySelection() ?? '',
      clearSelection: () => screen.current?.term.clearSelection(),
      transcript: (joined) => screen.current?.transcript(joined) ?? '',
      reset: () => screen.current?.reset(),
      scroll: (lines) => screen.current?.term.scrollLines(lines),
      find: (query, options) =>
        screen.current ? findInTerminal(screen.current.term, query, options) : { index: 0, total: 0 },
      openFind: () => setFinding(true),
      modes: () => ({
        cursorKeys: !!screen.current?.term.modes.applicationCursorKeysMode,
        fullScreen: screen.current?.term.buffer.active.type === 'alternate'
      })
    }),
    [paste]
  );

  const showBar = selection && ready && !finding && (selectionBar === 'always' || selection.byTouch);
  return (
    <div
      ref={root}
      role='group'
      aria-label={label}
      data-terminal={session.id}
      className={cn('relative h-full min-h-0 w-full min-w-0 overflow-hidden', className)}
      style={{ background: theme.background, paddingBottom: avoidKeyboard ? covered : undefined }}
      onPointerDownCapture={(event) => (pointer.current = event.pointerType)}
    >
      <div className='relative h-full w-full'>
        <div ref={host} className='absolute inset-0' />
        {showBar && (
          <SelectionLayer
            screen={ready}
            selection={selection.at}
            width={selection.width}
            height={selection.height}
            actions={[
              {
                label: 'Copy',
                onSelect: (text) => {
                  void copyToClipboard(text);
                  onCopied?.(text);
                }
              },
              { label: 'Paste', onSelect: () => void paste() },
              ...(selectionActions ?? [])
            ]}
          />
        )}
      </div>
      {finding && ready && (
        <FindBar
          screen={ready}
          onClose={() => {
            setFinding(false);
            // The match stays selected where a selection is only a colour; elsewhere it would bring up the bar.
            if (selectionBar === 'always') ready.term.clearSelection();
            ready.term.focus();
          }}
        />
      )}
    </div>
  );
}
