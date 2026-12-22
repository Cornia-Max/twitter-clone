import { decodeKeys, plainRun } from './keys';
import { charWidth, textWidth } from './width';
import type { Key } from './keys';
import type { Job } from '../host/job';
import type { Tty } from './tty';

export interface Completion {
  /** Where in the line the completed word starts. */
  start: number;
  /** Full replacements for the word, already quoted. */
  options: string[];
  /** Short names to list; same order. */
  labels: string[];
  /** Added after a unique match: ' ' or '' (directories). */
  suffix: (option: string) => string;
}

export interface ReadlineOptions {
  history: string[];
  complete?: (line: string, cursor: number) => Promise<Completion | null>;
  /** Prefilled text. */
  initial?: string;
  /** Editing ends when this job dies. */
  job?: Job;
}

const WORD = /[A-Za-z0-9_]/;

/**
 * GNU-readline-like line editor. Returns the line, null for Ctrl-D on an empty line, or 'interrupt' for Ctrl-C.
 * Prompt escapes \[ \] must already be resolved to \x01 \x02.
 */
export async function readline(
  tty: Tty,
  prompt: string,
  { history, complete, initial = '', job }: ReadlineOptions
): Promise<string | null | { interrupted: true }> {
  const shown = prompt.replace(/[\x01\x02]/g, '');
  const head = shown.slice(0, shown.lastIndexOf('\n') + 1);
  const tail = shown.slice(head.length);
  let chars = [...initial];
  let cursor = chars.length;
  let row = 0;
  let killed = '';
  let position = history.length;
  let draft = '';
  let tabs = 0;
  let search: { query: string; at: number; failing: boolean } | null = null;

  const raw = tty.raw(job ?? null);
  tty.write(`\x1b[?2004h${head}`);

  /** Where the cursor ends up behind this text; `starts` collects where each row begins. */
  const place = (
    text: string[],
    from: number,
    until = text.length,
    starts?: number[]
  ): { row: number; col: number } => {
    let r = 0;
    let c = from;
    for (let i = 0; i < until; i++) {
      const ch = text[i];
      const w = ch === '\n' ? 0 : ch === '\t' ? Math.min(8 - (c % 8), tty.cols - c) : charWidth(ch);
      if (ch === '\n') {
        r++;
        c = 0;
        starts?.push(i + 1);
      } else if (c + w > tty.cols) {
        r++;
        c = w;
        starts?.push(i);
      } else c += w;
    }
    if (c >= tty.cols) {
      r++;
      c = 0;
      starts?.push(until);
    }
    return { row: r, col: c };
  };
  /** Tabs as the blanks they stand for: a line that wraps would swallow them. */
  const shownText = (text: string[], from: number): string => {
    if (!text.includes('\t')) return text.join('');
    let c = from;
    let out = '';
    for (const ch of text) {
      if (ch === '\t') {
        const w = Math.min(8 - (c % 8), Math.max(0, tty.cols - c));
        out += ' '.repeat(w);
        c += w;
        continue;
      }
      out += ch;
      const w = ch === '\n' ? -c : charWidth(ch);
      c = c + w > tty.cols ? w : c + w;
    }
    return out;
  };
  /** The text went out once in full; when it is longer than the screen, only what is visible is drawn again. */
  let tall = false;

  const paint = (): void => {
    let label = tail;
    let text = chars;
    let at = cursor;
    if (search) {
      label = `(${search.failing ? 'failed ' : ''}reverse-i-search)\`${search.query}': `;
      text = [...(history[search.at] ?? '')];
      at = Math.max(0, (history[search.at] ?? '').lastIndexOf(search.query));
    }
    const start = textWidth(label) % tty.cols;
    const labelRows = Math.floor(textWidth(label) / tty.cols);
    const starts: number[] = [0];
    const end = place(text, start, text.length, starts);
    const here = at === text.length ? end : place(text, start, at);
    const total = labelRows + end.row + 1;
    if (tall && total > tty.rows) {
      // The rows around the cursor, as many as fit.
      const first = Math.max(0, Math.min(here.row - (tty.rows >> 1), end.row - tty.rows + 1));
      const last = Math.min(end.row, first + tty.rows - 1);
      const lead = first ? '' : label;
      const visible = text.slice(starts[first], starts[last + 1] ?? text.length);
      while (visible.at(-1) === '\n') visible.pop();
      tty.write(
        `\x1b[H\x1b[J${lead}${shownText(visible, first ? 0 : start)}\x1b[${here.row - first + 1 + (first ? 0 : labelRows)};${here.col + 1}H`
      );
      row = Math.min(tty.rows - 1, here.row - first);
      bottom = last - here.row;
      return;
    }
    tall = total > tty.rows;
    const out = [row ? `\x1b[${row}A` : '', '\r\x1b[J', label, shownText(text, start)];
    if (end.col === 0 && end.row > 0 && text.at(-1) !== '\n') out.push('\r\n');
    const up = end.row - here.row;
    if (up) out.push(`\x1b[${up}A`);
    out.push('\r', here.col ? `\x1b[${here.col}C` : '');
    row = labelRows + here.row;
    bottom = up;
    tty.write(out.join(''));
  };
  /** Rows of text below the cursor. */
  let bottom = 0;
  const toEnd = (): void => {
    if (bottom > 0) tty.write(`\x1b[${bottom}B`);
    bottom = 0;
  };
  const set = (text: string): void => {
    chars = [...text];
    cursor = chars.length;
  };
  const insert = (text: string): void => {
    const added = [...text];
    // A pasted script can be longer than a call takes arguments.
    if (added.length < 1000) chars.splice(cursor, 0, ...added);
    else chars = chars.slice(0, cursor).concat(added, chars.slice(cursor));
    cursor += added.length;
  };
  const wordLeft = (blank = false): number => {
    const isWord = (ch: string): boolean => (blank ? !/\s/.test(ch) : WORD.test(ch));
    let at = cursor;
    while (at > 0 && !isWord(chars[at - 1])) at--;
    while (at > 0 && isWord(chars[at - 1])) at--;
    return at;
  };
  const wordRight = (): number => {
    let at = cursor;
    while (at < chars.length && !WORD.test(chars[at])) at++;
    while (at < chars.length && WORD.test(chars[at])) at++;
    return at;
  };
  const kill = (from: number, to: number): void => {
    killed = chars.slice(from, to).join('');
    chars.splice(from, to - from);
    cursor = from;
  };
  const recall = (to: number): void => {
    if (to < 0 || to > history.length) return tty.write('\x07');
    if (position === history.length) draft = chars.join('');
    position = to;
    set(to === history.length ? draft : history[to]);
  };
  const find = (from: number): void => {
    if (!search) return;
    for (let i = Math.min(from, history.length - 1); i >= 0; i--)
      if (history[i].includes(search.query)) {
        search.at = i;
        search.failing = false;
        return;
      }
    search.failing = true;
  };

  const tab = async (): Promise<void> => {
    if (!complete) return insert('\t');
    const result = await complete(chars.slice(0, cursor).join(''), cursor);
    if (!result?.options.length) return tty.write('\x07');
    const { start, options, labels, suffix } = result;
    const typed = chars.slice(start, cursor).join('');
    let common = options[0];
    for (const option of options) while (!option.startsWith(common)) common = common.slice(0, -1);
    if (options.length === 1 || common.length > typed.length) {
      chars.splice(start, cursor - start, ...common);
      cursor = start + [...common].length;
      if (options.length === 1) {
        const extra = suffix(options[0]);
        if (!(extra === ' ' && chars[cursor] === ' ')) insert(extra);
        else cursor++;
      }
      tabs = 0;
      return;
    }
    if (++tabs < 2) return tty.write('\x07');
    toEnd();
    tty.write(`\r\n${columns(labels, tty.cols)}`);
    row = 0;
  };

  let pasted = false;
  const entered = (): string => {
    const text = chars.join('');
    // The line break at the end of what was pasted is the one of Enter.
    return pasted && text.endsWith('\n') ? text.slice(0, -1) : text;
  };

  const press = async (key: Key): Promise<string | null | { interrupted: true } | void> => {
    if (key.name !== 'tab') tabs = 0;
    const chord = key.name === 'char' && (key.ctrl || key.alt);
    if (search) {
      if (key.name === 'char' && !chord) {
        search.query += key.ch;
        find(search.at);
        return;
      }
      if (key.name === 'backspace') {
        search.query = search.query.slice(0, -1);
        find(history.length - 1);
        return;
      }
      if (key.ctrl && key.ch === 'r') return find(search.at - 1);
      if (key.ctrl && (key.ch === 'g' || key.ch === 'c')) {
        search = null;
        if (key.ch === 'g') return;
      } else {
        const at = Math.max(0, (history[search.at] ?? '').lastIndexOf(search.query));
        if (!search.failing || history[search.at]?.includes(search.query)) {
          position = search.at;
          set(history[search.at] ?? '');
          cursor = at;
        }
        search = null;
        if (key.name === 'escape') return;
      }
    }
    if (chord && key.ctrl)
      switch (key.ch) {
        case 'a':
          cursor = 0;
          return;
        case 'e':
          cursor = chars.length;
          return;
        case 'b':
          cursor = Math.max(0, cursor - 1);
          return;
        case 'f':
          cursor = Math.min(chars.length, cursor + 1);
          return;
        case 'k':
          return kill(cursor, chars.length);
        case 'u':
          return kill(0, cursor);
        case 'w':
          return kill(wordLeft(true), cursor);
        case 'y':
          return insert(killed);
        case 't':
          if (cursor > 0 && chars.length > 1) {
            const at = Math.min(cursor, chars.length - 1);
            [chars[at - 1], chars[at]] = [chars[at], chars[at - 1]];
            cursor = at + 1;
          }
          return;
        case 'p':
          return recall(position - 1);
        case 'n':
          return recall(position + 1);
        case 'h':
          return press({ ...key, name: 'backspace', ctrl: false });
        case 'l':
          tty.write('\x1b[H\x1b[2J');
          row = 0;
          return;
        case 'r':
          search = { query: '', at: history.length - 1, failing: false };
          return;
        case 'c':
          toEnd();
          tty.write('^C\r\n');
          return { interrupted: true };
        case 'd':
          if (!chars.length) return null;
          chars.splice(cursor, 1);
          return;
        case 'j':
        case 'm':
          return entered();
        default:
          return;
      }
    if (chord && key.alt)
      switch (key.ch.toLowerCase()) {
        case 'b':
          cursor = wordLeft();
          return;
        case 'f':
          cursor = wordRight();
          return;
        case 'd':
          return kill(cursor, wordRight());
        case 'u':
        case 'l':
        case 'c': {
          const end = wordRight();
          for (let i = cursor, first = true; i < end; i++) {
            const upper = key.ch === 'u' || (key.ch === 'c' && first);
            chars[i] = upper ? chars[i].toUpperCase() : chars[i].toLowerCase();
            if (WORD.test(chars[i])) first = false;
          }
          cursor = end;
          return;
        }
        case '.':
        case '_': {
          const last = history.at(-1)?.trim().split(/\s+/).at(-1);
          if (last) insert(last);
          return;
        }
        default:
          return;
      }
    switch (key.name) {
      case 'enter':
        return entered();
      case 'char':
        return insert(key.ch);
      case 'paste':
        pasted = true;
        return insert(key.ch.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''));
      case 'backspace':
        if (key.alt) return kill(wordLeft(), cursor);
        if (cursor > 0) chars.splice(--cursor, 1);
        return;
      case 'delete':
        chars.splice(cursor, 1);
        return;
      case 'left':
        cursor = key.ctrl || key.alt ? wordLeft() : Math.max(0, cursor - 1);
        return;
      case 'right':
        cursor = key.ctrl || key.alt ? wordRight() : Math.min(chars.length, cursor + 1);
        return;
      case 'home':
        cursor = 0;
        return;
      case 'end':
        cursor = chars.length;
        return;
      case 'up':
        return recall(position - 1);
      case 'down':
        return recall(position + 1);
      case 'tab':
        return tab();
      default:
        return;
    }
  };

  const stopResize = tty.onResize(paint);
  try {
    paint();
    for (;;) {
      let data = await raw.read();
      if (data === null) return null;
      // A paste that arrives in pieces belongs together.
      while (data.lastIndexOf('\x1b[200~') > data.lastIndexOf('\x1b[201~')) {
        const more = await raw.read(2000);
        if (!more) break;
        data += more;
      }
      for (let at = 0; at < data.length;) {
        const run = search ? '' : plainRun(data, at);
        if (run.length > 1) {
          tabs = 0;
          insert(run);
          at += run.length;
          continue;
        }
        const [key] = decodeKeys(data.slice(at), 1);
        at += key.raw.length;
        const outcome = await press(key);
        if (outcome === undefined) continue;
        const rest = data.slice(at);
        if (typeof outcome === 'string') {
          paint();
          toEnd();
          tty.write('\r\n');
        } else if (outcome === null) tty.write('\r\n');
        if (rest) queueMicrotask(() => tty.input(rest));
        return outcome;
      }
      paint();
    }
  } finally {
    stopResize();
    raw.close();
    tty.write('\x1b[?2004l');
    tty.column = 0;
  }
}

/** Names in columns, filled downwards, like ls and bash completion. */
export function columns(names: string[], width: number, gap = 2): string {
  if (!names.length) return '';
  const widths = names.map(textWidth);
  for (let rows = 1; ; rows++) {
    const cols: number[] = [];
    for (let i = 0; i < names.length; i += rows) cols.push(Math.max(...widths.slice(i, i + rows)) + gap);
    if (cols.reduce((a, b) => a + b, 0) - gap > width && rows < names.length) continue;
    const lines = [];
    for (let r = 0; r < Math.min(rows, names.length); r++) {
      let line = '';
      for (let c = 0; c * rows + r < names.length; c++) {
        const i = c * rows + r;
        const last = (c + 1) * rows + r >= names.length;
        line += names[i] + (last ? '' : ' '.repeat(Math.max(1, cols[c] - widths[i])));
      }
      lines.push(line);
    }
    return `${lines.join('\n')}\n`;
  }
}
