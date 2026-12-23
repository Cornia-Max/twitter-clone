import { Terminal } from '@xterm/xterm';
import { linksAt } from './links';
import { attachSoftInput } from './soft-input';
import { attachTouch } from './touch';
import type { ITerminalOptions } from '@xterm/xterm';
import type { TerminalSession } from '@/contracts/runtime';
import type { TerminalLink } from './links';
import type { TerminalTheme } from './themes';

export interface ScreenLook {
  theme: TerminalTheme;
  fontFamily: string;
  /** px of the page the terminal is in. */
  fontSize: number;
  lineHeight?: number;
  cursorStyle?: 'block' | 'underline' | 'bar';
  /** px, of a bar. */
  cursorWidth?: number;
  cursorInactiveStyle?: ITerminalOptions['cursorInactiveStyle'];
  cursorBlink?: boolean;
  scrollback?: number;
}

export interface ScreenHooks {
  /** Changes what is typed or pasted on its way to the program; null keeps it back. */
  onType?: (data: string) => string | null;
  /** First look at a hardware key. Return true when it was used up. */
  onKey?: (event: KeyboardEvent) => boolean;
  /** A tap or click on an address. Without it links are not active. */
  onLink?: (url: string) => void;
  onTap?: () => void;
  onBell?: () => void;
  /** Fingers pinched one step. */
  onPinch?: (step: 1 | -1) => void;
  /** Right-click. Without it the browser shows its own menu, which can copy and paste. */
  onMenu?: (point: { x: number; y: number }) => void;
  /** The mouse was held still: select the word, like a finger does. */
  mouseHold?: boolean;
  /** Finger movements sideways that start at this x (client px) are left to the app around the terminal. */
  sideways?: (x: number) => boolean;
  onView?: () => void;
}

/** A selection as rows of the buffer and columns, end exclusive, with where it is on the screen in page px. */
export interface ScreenSelection {
  start: { x: number; y: number };
  end: { x: number; y: number };
  text: string;
}

interface Cell {
  width: number;
  height: number;
}
/** xterm.js has no public way to ask for the size of a cell; its own fit addon reads the same field. */
interface Internals {
  _core?: { _renderService?: { dimensions: { css: { cell: Cell } } } };
}

/** One xterm.js instance drawing one session: size, scale, touch, on-screen keyboard, links and selection. */
export class TerminalScreen {
  readonly term: Terminal;
  private readonly frame: HTMLDivElement;
  private scale = 1;
  private lastPointer = '';
  /** The window has been measured: hidden, or before its font is there, it has no size. */
  private measured = false;
  private replaying = false;
  private remainder = 0;
  private readonly cleanups: (() => void)[] = [];

  constructor(
    private readonly host: HTMLElement,
    readonly session: TerminalSession,
    private look: ScreenLook,
    private readonly hooks: () => ScreenHooks
  ) {
    this.frame = document.createElement('div');
    this.frame.style.cssText = 'position:absolute;top:0;left:0;overflow:hidden';
    host.append(this.frame);
    this.measureScale();
    this.term = new Terminal({
      ...this.options(),
      cols: 80,
      rows: 24,
      allowProposedApi: true,
      macOptionIsMeta: true,
      rightClickSelectsWord: false,
      linkHandler: { activate: (_event, url) => this.hooks().onLink?.(url) }
    });
    this.term.open(this.frame);
    // xterm hides the cursor until the first focus or the end of a full-screen program.
    this.term.write('\x1b[?47l');
    this.prepareField();
    this.fit();
    this.wire();
  }

  private options(): ITerminalOptions {
    const { theme, fontFamily, fontSize, lineHeight = 1 } = this.look;
    return {
      theme: { scrollbarSliderBackground: '#ffffff66', overviewRulerBorder: '#00000000', ...theme },
      fontFamily,
      fontSize: fontSize * this.scale,
      lineHeight,
      cursorStyle: this.look.cursorStyle ?? 'block',
      cursorInactiveStyle: this.look.cursorInactiveStyle ?? 'outline',
      cursorWidth: Math.max(1, Math.round((this.look.cursorWidth ?? 1) * this.scale)),
      cursorBlink: this.look.cursorBlink ?? false,
      scrollback: this.look.scrollback ?? 10_000,
      overviewRuler: { width: Math.max(1, Math.round(4 * this.scale)) }
    };
  }

  setLook(look: ScreenLook): void {
    this.look = look;
    Object.assign(this.term.options, this.options());
    this.fit();
  }

  /**
   * The simulated phone is drawn with CSS zoom, and xterm mistakes that for a smaller screen when it looks for the cell
   * under the mouse. So the terminal itself is not zoomed: it gets a larger or smaller font instead.
   */
  private measureScale(): boolean {
    const zoom = (this.host as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const changed = Math.abs(zoom - this.scale) > 0.001;
    this.scale = zoom;
    this.frame.style.zoom = String(1 / zoom);
    this.frame.style.width = `${this.host.clientWidth * zoom}px`;
    this.frame.style.height = `${this.host.clientHeight * zoom}px`;
    return changed;
  }

  /** Cell size in px of the page around the terminal. */
  get cell(): Cell {
    const cell = (this.term as unknown as Internals)._core?._renderService?.dimensions.css.cell;
    return { width: (cell?.width ?? 0) / this.scale, height: (cell?.height ?? 0) / this.scale };
  }

  /** As many columns and rows as fit. */
  fit(): void {
    if (!this.host.clientWidth || !this.host.clientHeight) return;
    if (this.measureScale()) this.term.options.fontSize = this.look.fontSize * this.scale;
    const { width, height } = this.cell;
    if (!width || !height) return;
    const cols = Math.max(4, Math.floor(this.host.clientWidth / width + 0.01));
    const rows = Math.max(2, Math.floor(this.host.clientHeight / height + 0.01));
    if (cols !== this.term.cols || rows !== this.term.rows) this.term.resize(cols, rows);
    if (!this.measured) this.session.resize(cols, rows);
    this.measured = true;
    this.hooks().onView?.();
  }

  private prepareField(): void {
    const field = this.term.textarea;
    if (!field) return;
    // 16 px keeps Safari from zooming in when the field takes the focus.
    field.style.fontSize = '16px';
    field.setAttribute('autocomplete', 'off');
    field.setAttribute('autocorrect', 'off');
    field.setAttribute('autocapitalize', 'none');
    field.setAttribute('spellcheck', 'false');
    field.setAttribute('enterkeyhint', 'enter');
    field.setAttribute('data-gramm', 'false');
  }

  /** The player types on glass: no hardware keyboard has been used since the last touch. */
  private onGlass(): boolean {
    return this.lastPointer ? this.lastPointer !== 'mouse' : matchMedia('(pointer: coarse)').matches;
  }

  type(data: string): void {
    const text = this.hooks().onType ? this.hooks().onType?.(data) : data;
    if (!text) return;
    this.session.input(text);
    this.term.scrollToBottom();
  }

  private wire(): void {
    const { term, frame, cleanups } = this;
    const add = <K extends keyof HTMLElementEventMap>(
      type: K,
      listener: (event: HTMLElementEventMap[K]) => void,
      capture = true
    ): void => {
      frame.addEventListener(type, listener, capture);
      cleanups.push(() => frame.removeEventListener(type, listener, capture));
    };

    // Answers to questions in old output ("where is the cursor?") must not reach the program now running.
    this.replaying = true;
    const detach = this.session.attach({
      cols: term.cols,
      rows: term.rows,
      measured: this.measured,
      write: (data) => term.write(data)
    });
    term.write('', () => (this.replaying = false));
    cleanups.push(detach);

    const watching = [
      term.onData((data) => !this.replaying && this.type(data)),
      term.onBinary((data) => !this.replaying && this.session.input(data)),
      term.onResize(({ cols, rows }) => this.session.resize(cols, rows)),
      term.onBell(() => !this.replaying && this.hooks().onBell?.()),
      term.onSelectionChange(() => this.hooks().onView?.()),
      term.onScroll(() => this.hooks().onView?.()),
      term.onRender(() => term.hasSelection() && this.hooks().onView?.()),
      term.registerLinkProvider({
        provideLinks: (row, report) => {
          if (!this.hooks().onLink) return report(undefined);
          report(
            linksAt(term, row - 1).map(({ url, start, end }) => ({
              text: url,
              range: { start: { x: start.x + 1, y: start.y + 1 }, end: { x: end.x, y: end.y + 1 } },
              activate: () => this.hooks().onLink?.(url)
            }))
          );
        }
      })
    ];
    cleanups.push(() => watching.forEach((one) => one.dispose()));

    term.attachCustomKeyEventHandler((event) => this.keyAllowed(event));
    add('pointerdown', (event) => (this.lastPointer = event.pointerType));
    add('contextmenu', (event) => {
      const { onMenu } = this.hooks();
      if (this.lastPointer !== 'mouse' || onMenu) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (this.lastPointer === 'mouse') onMenu?.({ x: event.clientX, y: event.clientY });
    });
    this.watchMouseHold(add);
    if (term.textarea)
      cleanups.push(
        attachSoftInput(frame, term.textarea, {
          active: () => this.onGlass(),
          send: (data) => this.type(data)
        })
      );
    frame.style.touchAction = 'none';
    cleanups.push(
      attachTouch(frame, {
        scroll: (dy, x, y) => this.scrollBy(dy, x, y),
        glides: () => !this.programScrolls(),
        tap: (x, y) => this.tap(x, y),
        hold: (x, y) => this.selectWord(x, y),
        pinch: (step) => this.hooks().onPinch?.(step),
        sideways: (x) => this.hooks().sideways?.(x) ?? false
      })
    );

    const observer = new ResizeObserver(() => this.fit());
    observer.observe(this.host);
    const refit = (): void => this.fit();
    window.addEventListener('resize', refit);
    cleanups.push(() => {
      observer.disconnect();
      window.removeEventListener('resize', refit);
    });
  }

  private keyAllowed(event: KeyboardEvent): boolean {
    if (event.type === 'keydown') this.lastPointer = event.keyCode === 229 ? this.lastPointer : 'mouse';
    if (this.hooks().onKey?.(event)) {
      event.preventDefault();
      return false;
    }
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey && !event.altKey && !event.metaKey;
    if (mod && key === 'c' && this.term.hasSelection()) {
      // With something selected Ctrl+C means copy, as in every desktop terminal's friendlier setting.
      if (event.type === 'keydown') {
        this.copySelection();
        event.preventDefault();
      }
      return false;
    }
    // The browser's own paste follows. In full-screen programs Ctrl+V is theirs; Ctrl+Shift+V always pastes.
    if (mod && key === 'v' && (event.shiftKey || this.term.buffer.active.type === 'normal')) return false;
    return !(mod && event.shiftKey && key === 'c');
  }

  /** The program on the screen scrolls by itself: it asked for the mouse, or fills the screen. */
  private programScrolls(): boolean {
    return this.term.modes.mouseTrackingMode !== 'none' || this.term.buffer.active.type === 'alternate';
  }

  private scrollBy(dy: number, x: number, y: number): boolean {
    const { height } = this.cell;
    this.remainder += dy / this.scale / height;
    const lines = Math.trunc(this.remainder);
    if (!lines) return true;
    this.remainder -= lines;
    if (this.programScrolls()) {
      const wheel = {
        deltaY: Math.sign(lines),
        deltaMode: 1,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true
      };
      for (let i = 0; i < Math.abs(lines); i++)
        this.term.element?.dispatchEvent(new WheelEvent('wheel', wheel));
      return true;
    }
    const { viewportY } = this.term.buffer.active;
    this.term.scrollLines(lines);
    return this.term.buffer.active.viewportY !== viewportY || Math.abs(lines) < 1;
  }

  get bounds(): DOMRect {
    return (this.term.element ?? this.frame).getBoundingClientRect();
  }

  /** The cell under a point: column and row of the buffer. */
  cellAt(clientX: number, clientY: number): { x: number; y: number } {
    const box = this.bounds;
    const { width, height } = this.cell;
    const clamp = (value: number, max: number): number => Math.max(0, Math.min(max, value));
    return {
      x: clamp(Math.floor((clientX - box.left) / this.scale / width), this.term.cols - 1),
      y:
        this.term.buffer.active.viewportY +
        clamp(Math.floor((clientY - box.top) / this.scale / height), this.term.rows - 1)
    };
  }

  private linkUnder(x: number, y: number): TerminalLink | undefined {
    const at = this.cellAt(x, y);
    const place = ({ x: column, y: row }: { x: number; y: number }): number => row * this.term.cols + column;
    return linksAt(this.term, at.y).find(
      (link) => place(link.start) <= place(at) && place(at) < place(link.end)
    );
  }

  private tap(x: number, y: number): void {
    const { onLink, onTap } = this.hooks();
    if (this.term.hasSelection()) return this.term.clearSelection();
    const link = onLink && this.linkUnder(x, y);
    if (link) return onLink(link.url);
    if (this.term.modes.mouseTrackingMode !== 'none') {
      const screen = this.term.element?.querySelector('.xterm-screen') ?? this.term.element;
      const at = { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true };
      screen?.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
      screen?.dispatchEvent(new MouseEvent('mouseup', at));
    }
    this.term.focus();
    onTap?.();
  }

  private watchMouseHold(
    add: <K extends keyof HTMLElementEventMap>(
      type: K,
      listener: (event: HTMLElementEventMap[K]) => void
    ) => void
  ): void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let from = { x: 0, y: 0 };
    add('mousedown', (event) => {
      clearTimeout(timer);
      if (event.button || !this.hooks().mouseHold || this.term.modes.mouseTrackingMode !== 'none') return;
      from = { x: event.clientX, y: event.clientY };
      timer = setTimeout(() => this.selectWord(from.x, from.y), 450);
    });
    add('mousemove', (event) => {
      if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) clearTimeout(timer);
    });
    add('mouseup', () => clearTimeout(timer));
    this.cleanups.push(() => clearTimeout(timer));
  }

  /** Everything around a point up to the next space, as Android's terminals do. */
  selectWord(clientX: number, clientY: number): void {
    const { x, y } = this.cellAt(clientX, clientY);
    const line = this.term.buffer.active.getLine(y);
    const filled = (column: number): boolean => {
      const cell = line?.getCell(column);
      return !!cell && (cell.getWidth() === 0 || !!cell.getChars().trim());
    };
    let from = x;
    let to = x;
    if (filled(x)) {
      while (from > 0 && filled(from - 1)) from--;
      while (to < this.term.cols - 1 && filled(to + 1)) to++;
    }
    this.term.select(from, y, to - from + 1);
  }

  /** Moves one end of the selection to the cell under a point; the ends never cross. */
  moveSelection(end: 'start' | 'end', clientX: number, clientY: number): void {
    const now = this.term.getSelectionPosition();
    if (!now) return;
    const box = this.bounds;
    if (clientY < box.top + 4) this.term.scrollLines(-1);
    else if (clientY > box.bottom - 4) this.term.scrollLines(1);
    const { cols } = this.term;
    const at = this.cellAt(clientX, clientY);
    let from = now.start.y * cols + now.start.x;
    let to = now.end.y * cols + now.end.x;
    if (end === 'start') from = Math.min(at.y * cols + at.x, to - 1);
    else to = Math.max(at.y * cols + at.x + 1, from + 1);
    this.term.select(from % cols, Math.floor(from / cols), to - from);
  }

  get selection(): ScreenSelection | null {
    const position = this.term.getSelectionPosition();
    // Blank cells count: Paste and the menu are offered there too.
    return position ? { ...position, text: this.term.getSelection() } : null;
  }

  copySelection(): string {
    const text = this.term.getSelection();
    if (text) this.onCopy?.(text);
    this.term.clearSelection();
    return text;
  }
  onCopy?: (text: string) => void;

  /** The whole scrollback as text; wrapped lines are joined unless `joined` is false. */
  transcript(joined = true): string {
    const buffer = this.term.buffer.normal;
    let text = '';
    for (let y = 0; y < buffer.length; y++) {
      const line = buffer.getLine(y);
      const wraps = joined && buffer.getLine(y + 1)?.isWrapped;
      text += `${line?.translateToString(!wraps) ?? ''}${wraps ? '' : '\n'}`;
    }
    return text.trimEnd();
  }

  /** Back to sane settings after a program left the terminal in a mess. What is on the screen stays. */
  reset(): void {
    this.term.write(
      '\x1b[!p\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?25h\x1b[?7h\x1b[?1l\x1b>\x1b(B\x1b)B\x0f\x1b[0m'
    );
  }

  dispose(): void {
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.term.dispose();
    this.frame.remove();
  }
}
