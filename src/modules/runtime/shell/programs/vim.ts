import { reason, SIGNALS } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { toText } from '../host/streams';
import { decodeKeys, press } from '../tty/keys';
import { clip } from '../tty/width';
import { before, columnOf, language, renderLine, TextBuffer } from './editor';
import { toRegex } from './search';
import type { Program } from '../host/proc';
import type { Key } from '../tty/keys';
import type { Place } from './editor';

type Mode = 'normal' | 'insert' | 'replace' | 'visual' | 'visual-line' | 'command' | 'search';
interface Motion {
  to: Place;
  /** Whole lines, or up to and including the character. */
  kind: 'char' | 'inclusive' | 'line';
}
interface Register {
  text: string;
  lines: boolean;
}
const LABEL: Partial<Record<Mode, string>> = {
  insert: '-- INSERT --',
  replace: '-- REPLACE --',
  visual: '-- VISUAL --',
  'visual-line': '-- VISUAL LINE --'
};
const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

/** A useful part of vim: the everyday normal-mode commands, visual selections, `.`, search and the ex commands people know. */
export const vim: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'RnuNc:O',
    { version: 'V' },
    { args: p.args.filter((a) => !a.startsWith('+')) }
  );
  if (opts.V)
    return p.line(
      'VIM - Vi IMproved 9.1 (2024 Jan 02, compiled Sep 09 2025 07:58:03)\nIncluded patches: 1-16, 647, 678, 697, 1689, 1552\nModified by team+vim@tracker.debian.org'
    );
  const { tty } = p;
  if (!tty || !p.stdout.isTty) throw new Fatal('Vim: Warning: Output is not to a terminal', 1, false);

  let name = rest[0] ?? '';
  let message = '';
  let error = false;
  let text = '';
  if (name) {
    const stat = await p.fs.stat(p.path(name));
    if (stat?.type === 'dir') throw new Fatal(`"${name}" is a directory`, 1, false);
    if (stat) {
      text = toText(await p.fs.read(p.path(name)));
      message = `"${name}" ${text ? text.replace(/\n$/, '').split('\n').length : 0}L, ${stat.size}B`;
    } else message = `"${name}" [New]`;
  }
  let buffer = new TextBuffer(text);
  let mode: Mode = 'normal';
  let numbers = false;
  let highlighting = false;
  let typed = '';
  let count = '';
  let pending: string[] = [];
  let anchor: Place = { row: 0, col: 0 };
  let register: Register = { text: '', lines: false };
  let pattern: { regex: RegExp; backwards: boolean } | null = null;
  let find: { key: string; ch: string } | null = null;
  let done: number | null = null;
  let intro = !name;
  let recording: Key[] = [];
  let last: Key[] = [];
  let replaying = false;
  const commands: string[] = [];
  let historyAt = 0;
  const width = 4;

  const say = (text: string, bad = false): void => {
    message = text;
    error = bad;
  };
  const input = tty.raw(p.job);
  const off = [tty.onResize(() => input.poke()), p.job.trap(SIGNALS.INT, () => tty.input('\x03'))];
  const gutter = (): number => (numbers ? Math.max(3, String(buffer.lines.length).length) + 1 : 0);

  const draw = (): void => {
    const { cols, rows } = tty;
    const height = rows - 1;
    buffer.scroll(height, cols - gutter(), 8);
    const lang = language(name, buffer.lines[0]);
    const visual = mode === 'visual' || mode === 'visual-line';
    const [from, to] = before(anchor, buffer) ? [anchor, buffer] : [buffer, anchor];
    let out = '\x1b[?25l\x1b[H';
    const welcome = [
      'VIM - Vi IMproved',
      '',
      'version 9.1.16',
      'by Bram Moolenaar et al.',
      'Vim is open source and freely distributable',
      '',
      'type  :q<Enter>               to exit         ',
      'type  i                       to insert text  ',
      'type  :wq<Enter>              to save and exit'
    ];
    for (let i = 0; i < height; i++) {
      const row = buffer.top + i;
      const line = buffer.lines[row];
      out += `\x1b[${i + 1};1H`;
      if (line === undefined) {
        const greeting =
          intro && !buffer.dirty ? welcome[i - Math.floor((height - welcome.length) / 2)] : undefined;
        out += greeting
          ? `\x1b[94m~\x1b[0m${' '.repeat(Math.max(0, Math.floor((cols - greeting.length) / 2) - 1))}${greeting}`
          : '\x1b[94m~\x1b[0m';
      } else {
        if (numbers) out += `\x1b[33m${String(row + 1).padStart(gutter() - 1)} \x1b[0m`;
        const marks: [number, number][] = [];
        if (visual && row >= from.row && row <= to.row)
          marks.push(
            mode === 'visual-line'
              ? [0, Math.max(1, line.length)]
              : [row === from.row ? from.col : 0, row === to.row ? to.col + 1 : line.length + 1]
          );
        else if (highlighting && pattern)
          for (const m of line.matchAll(new RegExp(pattern.regex.source, 'g')))
            if (m[0]) marks.push([m.index, m.index + m[0].length]);
        out += renderLine(line || (marks.length && visual ? ' ' : ''), {
          left: buffer.left,
          width: cols - gutter(),
          tab: 8,
          language: lang,
          marks
        });
      }
      out += '\x1b[K';
    }
    out += `\x1b[${rows};1H\x1b[K`;
    if (mode === 'command' || mode === 'search') out += clip(typed, cols - 1);
    else {
      const shown = message || LABEL[mode] || '';
      const total = Math.max(1, buffer.lines.length - height);
      const position =
        buffer.lines.length <= height
          ? 'All'
          : buffer.top === 0
            ? 'Top'
            : buffer.top >= total
              ? 'Bot'
              : `${Math.floor((buffer.top / total) * 100)}%`;
      const ruler = `${`${buffer.row + 1},${buffer.line ? buffer.col + 1 : '0-1'}`.padEnd(14)}${position}`;
      const room = cols - (cols > 50 ? 32 : 19);
      // A long message covers the position.
      const covers = shown.length > room;
      const left = clip(shown, covers ? cols - 1 : room);
      out += error ? `\x1b[41;97m${left}\x1b[0m` : LABEL[mode] === shown ? `\x1b[1m${left}\x1b[0m` : left;
      if (cols > 40 && !covers)
        out += `\x1b[${rows};${cols - 18}H${ruler}${cols > 60 ? `\x1b[${rows};${cols - 28}H${[count, ...pending].join('').slice(-9)}` : ''}`;
    }
    out +=
      mode === 'command' || mode === 'search'
        ? `\x1b[${rows};${Math.min(cols, typed.length + 1)}H`
        : `\x1b[${buffer.row - buffer.top + 1};${gutter() + columnOf(buffer.line, buffer.col, 8) - buffer.left + 1}H`;
    p.out(`${out}\x1b[${mode === 'insert' ? 6 : mode === 'replace' ? 4 : 2} q\x1b[?25h`);
  };

  /* Motions. */
  const wordKind = (ch: string | undefined, big: boolean): number =>
    !ch || /\s/.test(ch) ? 0 : big || /\w/.test(ch) ? 1 : 2;
  const wordForward = (from: Place, big: boolean, end: boolean): Place => {
    let { row, col } = from;
    const at = (): string | undefined => buffer.lines[row][col];
    if (end) {
      for (;;) {
        col++;
        while (col >= buffer.lines[row].length) {
          if (row >= buffer.lines.length - 1) return { row, col: Math.max(0, buffer.lines[row].length - 1) };
          row++;
          col = 0;
        }
        if (wordKind(at(), big) && wordKind(buffer.lines[row][col + 1], big) !== wordKind(at(), big))
          return { row, col };
      }
    }
    const kind = wordKind(at(), big);
    if (kind) while (wordKind(at(), big) === kind) col++;
    for (;;) {
      while (col < buffer.lines[row].length && !wordKind(at(), big)) col++;
      if (col < buffer.lines[row].length) return { row, col };
      if (row >= buffer.lines.length - 1) return { row, col: buffer.lines[row].length };
      row++;
      col = 0;
      if (!buffer.lines[row]) return { row, col: 0 };
    }
  };
  const wordBack = (from: Place, big: boolean): Place => {
    let { row, col } = from;
    for (;;) {
      col--;
      while (col < 0) {
        if (!row) return { row: 0, col: 0 };
        row--;
        if (!buffer.lines[row]) return { row, col: 0 };
        col = buffer.lines[row].length - 1;
      }
      const kind = wordKind(buffer.lines[row][col], big);
      if (kind) {
        while (col > 0 && wordKind(buffer.lines[row][col - 1], big) === kind) col--;
        return { row, col };
      }
    }
  };
  const indentOf = (row: number): number => /^\s*/.exec(buffer.lines[row])?.[0].length ?? 0;
  const matching = (): Place | null => {
    let { row, col } = buffer;
    while (col < buffer.line.length && !/[()[\]{}]/.test(buffer.line[col])) col++;
    const start = buffer.line[col];
    if (!start) return null;
    const forward = start in PAIRS;
    const other = forward ? PAIRS[start] : Object.keys(PAIRS).find((o) => PAIRS[o] === start);
    let depth = 0;
    for (;;) {
      const ch = buffer.lines[row][col];
      if (ch === start) depth++;
      else if (ch === other && !--depth) return { row, col };
      col += forward ? 1 : -1;
      while (col < 0 || col >= buffer.lines[row].length) {
        row += forward ? 1 : -1;
        if (row < 0 || row >= buffer.lines.length) return null;
        col = forward ? 0 : buffer.lines[row].length - 1;
        if (buffer.lines[row].length) break;
      }
    }
  };
  const search = (backwards: boolean): Place | null => {
    if (!pattern) {
      say('E35: No previous regular expression', true);
      return null;
    }
    const hit = buffer.find(pattern.regex, backwards);
    if (!hit) say(`E486: Pattern not found: ${pattern.regex.source}`, true);
    else if (hit.wrapped)
      say(`search hit ${backwards ? 'TOP, continuing at BOTTOM' : 'BOTTOM, continuing at TOP'}`, true);
    highlighting = true;
    return hit;
  };
  const inLine = (key: string, ch: string, n: number): Place | null => {
    const forward = key === 'f' || key === 't';
    let { col } = buffer;
    for (let i = 0; i < n; i++) {
      col = forward
        ? buffer.line.indexOf(ch, col + 1 + (i === 0 && key === 't' && buffer.line[col + 1] === ch ? 1 : 0))
        : buffer.line.lastIndexOf(ch, col - 1);
      if (col < 0) return null;
    }
    return { row: buffer.row, col: key === 't' ? col - 1 : key === 'T' ? col + 1 : col };
  };

  /** Where a motion leads. undefined: more keys are needed. null: it is no motion or fails. */
  const motion = (keys: string[], n: number, counted: boolean): Motion | null | undefined => {
    const [key, more] = keys;
    const { row, col } = buffer;
    const repeat = (step: (from: Place) => Place): Place => {
      let at: Place = { row, col };
      for (let i = 0; i < n; i++) at = step(at);
      return at;
    };
    const height = tty.rows - 1;
    const char = (to: Place | null): Motion | null => to && { to, kind: 'char' };
    const lineTo = (r: number): Motion => ({
      to: { row: Math.max(0, Math.min(buffer.lines.length - 1, r)), col },
      kind: 'line'
    });
    switch (key) {
      case 'h':
      case 'left':
      case 'backspace':
        return char({ row, col: Math.max(0, col - n) });
      case 'l':
      case 'right':
      case ' ':
        return char({ row, col: Math.min(buffer.line.length, col + n) });
      case 'j':
      case 'down':
      case '^n':
        return lineTo(row + n);
      case 'k':
      case 'up':
      case '^p':
        return lineTo(row - n);
      case 'enter':
      case '+': {
        const target = Math.min(buffer.lines.length - 1, row + n);
        return { to: { row: target, col: indentOf(target) }, kind: 'line' };
      }
      case '-': {
        const target = Math.max(0, row - n);
        return { to: { row: target, col: indentOf(target) }, kind: 'line' };
      }
      case '0':
      case 'home':
        return char({ row, col: 0 });
      case '^':
      case '_':
        return char({ row, col: indentOf(row) });
      case '$':
      case 'end': {
        const target = Math.min(buffer.lines.length - 1, row + n - 1);
        return { to: { row: target, col: Math.max(0, buffer.lines[target].length - 1) }, kind: 'inclusive' };
      }
      case 'w':
      case 'W':
        return char(repeat((at) => wordForward(at, key === 'W', false)));
      case 'e':
      case 'E':
        return { to: repeat((at) => wordForward(at, key === 'E', true)), kind: 'inclusive' };
      case 'b':
      case 'B':
        return char(repeat((at) => wordBack(at, key === 'B')));
      case 'G':
        return lineTo(counted ? n - 1 : buffer.lines.length - 1);
      case 'g':
        return more === undefined ? undefined : more === 'g' ? lineTo(counted ? n - 1 : 0) : null;
      case 'H':
        return lineTo(buffer.top);
      case 'M':
        return lineTo(buffer.top + Math.floor(Math.min(height, buffer.lines.length - buffer.top) / 2));
      case 'L':
        return lineTo(buffer.top + height - 1);
      case '{':
      case '}':
        return char(
          repeat((at) => {
            let r = at.row + (key === '}' ? 1 : -1);
            while (r > 0 && r < buffer.lines.length - 1 && buffer.lines[r].trim()) r += key === '}' ? 1 : -1;
            r = Math.max(0, Math.min(buffer.lines.length - 1, r));
            return { row: r, col: key === '}' && r === buffer.lines.length - 1 ? buffer.lines[r].length : 0 };
          })
        );
      case '%': {
        const to = matching();
        return to && { to, kind: 'inclusive' };
      }
      case 'f':
      case 'F':
      case 't':
      case 'T': {
        if (more === undefined) return undefined;
        find = { key, ch: more };
        const to = inLine(key, more, n);
        return to && { to, kind: key === 'f' || key === 't' ? 'inclusive' : 'char' };
      }
      case ';':
      case ',': {
        if (!find) return null;
        const flip: Record<string, string> = { f: 'F', F: 'f', t: 'T', T: 't' };
        const k = key === ';' ? find.key : flip[find.key];
        const to = inLine(k, find.ch, n);
        return to && { to, kind: k === 'f' || k === 't' ? 'inclusive' : 'char' };
      }
      case 'n':
      case 'N':
        return char(search((pattern?.backwards ?? false) !== (key === 'N')));
      case '*':
      case '#': {
        const word = [...buffer.line.matchAll(/\w+/g)].find((m) => m.index + m[0].length > col);
        if (!word) return null;
        pattern = { regex: new RegExp(`\\b${word[0]}\\b`), backwards: key === '#' };
        return char(search(key === '#'));
      }
      case '^d':
      case '^f':
      case 'pagedown':
        return lineTo(row + (key === '^d' ? Math.floor(height / 2) : height - 2));
      case '^u':
      case '^b':
      case 'pageup':
        return lineTo(row - (key === '^u' ? Math.floor(height / 2) : height - 2));
      default:
        return null;
    }
  };
  /** iw aw i" a" i( a( ip ... as a range. */
  const textObject = (around: boolean, key: string): { from: Place; to: Place; lines: boolean } | null => {
    const { row, col, line } = buffer;
    if (key === 'w' || key === 'W') {
      const kind = wordKind(line[col], key === 'W');
      let a = col;
      let b = col;
      while (a > 0 && wordKind(line[a - 1], key === 'W') === kind) a--;
      while (b < line.length && wordKind(line[b], key === 'W') === kind) b++;
      if (around) while (b < line.length && /\s/.test(line[b])) b++;
      return { from: { row, col: a }, to: { row, col: b }, lines: false };
    }
    if (/["'`]/.test(key)) {
      const spots = [...line.matchAll(new RegExp(`(?<!\\\\)${key}`, 'g'))].map((m) => m.index);
      for (let i = 0; i + 1 < spots.length; i += 2)
        if (spots[i + 1] >= col)
          return {
            from: { row, col: spots[i] + (around ? 0 : 1) },
            to: { row, col: spots[i + 1] + (around ? 1 : 0) },
            lines: false
          };
      return null;
    }
    if (key === 'p') {
      let a = row;
      let b = row;
      while (a > 0 && buffer.lines[a - 1].trim()) a--;
      while (b < buffer.lines.length - 1 && buffer.lines[b + 1].trim()) b++;
      if (around) while (b < buffer.lines.length - 1 && !buffer.lines[b + 1].trim()) b++;
      return { from: { row: a, col: 0 }, to: { row: b, col: 0 }, lines: true };
    }
    const open = { b: '(', B: '{', ')': '(', ']': '[', '}': '{' }[key] ?? key;
    const close = PAIRS[open];
    if (!close) return null;
    let depth = 0;
    let r = row;
    let c = col;
    for (;;) {
      const ch = buffer.lines[r][c];
      if (ch === open) {
        if (!depth) break;
        depth--;
      } else if (ch === close && !(r === row && c === col)) depth++;
      c--;
      while (c < 0) {
        if (!r) return null;
        r--;
        c = buffer.lines[r].length - 1;
      }
    }
    const from = { row: r, col: c };
    const keep: Place = { row, col };
    buffer.to(from);
    const to = matching();
    buffer.to(keep);
    return (
      to && {
        from: around ? from : { row: r, col: c + 1 },
        to: around ? { row: to.row, col: to.col + 1 } : to,
        lines: false
      }
    );
  };

  const operate = (operator: string, a: Place, b: Place, lines: boolean): void => {
    const [from, to] = before(a, b) ? [a, b] : [b, a];
    if (operator === 'y') {
      register = lines
        ? { text: `${buffer.lines.slice(from.row, to.row + 1).join('\n')}\n`, lines }
        : { text: buffer.between(from, to), lines };
      buffer.to(lines ? { row: from.row, col: buffer.col } : from);
      if (lines && to.row - from.row >= 2) say(`${to.row - from.row + 1} lines yanked`);
      return;
    }
    buffer.checkpoint();
    buffer.dirty = true;
    if (operator === '>' || operator === '<') {
      for (let r = from.row; r <= to.row; r++)
        buffer.lines[r] =
          operator === '>'
            ? buffer.lines[r]
              ? ' '.repeat(width) + buffer.lines[r]
              : ''
            : buffer.lines[r].replace(new RegExp(`^(\\t| {1,${width}})`), '');
      buffer.to({ row: from.row, col: indentOf(from.row) });
      return;
    }
    if (operator === '~' || operator === 'gu' || operator === 'gU') {
      const end = lines ? { row: to.row, col: buffer.lines[to.row].length } : to;
      const start = lines ? { row: from.row, col: 0 } : from;
      const changed = [...buffer.between(start, end)]
        .map((c) =>
          operator === 'gu'
            ? c.toLowerCase()
            : operator === 'gU'
              ? c.toUpperCase()
              : c === c.toLowerCase()
                ? c.toUpperCase()
                : c.toLowerCase()
        )
        .join('');
      buffer.remove(start, end);
      buffer.insert(changed);
      buffer.to(start);
      return;
    }
    if (lines) {
      const removed = buffer.lines.splice(from.row, to.row - from.row + 1);
      register = { text: `${removed.join('\n')}\n`, lines: true };
      if (operator === 'c') buffer.lines.splice(from.row, 0, /^\s*/.exec(removed[0])?.[0] ?? '');
      if (!buffer.lines.length) buffer.lines.push('');
      buffer.row = Math.min(from.row, buffer.lines.length - 1);
      buffer.to({ row: buffer.row, col: indentOf(buffer.row) });
      if (removed.length > 2) say(`${removed.length} fewer lines`);
    } else register = { text: buffer.remove(from, to), lines: false };
    if (operator === 'c') mode = 'insert';
  };
  const put = (after: boolean, n: number): void => {
    if (!register.text) return;
    buffer.checkpoint();
    if (register.lines) {
      const added = Array.from({ length: n }, () => register.text.replace(/\n$/, '').split('\n')).flat();
      const at = buffer.row + (after ? 1 : 0);
      buffer.lines.splice(at, 0, ...added);
      buffer.dirty = true;
      buffer.to({ row: at, col: indentOf(at) });
      if (added.length > 2) say(`${added.length} more lines`);
      return;
    }
    if (after && buffer.line) buffer.col++;
    buffer.insert(register.text.repeat(n));
    buffer.to({ row: buffer.row, col: Math.max(0, buffer.col - 1) });
  };
  const openLine = (below: boolean): void => {
    buffer.checkpoint();
    const indent = /^\s*/.exec(buffer.line)?.[0] ?? '';
    const at = buffer.row + (below ? 1 : 0);
    buffer.lines.splice(at, 0, indent);
    buffer.dirty = true;
    buffer.to({ row: at, col: indent.length });
    mode = 'insert';
  };

  const save = async (file: string, range?: [number, number]): Promise<boolean> => {
    if (!file) {
      say('E32: No file name', true);
      return false;
    }
    const content = range ? `${buffer.lines.slice(range[0], range[1] + 1).join('\n')}\n` : buffer.text;
    try {
      const isNew = !(await p.fs.exists(p.path(file)));
      await p.fs.write(p.path(file), content);
      if (!name) name = file;
      if (file === name && !range) buffer.markSaved();
      say(
        `"${file}" ${isNew ? '[New] ' : ''}${content ? content.split('\n').length - 1 : 0}L, ${new TextEncoder().encode(content).length}B written`
      );
      return true;
    } catch (cause) {
      say(`"${file}" E212: Can't open file for writing: ${reason(cause)}`, true);
      return false;
    }
  };
  const ex = async (command: string): Promise<void> => {
    let body = command.trim();
    let range: [number, number] | null = null;
    const address = (text: string): number =>
      text === '.'
        ? buffer.row
        : text === '$'
          ? buffer.lines.length - 1
          : text === "'<"
            ? Math.min(anchor.row, buffer.row)
            : text === "'>"
              ? Math.max(anchor.row, buffer.row)
              : Number(text) - 1;
    const spec = /^(%|('[<>]|\.|\$|\d+)(?:,('[<>]|\.|\$|\d+))?)/.exec(body);
    if (spec) {
      range =
        spec[1] === '%' ? [0, buffer.lines.length - 1] : [address(spec[2]), address(spec[3] ?? spec[2])];
      body = body.slice(spec[1].length).trim();
    }
    if (!body) {
      if (range) buffer.to({ row: Math.max(0, Math.min(buffer.lines.length - 1, range[1])), col: 0 });
      return;
    }
    const substitute = /^s(?:ubstitute)?([/#|,])((?:\\.|(?!\1).)*)\1?((?:\\.|(?!\1).)*)\1?([gi&]*)$/.exec(
      body
    );
    if (substitute) {
      const [, , from, to, flags] = substitute;
      let regex: RegExp;
      try {
        regex = from
          ? toRegex(from, 'basic', `${flags.includes('g') ? 'g' : ''}${flags.includes('i') ? 'i' : ''}`)
          : new RegExp(pattern?.regex.source ?? '(?!)', flags.includes('g') ? 'g' : '');
      } catch {
        return say(`E486: Pattern not found: ${from}`, true);
      }
      pattern = { regex: new RegExp(regex.source, regex.flags.replace('g', '')), backwards: false };
      let hits = 0;
      let touched = 0;
      buffer.checkpoint();
      const [a, b] = range ?? [buffer.row, buffer.row];
      for (let r = a; r <= Math.min(b, buffer.lines.length - 1); r++) {
        const next = buffer.lines[r].replace(regex, (...m: (string | number)[]) => {
          hits++;
          return to.replace(/\\([0-9&nt/\\])|&/g, (all, c?: string) =>
            all === '&'
              ? String(m[0])
              : c === 'n'
                ? '\n'
                : c === 't'
                  ? '\t'
                  : c && /\d/.test(c)
                    ? String(m[Number(c)] ?? '')
                    : (c ?? '')
          );
        });
        if (next !== buffer.lines[r]) {
          touched++;
          buffer.lines[r] = next;
          buffer.to({ row: r, col: 0 });
        }
      }
      if (!hits) return say(`E486: Pattern not found: ${from}`, true);
      buffer.lines = buffer.lines.flatMap((l) => l.split('\n'));
      buffer.dirty = true;
      if (hits > 2) say(`${hits} substitutions on ${touched} line${touched === 1 ? '' : 's'}`);
      return;
    }
    const [, word, bang, argument = ''] = /^([a-zA-Z]+|!)(!?)\s*(.*)$/.exec(body) ?? [];
    switch (word) {
      case 'w':
      case 'write':
        await save(argument || name, range ?? undefined);
        return;
      case 'wq':
      case 'x':
      case 'xit':
      case 'wqa':
      case 'xa':
        if (word.startsWith('x') && !buffer.dirty) done = 0;
        else if (await save(argument || name)) done = 0;
        return;
      case 'q':
      case 'quit':
      case 'qa':
      case 'qall':
        if (buffer.dirty && !bang) return say('E37: No write since last change (add ! to override)', true);
        done = 0;
        return;
      case 'cq':
        done = 1;
        return;
      case 'e':
      case 'edit': {
        if (buffer.dirty && !bang) return say('E37: No write since last change (add ! to override)', true);
        const file = argument || name;
        if (!file) return say('E32: No file name', true);
        const content = await p.fs.read(p.path(file)).then(toText, () => null);
        name = file;
        buffer = new TextBuffer(content ?? '');
        return say(
          content === null ? `"${file}" [New]` : `"${file}" ${buffer.lines.length}L, ${content.length}B`
        );
      }
      case 'r':
      case 'read':
        try {
          const content = toText(await p.fs.read(p.path(argument)));
          buffer.checkpoint();
          buffer.lines.splice(buffer.row + 1, 0, ...content.replace(/\n$/, '').split('\n'));
          buffer.dirty = true;
          buffer.to({ row: buffer.row + 1, col: 0 });
        } catch {
          say(`E484: Can't open file ${argument}`, true);
        }
        return;
      case 'set':
      case 'se': {
        if (/^(nu|number)$/.test(argument)) numbers = true;
        else if (/^(nonu|nonumber)$/.test(argument)) numbers = false;
        else if (/^(hls|hlsearch)$/.test(argument)) highlighting = true;
        else if (/^(nohls|nohlsearch)$/.test(argument)) highlighting = false;
        else if (
          !/^(paste|nopaste|et|expandtab|ai|autoindent|mouse|ts|sw|sts|tabstop|shiftwidth|ic|wrap|nowrap|syntax|bg|background)(=.*)?$/.test(
            argument
          )
        )
          say(`E518: Unknown option: ${argument}`, true);
        return;
      }
      case 'noh':
      case 'nohlsearch':
        highlighting = false;
        return;
      case 'syntax':
      case 'syn':
        return;
      case 'd':
      case 'delete':
      case 'y':
      case 'yank':
        operate(
          word[0],
          { row: range?.[0] ?? buffer.row, col: 0 },
          { row: range?.[1] ?? buffer.row, col: 0 },
          true
        );
        return;
      case '!': {
        tty.write('\x1b[?1049l');
        const status = await p.exec(['bash', '-c', `${bang}${argument}`]);
        tty.write(`${status ? `\nshell returned ${status}\n` : ''}\nPress ENTER or type command to continue`);
        await input.read();
        tty.write('\x1b[?1049h');
        return;
      }
      case 'help':
      case 'h':
        return say('E149: Sorry, no help here. i insert, Esc back, :w save, :q quit');
      default:
        say(`E492: Not an editor command: ${command}`, true);
    }
  };

  const enter = (next: Mode): void => {
    if (mode === 'insert' || mode === 'replace') {
      buffer.settle();
      if (next === 'normal') buffer.to({ row: buffer.row, col: Math.max(0, buffer.col - 1) });
    }
    mode = next;
  };

  const normal = async (key: Key): Promise<void> => {
    const k = press(key);
    const visual = mode === 'visual' || mode === 'visual-line';
    if (k === 'escape' || k === '^c') {
      if (visual) mode = 'normal';
      else if (k === '^c') say('Type  :qa!  and press <Enter> to abandon all changes and exit Vim');
      count = '';
      pending = [];
      return;
    }
    if (/^[1-9]$/.test(k) && !/^[fFtTr]$/.test(pending.at(-1) ?? '')) return void (count += k);
    if (k === '0' && count && !pending.length) return void (count += k);
    pending.push(k);
    const n = Number(count || 1);
    const counted = !!count;
    const finish = (): void => {
      count = '';
      pending = [];
    };
    const [first, second] = pending;

    // Operators: an operator, then itself (whole lines), a text object or a motion.
    const operator = first === 'g' && (second === 'u' || second === 'U') ? `g${second}` : first;
    const isOperator = /^([dcy<>]|g[uU])$/.test(operator);
    if (isOperator && !visual) {
      const tail = pending.slice(operator.length === 2 ? 2 : 1);
      if (!tail.length) return;
      const same = tail[0] === operator[operator.length - 1];
      if (same)
        operate(
          operator,
          { row: buffer.row, col: buffer.col },
          { row: Math.min(buffer.lines.length - 1, buffer.row + n - 1), col: buffer.col },
          true
        );
      else if (/^[ia]$/.test(tail[0])) {
        if (tail.length < 2) return;
        const range = textObject(tail[0] === 'a', tail[1]);
        if (range) operate(operator, range.from, range.to, range.lines);
      } else {
        const keys =
          operator === 'c' && /^[wW]$/.test(tail[0]) && /\S/.test(buffer.line[buffer.col] ?? ' ')
            ? [tail[0] === 'w' ? 'e' : 'E']
            : tail;
        const at: Place = { row: buffer.row, col: buffer.col };
        const target = motion(keys, n, counted);
        if (target === undefined) return;
        if (target) {
          let { to } = target;
          if (keys[0] === 'w' && to.row > at.row && operator !== 'c')
            to = { row: to.row - 1, col: buffer.lines[to.row - 1].length };
          if (to.row < at.row || to.row !== at.row || to.col !== at.col || target.kind !== 'char') {
            const [a, b] = before(at, to) ? [at, to] : [to, at];
            operate(
              operator,
              a,
              target.kind === 'inclusive' ? { row: b.row, col: b.col + 1 } : b,
              target.kind === 'line'
            );
          }
        }
      }
      finish();
      remember();
      return;
    }

    if (visual) {
      const lines = mode === 'visual-line';
      const [a, b] = before(anchor, buffer)
        ? [anchor, { row: buffer.row, col: buffer.col }]
        : [{ row: buffer.row, col: buffer.col }, anchor];
      const act: Record<string, string> = {
        d: 'd',
        x: 'd',
        delete: 'd',
        c: 'c',
        s: 'c',
        y: 'y',
        '>': '>',
        '<': '<',
        '~': '~',
        u: 'gu',
        U: 'gU'
      };
      if (act[k] && pending.length === 1) {
        mode = 'normal';
        operate(act[k], a, lines ? b : { row: b.row, col: b.col + 1 }, lines || /[<>]/.test(k));
        finish();
        return;
      }
      if (/^[ia]$/.test(first)) {
        if (!second) return;
        const range = textObject(first === 'a', second);
        if (range) {
          anchor = range.from;
          buffer.to(range.lines ? range.to : { row: range.to.row, col: Math.max(0, range.to.col - 1) });
          if (range.lines) mode = 'visual-line';
        }
        return finish();
      }
      if (k === 'v' || k === 'V') {
        mode = (k === 'v') === (mode === 'visual') ? 'normal' : k === 'v' ? 'visual' : 'visual-line';
        return finish();
      }
      if (k === 'o') {
        const at = { row: buffer.row, col: buffer.col };
        buffer.to(anchor);
        anchor = at;
        return finish();
      }
      if (k === 'p') {
        const kept = register;
        mode = 'normal';
        operate('d', a, lines ? b : { row: b.row, col: b.col + 1 }, lines);
        register = kept;
        put(false, 1);
        return finish();
      }
    }

    const target = motion(pending, n, counted);
    if (target === undefined) return;
    if (target) {
      const { row, col } = target.to;
      if (target.kind === 'line' && !['enter', '+', '-', 'G', 'g'].includes(first)) {
        buffer.row = row;
        buffer.col = Math.min(buffer.want, Math.max(0, buffer.lines[row].length - 1));
      } else buffer.to({ row, col: first === 'G' || first === 'g' ? indentOf(row) : col });
      if (first === '$' || first === 'end') buffer.want = 1e9;
      return finish();
    }

    const change = (work: () => void): void => {
      work();
      remember();
    };
    switch (first) {
      case 'i':
        buffer.checkpoint();
        mode = 'insert';
        break;
      case 'insert':
        buffer.checkpoint();
        mode = 'insert';
        break;
      case 'a':
        buffer.checkpoint();
        if (buffer.line) buffer.to({ row: buffer.row, col: buffer.col + 1 });
        mode = 'insert';
        break;
      case 'I':
        buffer.checkpoint();
        buffer.to({ row: buffer.row, col: indentOf(buffer.row) });
        mode = 'insert';
        break;
      case 'A':
        buffer.checkpoint();
        buffer.to({ row: buffer.row, col: buffer.line.length });
        mode = 'insert';
        break;
      case 'o':
      case 'O':
        openLine(first === 'o');
        break;
      case 'x':
      case 'delete':
        if (buffer.line)
          change(() =>
            operate(
              'd',
              { row: buffer.row, col: buffer.col },
              { row: buffer.row, col: Math.min(buffer.line.length, buffer.col + n) },
              false
            )
          );
        break;
      case 'X':
        if (buffer.col)
          change(() =>
            operate(
              'd',
              { row: buffer.row, col: Math.max(0, buffer.col - n) },
              { row: buffer.row, col: buffer.col },
              false
            )
          );
        break;
      case 's':
        operate(
          'c',
          { row: buffer.row, col: buffer.col },
          { row: buffer.row, col: Math.min(buffer.line.length, buffer.col + n) },
          false
        );
        break;
      case 'S':
        operate('c', buffer, buffer, true);
        break;
      case 'D':
      case 'C':
        change(() =>
          operate(
            first === 'D' ? 'd' : 'c',
            { row: buffer.row, col: buffer.col },
            { row: buffer.row, col: buffer.line.length },
            false
          )
        );
        break;
      case 'Y':
        operate(
          'y',
          { row: buffer.row, col: 0 },
          { row: Math.min(buffer.lines.length - 1, buffer.row + n - 1), col: 0 },
          true
        );
        break;
      case 'p':
      case 'P':
        change(() => put(first === 'p', n));
        break;
      case 'r':
        if (second === undefined) return;
        if (buffer.line.length >= buffer.col + n && second.length === 1)
          change(() => {
            buffer.checkpoint();
            const at = { row: buffer.row, col: buffer.col };
            buffer.remove(at, { row: at.row, col: at.col + n });
            buffer.insert(second.repeat(n));
            buffer.to({ row: at.row, col: at.col + n - 1 });
          });
        break;
      case 'R':
        buffer.checkpoint();
        mode = 'replace';
        break;
      case 'J':
        change(() => {
          buffer.checkpoint();
          for (let i = 0; i < Math.max(1, n - 1) && buffer.row < buffer.lines.length - 1; i++) {
            const next = buffer.lines[buffer.row + 1].trim();
            const at = buffer.line.trimEnd().length;
            buffer.lines.splice(buffer.row, 2, buffer.line.trimEnd() + (next && at ? ' ' : '') + next);
            buffer.to({ row: buffer.row, col: at });
            buffer.dirty = true;
          }
        });
        break;
      case '~':
        if (buffer.line)
          change(() => {
            const at = Math.min(buffer.line.length, buffer.col + n);
            operate('~', { row: buffer.row, col: buffer.col }, { row: buffer.row, col: at }, false);
            buffer.to({ row: buffer.row, col: at });
          });
        break;
      case 'u':
        say(buffer.undo() ? '1 change; before #1' : 'Already at oldest change');
        break;
      case '^r':
        say(buffer.redo() ? '1 change; after #1' : 'Already at newest change');
        break;
      case 'v':
      case 'V':
        anchor = { row: buffer.row, col: buffer.col };
        mode = first === 'v' ? 'visual' : 'visual-line';
        break;
      case ':':
        mode = 'command';
        typed = visual ? ":'<,'>" : ':';
        historyAt = commands.length;
        break;
      case '/':
      case '?':
        mode = 'search';
        typed = first;
        break;
      case '.': {
        const keys = [...last];
        finish();
        replaying = true;
        for (const again of keys) await handle(again);
        replaying = false;
        break;
      }
      case 'Z':
        if (!second) return;
        if (second === 'Z') await ex('x');
        else if (second === 'Q') done = 0;
        break;
      case 'z':
        if (!second) return;
        buffer.top = Math.max(
          0,
          buffer.row -
            (second === 't' || second === 'enter'
              ? 0
              : second === 'b'
                ? tty.rows - 2
                : Math.floor((tty.rows - 1) / 2))
        );
        break;
      case '^l':
        p.out('\x1b[2J');
        break;
      case '^g':
        say(
          `"${name || '[No Name]'}"${buffer.dirty ? ' [Modified]' : ''} ${buffer.lines.length} lines --${Math.round(((buffer.row + 1) / buffer.lines.length) * 100)}%--`
        );
        break;
      case '^z':
        break;
      case 'paste':
        buffer.checkpoint();
        buffer.insert(key.ch);
        break;
    }
    finish();
  };
  /** Keeps the keys of a finished change for `.`. */
  function remember(): void {
    if (mode === 'insert' || mode === 'replace') return;
    if (!replaying) last = [...recording];
    recording = [];
  }

  const insert = (key: Key): void => {
    const k = press(key);
    switch (k) {
      case 'escape':
      case '^c':
        enter('normal');
        remember();
        return;
      case 'backspace':
      case '^h':
        return buffer.backspace();
      case 'delete':
        return buffer.deleteForward();
      case 'enter':
      case '^m':
        return buffer.insert(`\n${/^\s*/.exec(buffer.line.slice(0, buffer.col))?.[0] ?? ''}`);
      case 'tab':
        return buffer.insert(
          /\.(py|ya?ml|js|ts|json|sh)$/.test(name) ? ' '.repeat(width - (buffer.col % width)) : '\t'
        );
      case '^w':
        return void buffer.remove(
          { row: buffer.row, col: buffer.line.slice(0, buffer.col).replace(/\S+\s*$|\s+$/, '').length },
          { row: buffer.row, col: buffer.col }
        );
      case '^u':
        return void buffer.remove({ row: buffer.row, col: 0 }, { row: buffer.row, col: buffer.col });
      case 'up':
        return buffer.vertical(-1);
      case 'down':
        return buffer.vertical(1);
      case 'left':
        return buffer.to({ row: buffer.row, col: Math.max(0, buffer.col - 1) });
      case 'right':
        return buffer.to({ row: buffer.row, col: Math.min(buffer.line.length, buffer.col + 1) });
      case 'home':
        return buffer.to({ row: buffer.row, col: 0 });
      case 'end':
        return buffer.to({ row: buffer.row, col: buffer.line.length });
      case 'pageup':
        return buffer.vertical(-(tty.rows - 3));
      case 'pagedown':
        return buffer.vertical(tty.rows - 3);
    }
    if (key.name === 'paste') return buffer.insert(key.ch);
    if (key.name !== 'char' || key.ctrl) return;
    if (mode === 'replace' && buffer.col < buffer.line.length) buffer.deleteForward();
    buffer.insert(key.ch);
  };

  const lineEntry = async (key: Key): Promise<void> => {
    const k = press(key);
    if (k === 'escape' || k === '^c' || (k === 'backspace' && typed.length === 1)) {
      mode = 'normal';
      return;
    }
    if (k === 'backspace') typed = typed.slice(0, -1);
    else if (k === '^u') typed = typed[0];
    else if (mode === 'command' && (k === 'up' || k === 'down')) {
      historyAt = Math.max(0, Math.min(commands.length, historyAt + (k === 'up' ? -1 : 1)));
      typed = `:${commands[historyAt] ?? ''}`;
    } else if (k === 'enter') {
      const body = typed.slice(1);
      const searching = mode === 'search';
      const backwards = typed[0] === '?';
      mode = 'normal';
      if (!searching) {
        if (body) commands.push(body);
        return ex(body);
      }
      if (body)
        try {
          pattern = { regex: toRegex(body, 'basic'), backwards };
        } catch {
          return say(`E486: Pattern not found: ${body}`, true);
        }
      const hit = search(backwards);
      if (hit) buffer.to(hit);
    } else if (key.name === 'paste' || (key.name === 'char' && !key.ctrl))
      typed += key.ch.replace(/\n/g, ' ');
  };
  async function handle(key: Key): Promise<void> {
    if (mode === 'command' || mode === 'search') return lineEntry(key);
    if (!replaying) {
      if (mode === 'normal' && !pending.length && !count) recording = [];
      recording.push(key);
    }
    if (mode === 'insert' || mode === 'replace') insert(key);
    else {
      if (message) say('');
      await normal(key);
    }
    if (mode !== 'insert' && mode !== 'replace' && (mode as Mode) !== 'command')
      buffer.clamp(mode === 'normal' ? Math.max(0, buffer.line.length - 1) : buffer.line.length);
  }

  const start = p.args.find((a) => a.startsWith('+'));
  if (start) {
    const row = start === '+' ? buffer.lines.length : Number(start.slice(1));
    if (row) buffer.to({ row: Math.min(buffer.lines.length, row) - 1, col: 0 });
    else if (start.startsWith('+/')) pattern = { regex: toRegex(start.slice(2), 'basic'), backwards: false };
  }
  p.out('\x1b[?1049h\x1b[?2004h');
  try {
    while (done === null) {
      draw();
      const data = await input.read();
      if (data === null) return 1;
      // A quick Esc and the next key arrive together, like an Alt chord.
      const keys = decodeKeys(data).flatMap((k) =>
        k.alt ? [...decodeKeys('\x1b'), { ...k, alt: false }] : [k]
      );
      for (const key of keys) {
        if (done !== null) break;
        await handle(key);
        if (LABEL[mode]) {
          intro = false;
          if ((mode as Mode) === 'insert') say('');
        }
      }
    }
    return done;
  } finally {
    input.close();
    off.forEach((f) => f());
    tty.write('\x1b[?2004l\x1b[0 q\x1b[?25h\x1b[?1049l');
  }
};
