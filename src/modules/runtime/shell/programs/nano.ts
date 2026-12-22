import { reason, SIGNALS } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { toText } from '../host/streams';
import { decodeKeys, press } from '../tty/keys';
import { clip, padEnd, textWidth } from '../tty/width';
import { before, columnOf, language, renderLine, TextBuffer } from './editor';
import type { Program } from '../host/proc';
import type { Key } from '../tty/keys';
import type { Place } from './editor';

const HELP: [string, string][] = [
  ['^G', 'Help'],
  ['^X', 'Exit'],
  ['^O', 'Write Out'],
  ['^R', 'Read File'],
  ['^W', 'Where Is'],
  ['^\\', 'Replace'],
  ['^K', 'Cut'],
  ['^U', 'Paste'],
  ['^T', 'Execute'],
  ['^J', 'Justify'],
  ['^C', 'Location'],
  ['^/', 'Go To Line'],
  ['M-U', 'Undo'],
  ['M-E', 'Redo'],
  ['M-A', 'Set Mark'],
  ['M-6', 'Copy']
];
const GUIDE = `Main nano help text

 The nano editor is designed to emulate the functionality and ease-of-use of
 the UW Pico text editor.  There are four main sections of the editor.  The top
 line shows the program version, the current filename being edited, and whether
 or not the file has been modified.  Next is the main editor window showing the
 file being edited.  The status line is the third line from the bottom and
 shows important messages.

 Shortcuts are written as follows: Control-key sequences are notated with a '^'
 and can be entered with the Ctrl key.  Meta-key sequences are notated with 'M-'
 and can be entered using either the Alt or Esc key.

 ^G                     Display this help text
 ^X                     Close the current buffer / Exit from nano
 ^O                     Write the current buffer (or the marked region) to disk
 ^S                     Save file without prompting
 ^R                     Insert another file into current buffer
 ^W                     Search forward for a string
 M-W                    Search next occurrence forward
 ^\\                     Replace a string
 ^K                     Cut current line (or marked region)
 ^U                     Paste the contents of cutbuffer
 M-6                    Copy current line (or marked region)
 M-A                    Mark text starting from the cursor position
 M-U                    Undo the last operation
 M-E                    Redo the last undone operation
 ^C                     Report cursor position
 ^/                     Go to line and column number
 ^A  ^E                 Go to beginning / end of current line
 ^Y  ^V                 Go one screenful up / down
 M-\\  M-/               Go to the first / last line of the file
 ^D  ^H                 Delete the character under / left of the cursor
 M-N                    Toggle line numbers`;

/** nano 7.2. */
export const nano: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'lvBcET:imuwKLAxNSZ',
    { linenumbers: 'l', view: 'v', version: 'V', 'tabsize:': 'T', nowrap: 'w' },
    { args: p.args.filter((a) => !/^\+\d/.test(a)) }
  );
  if (opts.V || p.args[0] === '-V')
    return p.line(
      ' GNU nano, version 7.2\n (C) 2023 the Free Software Foundation and various contributors\n Compiled options: --enable-utf8'
    );
  const { tty } = p;
  if (!tty || !p.stdout.isTty || !p.stdin.isTty)
    throw new Fatal(
      p.stdin.isTty ? 'Error opening terminal: unknown.' : 'Standard input is not a terminal',
      1,
      false
    );

  let name = rest[0] ?? '';
  let message = '';
  let text = '';
  if (name) {
    const stat = await p.fs.stat(p.path(name));
    if (stat?.type === 'dir') throw new Fatal(`"${name}" is a directory`, 1, false);
    if (stat) {
      text = toText(await p.fs.read(p.path(name)));
      const count = text ? text.replace(/\n$/, '').split('\n').length : 0;
      message = `Read ${count} line${count === 1 ? '' : 's'}`;
    } else
      message = (await p.fs.isDir(p.path(name).replace(/\/[^/]*$/, '') || '/'))
        ? 'New File'
        : `Directory '${name.replace(/\/[^/]*$/, '')}' does not exist`;
  }
  const buffer = new TextBuffer(text);
  const line = p.args.find((a) => /^\+\d/.test(a));
  if (line) {
    const [r, c = 1] = line.slice(1).split(',').map(Number);
    buffer.row = r - 1;
    buffer.col = c - 1;
    buffer.clamp();
  }
  const tab = Number(opts.T ?? 8) || 8;
  let numbers = !!opts.l;
  let mark: Place | null = null;
  let cut = '';
  let cutting = false;
  let search = '';
  let done = false;
  let help = false;
  let prompt = null as { label: string; text: string; at: number; keys: [string, string][] } | null;

  const input = tty.raw(p.job);
  const off = [tty.onResize(() => input.poke()), p.job.trap(SIGNALS.INT, () => tty.input('\x03'))];
  const gutter = (): number => (numbers ? String(buffer.lines.length).length + 2 : 0);

  const draw = (): void => {
    const { cols, rows } = tty;
    const height = Math.max(1, rows - 4);
    const width = cols - gutter();
    if (!help) buffer.scroll(height, width, tab, true);
    const title = help ? 'Main nano help text' : name || 'New Buffer';
    const head = '  GNU nano 7.2';
    const state = buffer.dirty && !help ? 'Modified ' : '';
    const middle = clip(title, Math.max(1, cols - head.length - state.length - 2));
    const pad = Math.max(1, Math.floor((cols - textWidth(middle)) / 2) - head.length);
    let out = `\x1b[?25l\x1b[H\x1b[7m${padEnd(`${head}${' '.repeat(pad)}${middle}`, cols - state.length)}${state}\x1b[0m\x1b[K`;
    const lang = help ? '' : language(name, buffer.lines[0]);
    const source = help ? GUIDE.split('\n') : buffer.lines;
    const top = help ? helpTop : buffer.top;
    const [from, to] = mark ? (before(mark, buffer) ? [mark, buffer] : [buffer, mark]) : [null, null];
    for (let i = 0; i < height; i++) {
      const row = top + i;
      const content = source[row];
      out += `\x1b[${i + 2};1H`;
      if (content !== undefined) {
        if (numbers && !help) out += `\x1b[7m${String(row + 1).padStart(gutter() - 1)}\x1b[0m `;
        const marks: [number, number][] =
          from && to && row >= from.row && row <= to.row
            ? [[row === from.row ? from.col : 0, row === to.row ? to.col : content.length + 1]]
            : [];
        out += renderLine(content, {
          left: !help && row === buffer.row ? buffer.left : 0,
          width,
          tab,
          language: lang,
          marks
        });
      }
      out += '\x1b[K';
    }
    out += `\x1b[${rows - 2};1H\x1b[K`;
    if (prompt) out += `\x1b[7m${padEnd(clip(`${prompt.label}${prompt.text}`, cols), cols)}\x1b[0m`;
    else if (message)
      out += `${' '.repeat(Math.max(0, Math.floor((cols - message.length - 4) / 2)))}\x1b[7m[ ${clip(message, cols - 4)} ]\x1b[0m`;
    const shown: [string, string][] = prompt
      ? prompt.keys
      : help
        ? [
            ['^X', 'Close'],
            ['^V', 'Next Page'],
            ['^Y', 'Prev Page']
          ]
        : HELP;
    const perRow = Math.max(2, Math.min(Math.ceil(shown.length / 2), Math.floor(cols / 16)));
    const cell = Math.floor(cols / perRow);
    for (const r of [0, 1]) {
      out += `\x1b[${rows - 1 + r};1H\x1b[K`;
      for (let c = 0; c < perRow; c++) {
        const entry = shown[c * 2 + r];
        if (entry)
          out += clip(`\x1b[7m${entry[0]}\x1b[0m ${entry[1].padEnd(cell - entry[0].length - 1)}`, cell);
      }
    }
    if (prompt)
      out += `\x1b[${rows - 2};${Math.min(cols, textWidth(prompt.label) + textWidth(prompt.text.slice(0, prompt.at)) + 1)}H\x1b[?25h`;
    else if (!help)
      out += `\x1b[${buffer.row - buffer.top + 2};${gutter() + columnOf(buffer.line, buffer.col, tab) - buffer.left + 1}H\x1b[?25h`;
    p.out(out);
  };
  let helpTop = 0;

  const queue: Key[] = [];
  const next = async (): Promise<Key | null> => {
    while (!queue.length) {
      draw();
      const data = await input.read();
      if (data === null) return null;
      queue.push(...decodeKeys(data));
    }
    return queue.shift() ?? null;
  };
  /** One-line question at the bottom. null when cancelled. */
  const ask = async (
    label: string,
    initial = '',
    keys: [string, string][] = [
      ['^G', 'Help'],
      ['^C', 'Cancel']
    ]
  ): Promise<string | null> => {
    prompt = { label, text: initial, at: initial.length, keys };
    message = '';
    try {
      for (;;) {
        const key = await next();
        if (!key) return null;
        const k = press(key);
        const { text: t, at }: { text: string; at: number } = prompt;
        if (k === 'enter') return t;
        if (k === '^c' || k === 'escape') return null;
        if (k === 'backspace' && at)
          prompt = { ...prompt, text: t.slice(0, at - 1) + t.slice(at), at: at - 1 };
        else if (k === 'delete') prompt = { ...prompt, text: t.slice(0, at) + t.slice(at + 1) };
        else if (k === 'left' || k === '^b') prompt.at = Math.max(0, at - 1);
        else if (k === 'right' || k === '^f') prompt.at = Math.min(t.length, at + 1);
        else if (k === 'home' || k === '^a') prompt.at = 0;
        else if (k === 'end' || k === '^e') prompt.at = t.length;
        else if (k === '^k') prompt = { ...prompt, text: t.slice(0, at) };
        else if (key.name === 'paste' || (key.name === 'char' && !key.ctrl && !key.alt)) {
          const typed = key.ch.replace(/\n/g, ' ');
          prompt = { ...prompt, text: t.slice(0, at) + typed + t.slice(at), at: at + typed.length };
        }
      }
    } finally {
      prompt = null;
    }
  };
  const yesNo = async (
    label: string,
    keys: [string, string][] = [
      [' Y', 'Yes'],
      [' N', 'No'],
      ['^C', 'Cancel']
    ]
  ): Promise<string | null> => {
    prompt = { label: `${label} `, text: '', at: 0, keys };
    try {
      for (;;) {
        const key = await next();
        if (!key) return null;
        const k = press(key).toLowerCase();
        if (k === '^c' || k === 'escape') return null;
        if (k === 'y' || k === 'n' || k === 'a') return k;
      }
    } finally {
      prompt = null;
    }
  };
  const write = async (file: string): Promise<boolean> => {
    if (opts.v) {
      message = 'Key is invalid in view mode';
      return false;
    }
    try {
      await p.fs.write(p.path(file), buffer.text);
      buffer.markSaved();
      name = file;
      const n = buffer.text ? buffer.lines.length : 0;
      message = `Wrote ${n} line${n === 1 ? '' : 's'}`;
      return true;
    } catch (error) {
      message = `Error writing ${file}: ${reason(error)}`;
      return false;
    }
  };
  const writeOut = async (): Promise<boolean> => {
    const file = await ask('File Name to Write: ', name, [
      ['^G', 'Help'],
      ['^C', 'Cancel'],
      ['M-D', 'DOS Format'],
      ['M-A', 'Append']
    ]);
    if (file === null || !file) {
      message = 'Cancelled';
      return false;
    }
    if (
      file !== name &&
      (await p.fs.exists(p.path(file))) &&
      (await yesNo(`File "${file}" exists; OVERWRITE?`)) !== 'y'
    ) {
      message = 'Cancelled';
      return false;
    }
    return write(file);
  };
  const seek = (pattern: string): boolean => {
    const hit = buffer.find(new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    if (!hit) {
      message = `"${pattern}" not found`;
      return false;
    }
    buffer.to(hit);
    if (hit.wrapped) message = 'Search Wrapped';
    return true;
  };
  const wordAt = (forward: boolean): void => {
    if (forward) {
      const match = /^\w*\W*/.exec(buffer.line.slice(buffer.col));
      if (buffer.col >= buffer.line.length && buffer.row < buffer.lines.length - 1)
        buffer.to({ row: buffer.row + 1, col: 0 });
      else buffer.to({ row: buffer.row, col: buffer.col + (match?.[0].length ?? 0) });
    } else if (!buffer.col && buffer.row)
      buffer.to({ row: buffer.row - 1, col: buffer.lines[buffer.row - 1].length });
    else
      buffer.to({
        row: buffer.row,
        col: buffer.line.slice(0, buffer.col).replace(/\w+\W*$|\W+$/, '').length
      });
  };

  p.out('\x1b[?1049h\x1b[?2004h');
  try {
    while (!done) {
      const key = await next();
      if (!key) return 0;
      const k =
        key.ctrl && key.name === 'left' ? 'M-b' : key.ctrl && key.name === 'right' ? 'M-f' : press(key);
      message = '';
      if (help) {
        const page = tty.rows - 5;
        const most = Math.max(0, GUIDE.split('\n').length - page);
        if (['^x', 'q', '^g', 'escape'].includes(k)) help = false;
        else
          helpTop = Math.max(
            0,
            Math.min(
              most,
              helpTop +
                ({
                  down: 1,
                  '^n': 1,
                  up: -1,
                  '^p': -1,
                  '^v': page,
                  pagedown: page,
                  ' ': page,
                  '^y': -page,
                  pageup: -page
                }[k] ?? 0)
            )
          );
        continue;
      }
      const height = Math.max(1, tty.rows - 4);
      const keep = k === '^k';
      if (!keep) cutting = false;
      switch (k) {
        case '^x':
          if (buffer.dirty && !opts.v) {
            const answer = await yesNo('Save modified buffer?');
            if (answer === null) {
              message = 'Cancelled';
              break;
            }
            if (answer === 'y' && !(await writeOut())) break;
          }
          done = true;
          break;
        case '^o':
          await writeOut();
          break;
        case '^s':
          if (name) await write(name);
          else await writeOut();
          break;
        case '^g':
        case 'f1':
          help = true;
          helpTop = 0;
          break;
        case '^r': {
          const file = await ask('File to insert [from ./]: ');
          if (!file) {
            message = 'Cancelled';
            break;
          }
          try {
            const more = toText(await p.fs.read(p.path(file)));
            buffer.checkpoint();
            buffer.insert(more);
            message = `Read ${more.split('\n').length - 1} lines`;
          } catch (error) {
            message = `Error reading ${file}: ${reason(error)}`;
          }
          break;
        }
        case '^w':
        case '^f': {
          if (k === '^f') {
            if (buffer.col < buffer.line.length) buffer.to({ row: buffer.row, col: buffer.col + 1 });
            break;
          }
          const wanted = await ask(`Search${search ? ` [${search}]` : ''}: `, '', [
            ['^G', 'Help'],
            ['^C', 'Cancel'],
            ['M-C', 'Case Sens'],
            ['M-R', 'Reg.exp.']
          ]);
          if (wanted === null) message = 'Cancelled';
          else if (wanted || search) seek((search = wanted || search));
          break;
        }
        case 'M-w':
          if (search) seek(search);
          else message = 'No current search pattern';
          break;
        case '^\\':
        case 'M-r': {
          const from = await ask(`Search (to replace)${search ? ` [${search}]` : ''}: `);
          if (from === null || !(from || search)) {
            message = 'Cancelled';
            break;
          }
          search = from || search;
          const to = await ask('Replace with: ');
          if (to === null) {
            message = 'Cancelled';
            break;
          }
          let count = 0;
          let every = false;
          buffer.checkpoint();
          const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
          let at: Place = { row: buffer.row, col: buffer.col - 1 };
          for (let guard = 0; guard < 100_000; guard++) {
            const hit = buffer.find(pattern, false, at);
            if (!hit || hit.wrapped) break;
            buffer.to(hit);
            const answer = every
              ? 'y'
              : await yesNo('Replace this instance?', [
                  [' Y', 'Yes'],
                  [' N', 'No'],
                  [' A', 'All'],
                  ['^C', 'Cancel']
                ]);
            if (answer === null) break;
            if (answer === 'a') every = true;
            if (answer !== 'n') {
              buffer.remove(hit, { row: hit.row, col: hit.col + hit.length });
              buffer.insert(to);
              count++;
              at = { row: buffer.row, col: buffer.col - 1 };
            } else at = hit;
          }
          message = count ? `Replaced ${count} occurrence${count === 1 ? '' : 's'}` : `"${search}" not found`;
          break;
        }
        case '^k':
          if (opts.v) break;
          buffer.checkpoint();
          if (mark) {
            cut = buffer.remove(mark, { row: buffer.row, col: buffer.col });
            mark = null;
          } else if (buffer.row === buffer.lines.length - 1 && !buffer.line) message = 'Nothing was cut';
          else {
            const { row } = buffer;
            const taken = `${buffer.line}\n`;
            cut = cutting ? cut + taken : taken;
            if (row < buffer.lines.length - 1) buffer.lines.splice(row, 1);
            else buffer.lines[row] = '';
            buffer.to({ row, col: 0 });
            buffer.dirty = true;
            cutting = true;
          }
          break;
        case 'M-6':
        case 'M-^':
          if (mark) {
            cut = buffer.between(mark, { row: buffer.row, col: buffer.col });
            mark = null;
          } else {
            cut = `${buffer.line}\n`;
            buffer.to({ row: Math.min(buffer.lines.length - 1, buffer.row + 1), col: 0 });
          }
          break;
        case '^u':
          if (!cut) message = 'Cutbuffer is empty';
          else {
            buffer.checkpoint();
            buffer.insert(cut);
          }
          break;
        case 'M-a':
        case '^^':
          mark = mark ? null : { row: buffer.row, col: buffer.col };
          message = mark ? 'Mark Set' : 'Mark Unset';
          break;
        case 'M-u':
          message = buffer.undo() ? 'Undid edit' : 'Nothing to undo';
          break;
        case 'M-e':
          message = buffer.redo() ? 'Redid edit' : 'Nothing to redo';
          break;
        case 'M-n':
          numbers = !numbers;
          message = `Line numbering ${numbers ? 'enabled' : 'disabled'}`;
          break;
        case '^c': {
          const total = buffer.text.length;
          const chars = buffer.lines.slice(0, buffer.row).reduce((s, l) => s + l.length + 1, buffer.col);
          const percent = (a: number, b: number): string => `${Math.round((a / Math.max(1, b)) * 100)}%`;
          message = `line ${buffer.row + 1}/${buffer.lines.length} (${percent(buffer.row + 1, buffer.lines.length)}), col ${buffer.col + 1}/${buffer.line.length + 1} (${percent(buffer.col + 1, buffer.line.length + 1)}), char ${chars}/${total} (${percent(chars, total)})`;
          break;
        }
        case '^_':
        case '^/':
        case 'M-g': {
          const answer = await ask('Enter line number, column number: ');
          const [r, c = 1] = (answer ?? '').split(/[ ,.]+/).map(Number);
          if (!r) message = answer === null ? 'Cancelled' : 'Invalid line or column number';
          else {
            buffer.to({ row: r < 0 ? buffer.lines.length + r : r - 1, col: c - 1 });
            buffer.clamp();
          }
          break;
        }
        case 'M-\\':
          buffer.to({ row: 0, col: 0 });
          break;
        case 'M-/':
          buffer.to({ row: buffer.lines.length - 1, col: buffer.lines[buffer.lines.length - 1].length });
          break;
        case '^l':
          p.out('\x1b[2J');
          break;
        case 'up':
        case '^p':
          buffer.vertical(-1);
          break;
        case 'down':
        case '^n':
          buffer.vertical(1);
          break;
        case 'pageup':
        case '^y':
          buffer.top = Math.max(0, buffer.top - height + 2);
          buffer.vertical(-(height - 2));
          break;
        case 'pagedown':
        case '^v':
          buffer.top = Math.min(Math.max(0, buffer.lines.length - 1), buffer.top + height - 2);
          buffer.vertical(height - 2);
          break;
        case 'left':
        case '^b':
          if (buffer.col)
            buffer.to({
              row: buffer.row,
              col: buffer.col - ([...buffer.line.slice(0, buffer.col)].at(-1)?.length ?? 1)
            });
          else if (buffer.row) buffer.to({ row: buffer.row - 1, col: buffer.lines[buffer.row - 1].length });
          break;
        case 'right':
          if (buffer.col < buffer.line.length)
            buffer.to({
              row: buffer.row,
              col: buffer.col + ([...buffer.line.slice(buffer.col)][0]?.length ?? 1)
            });
          else if (buffer.row < buffer.lines.length - 1) buffer.to({ row: buffer.row + 1, col: 0 });
          break;
        case 'home':
        case '^a':
          buffer.to({ row: buffer.row, col: 0 });
          break;
        case 'end':
        case '^e':
          buffer.to({ row: buffer.row, col: buffer.line.length });
          break;
        case 'M-f':
        case 'M- ':
          wordAt(true);
          break;
        case 'M-b':
          wordAt(false);
          break;
        case '^t':
        case '^j':
          message = k === '^t' ? 'Spell checking and execution are not available' : 'Nothing to justify';
          break;
        case 'escape':
        case 'mouse':
          break;
        default: {
          if (opts.v) {
            message = 'Key is invalid in view mode';
            break;
          }
          if (k === 'backspace' || k === '^h') {
            buffer.checkpoint('erase');
            buffer.backspace();
          } else if (k === 'delete' || k === '^d') {
            buffer.checkpoint('erase');
            buffer.deleteForward();
          } else if (k === 'enter' || k === '^m') {
            buffer.checkpoint();
            buffer.insert('\n');
          } else if (k === 'tab' || k === '^i') {
            buffer.checkpoint('type');
            buffer.insert(opts.E ? ' '.repeat(tab - (buffer.col % tab)) : '\t');
          } else if (key.name === 'paste') {
            buffer.checkpoint();
            buffer.insert(key.ch);
          } else if (key.name === 'char' && !key.ctrl && !key.alt) {
            buffer.checkpoint('type');
            buffer.insert(key.ch);
          } else message = `Unbound key: ${k.replace(/^\^(.)/, (_m, c: string) => `^${c.toUpperCase()}`)}`;
          mark = null;
        }
      }
    }
  } finally {
    input.close();
    off.forEach((f) => f());
    tty.write('\x1b[?2004l\x1b[?25h\x1b[?1049l');
  }
};
