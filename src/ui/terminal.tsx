import { lazy, Suspense } from 'react';
import type { ReactNode, Ref } from 'react';
import type { TerminalSession } from '@/contracts/runtime';
import type { FindOptions, FindResult } from './terminal/search';
import type { SelectionAction } from './terminal/selection';
import type { TerminalTheme } from './terminal/themes';

export { ANDROID_MONO, CONSOLE_MONO } from './terminal/fonts';
export { CONSOLE_DARK, VSCODE_DARK, VSCODE_LIGHT, XTERM_COLORS } from './terminal/themes';
export { copyToClipboard, readClipboard } from './terminal/clipboard';
export { findUrls } from './terminal/links';
export { useKeyboardInset } from './terminal/keyboard-inset';
export type { FindOptions, FindResult, SelectionAction, TerminalTheme };

/** What the app around a terminal can do with it, through `ref`. */
export interface TerminalPaneHandle {
  focus: () => void;
  blur: () => void;
  focused: () => boolean;
  /** Types like a keyboard: passes `onType` and scrolls to the prompt. */
  type: (data: string) => void;
  /** Pastes text, or the clipboard: as one block where the program understands bracketed paste. */
  paste: (text?: string) => Promise<void>;
  /** Copies the selection and drops it. Returns the text, '' when nothing was selected. */
  copy: () => string;
  clearSelection: () => void;
  /** Everything still in the scrollback. `joined` (default) puts wrapped lines back together. */
  transcript: (joined?: boolean) => string;
  /** Back to sane settings after a program left a mess; what is on the screen stays. */
  reset: () => void;
  scroll: (lines: number) => void;
  find: (query: string, options?: FindOptions) => FindResult;
  openFind: () => void;
  modes: () => { cursorKeys: boolean; fullScreen: boolean };
}

export interface TerminalPaneProps {
  /** From `service('terminals').open(…)`. Changing it switches the pane to the other session. */
  session: TerminalSession;
  /** Colours; ready-made: CONSOLE_DARK (default), VSCODE_DARK, VSCODE_LIGHT, XTERM_COLORS. */
  theme?: TerminalTheme;
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
  cursorStyle?: 'block' | 'underline' | 'bar';
  /** px, of a bar cursor; 1 unless given. */
  cursorWidth?: number;
  /** How the cursor looks while something else has the focus. */
  cursorInactiveStyle?: 'outline' | 'block' | 'bar' | 'underline' | 'none';
  cursorBlink?: boolean;
  /** Lines kept above the screen; 10,000 unless given. */
  scrollback?: number;
  autoFocus?: boolean;
  /** False: a real phone's on-screen keyboard stays away, whatever has the focus. */
  softKeyboard?: boolean;
  /** Makes room for a real phone's on-screen keyboard. Switch off when the app around it does. */
  avoidKeyboard?: boolean;
  /** Ctrl+Shift+F searches the scrollback. */
  findable?: boolean;
  /** Android's floating Copy/Paste bar: after a long press (`touch`), or for every selection. */
  selectionBar?: 'touch' | 'always';
  /** More entries for that bar, after Copy and Paste. */
  selectionActions?: SelectionAction[];
  /** A tap or click on an address. Opens Chrome unless given; `null` makes addresses plain text. */
  onLink?: ((url: string) => void) | null;
  /** Changes keystrokes on their way to the program; null holds them back. */
  onType?: (data: string) => string | null;
  /** First look at a hardware key (keydown and keyup). Return true when it was used up. */
  onKey?: (event: KeyboardEvent) => boolean;
  /** A tap that hit no link and ended no selection. */
  onTap?: () => void;
  onBell?: () => void;
  /** Two fingers moved apart (1) or together (-1) by one step. */
  onPinch?: (step: 1 | -1) => void;
  /** Right-click, in client coordinates. Without it the browser's own menu offers copy and paste. */
  onMenu?: (point: { x: number; y: number }) => void;
  /** Sideways swipes that start at this x (client px) are left alone, for a drawer. */
  sideways?: (x: number) => boolean;
  onCopied?: (text: string) => void;
  /** A selection appeared or went away. */
  onSelecting?: (selecting: boolean) => void;
  className?: string;
  /** Name for screen readers. */
  label?: string;
  ref?: Ref<TerminalPaneHandle>;
}

const View = lazy(() => import('./terminal/view'));

/**
 * The window of a terminal session: xterm.js, loaded when it is first needed. It fills its parent and tells the
 * session its size. Closing the window does not end the session; call `session.close()` for that.
 *
 *   const [session] = useState(() => service('terminals').open({ machineId, volume, cwd: '/workspace', user, host }));
 *   <TerminalPane session={session} theme={VSCODE_DARK} fontSize={14} autoFocus />
 *
 * Built in: replay of what happened while no window showed the session, 10,000 lines of scrollback, mouse and touch
 * selection, Ctrl+C with a selection (or Ctrl+Shift+C) copies, Ctrl+V and Ctrl+Shift+V paste (in full-screen programs
 * only the latter), addresses open in Chrome, Ctrl+Shift+F finds, on-screen keyboards, and the zoom of the phone.
 */
export function TerminalPane({
  fallback,
  ...props
}: TerminalPaneProps & { fallback?: ReactNode }): React.JSX.Element {
  return (
    <Suspense
      fallback={
        fallback ?? (
          <div className='h-full w-full' style={{ background: props.theme?.background ?? '#000000' }} />
        )
      }
    >
      <View {...props} />
    </Suspense>
  );
}
