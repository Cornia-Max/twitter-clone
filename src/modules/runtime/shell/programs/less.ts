import { Fatal, options } from '../host/proc';
import { toText } from '../host/streams';
import { decodeKeys, press } from '../tty/keys';
import { charWidth, padEnd, stripAnsi, textWidth } from '../tty/width';
import type { Proc, Program } from '../host/proc';

interface PagerOptions {
  numbers?: boolean;
  chop?: boolean;
  ignoreCase?: boolean;
  /** Leave at once when everything fits (git log, less -F). */
  quitIfShort?: boolean;
  /** Reads the file again for F (follow). */
  reload?: () => Promise<string>;
}

/** Splits a line with colours into pieces of at most `width` columns, carrying the colour over. */
export function wrapAnsi(line: string, width: number): string[] {
  const out: string[] = [];
  let current = '';
  let used = 0;
  let style = '';

  for (const token of line.match(/\x1b\[[0-9;?]*[A-Za-z]|[\s\S]/gu) ?? []) {
    if (token.startsWith('\x1b')) {
      current += token;
      style = /\x1b\[0?m/.test(token) ? '' : style + token;
      continue;
    }
    const text = token === '\t' ? ' '.repeat(8 - (used % 8)) : token;
    const w = token === '\t' ? text.length : charWidth(token);
    if (used + w > width) {
      out.push(current + (style ? '\x1b[0m' : ''));
      current = style;
      used = 0;
    }
    current += text;
    used += w;
  }
  out.push(current);
  return out;
}

/** Full-screen pager. */
export async function pager(
  p: Proc,
  files: { name: string; text: string }[],
  config: PagerOptions
): Promise<void> {
  const { tty } = p;
  if (!tty) return;
  let file = 0;
  let source: string[] = [];
  let rows: string[] = [];
  let top = 0;
  let message = '';
  let pattern: RegExp | null = null;
  let typed: { kind: '/' | '?' | ':'; text: string } | null = null;
  let count = '';
  let numbers = !!config.numbers;
  let chop = !!config.chop;

  const layout = (): void => {
    source = files[file].text.replace(/\n$/, '').split('\n');
    const gutter = numbers ? 8 : 0;
    rows = source.flatMap((line, i) => {
      const parts = chop ? wrapAnsi(line, tty.cols - gutter).slice(0, 1) : wrapAnsi(line, tty.cols - gutter);
      return numbers
        ? parts.map((part, k) => `${k ? '        ' : `\x1b[1m${String(i + 1).padStart(7)}\x1b[0m `}${part}`)
        : parts;
    });
  };
  layout();
  const height = (): number => tty.rows - 1;
  if (config.quitIfShort && rows.length <= height()) return p.out(files[file].text);

  const last = (): number => Math.max(0, rows.length - height());
  const move = (to: number): void => void (top = Math.max(0, Math.min(last(), to)));
  const highlight = (row: string): string =>
    pattern ? stripAnsi(row).replace(pattern, (m) => (m ? `\x1b[7m${m}\x1b[27m` : m)) : row;
  const status = (): string => {
    if (typed) return typed.kind + typed.text;
    if (message) return `\x1b[7m${message}\x1b[27m`;
    if (top >= last())
      return `\x1b[7m${file < files.length - 1 ? `(END) - Next: ${files[file + 1].name}` : '(END)'}\x1b[27m`;
    return top === 0 && files[file].name
      ? `\x1b[7m${files[file].name}${files.length > 1 ? ` (file ${file + 1} of ${files.length})` : ''}\x1b[27m`
      : ':';
  };
  const draw = (): void => {
    const shown = rows.slice(top, top + height());
    while (shown.length < height()) shown.push('~');
    tty.write(
      `\x1b[H${shown.map((r) => `${r === '~' && top + shown.indexOf(r) >= rows.length ? '\x1b[1m~\x1b[0m' : highlight(r)}\x1b[0m\x1b[K`).join('\r\n')}\r\n${status()}\x1b[K`
    );
  };
  const find = (forward: boolean): void => {
    if (!pattern) return void (message = 'No previous regular expression');
    const test = (row: string): boolean =>
      new RegExp(pattern?.source ?? '', pattern?.flags.replace('g', '')).test(stripAnsi(row));
    const at = forward
      ? rows.findIndex((r, i) => i > top && test(r))
      : rows.findLastIndex((r, i) => i < top && test(r));
    if (at < 0) message = 'Pattern not found  (press RETURN)';
    else move(at);
  };

  const input = tty.raw(p.job);
  const stop = tty.onResize(() => {
    layout();
    move(top);
    input.poke();
  });
  tty.write('\x1b[?1049h');
  try {
    for (;;) {
      draw();
      const data = await input.read();
      if (data === null) return;
      for (const key of decodeKeys(data)) {
        const name = press(key);
        if (typed) {
          if (name === 'enter') {
            const { kind, text } = typed;
            typed = null;
            if (kind === ':') {
              if (text === 'q') return;
              if (/^\d+$/.test(text)) move(Number(text) - 1);
              else if ((text === 'n' && file < files.length - 1) || (text === 'p' && file > 0)) {
                file += text === 'n' ? 1 : -1;
                top = 0;
                layout();
              }
              continue;
            }
            if (text)
              try {
                pattern = new RegExp(text, config.ignoreCase ? 'gi' : 'g');
              } catch {
                message = 'Invalid pattern  (press RETURN)';
                continue;
              }
            find(kind === '/');
          } else if (name === 'escape' || name === '^c' || (name === 'backspace' && !typed.text))
            typed = null;
          else if (name === 'backspace') typed.text = typed.text.slice(0, -1);
          else if (key.name === 'char' && !key.ctrl) typed.text += key.ch;
          continue;
        }
        message = '';
        const n = Number(count) || 0;
        if (/^\d$/.test(name)) {
          count += name;
          continue;
        }
        count = '';
        switch (name) {
          case 'q':
          case 'Q':
          case '^c':
            return;
          case 'down':
          case 'j':
          case 'e':
          case 'enter':
            move(top + (n || 1));
            break;
          case 'up':
          case 'k':
          case 'y':
            move(top - (n || 1));
            break;
          case ' ':
          case 'f':
          case '^f':
          case 'pagedown':
            move(top + height());
            break;
          case 'b':
          case '^b':
          case 'pageup':
            move(top - height());
            break;
          case 'd':
          case '^d':
            move(top + Math.floor(height() / 2));
            break;
          case 'u':
          case '^u':
            move(top - Math.floor(height() / 2));
            break;
          case 'g':
          case 'home':
          case '<':
            move(n ? n - 1 : 0);
            break;
          case 'G':
          case 'end':
          case '>':
            move(n ? n - 1 : last());
            break;
          case '/':
          case '?':
          case ':':
            typed = { kind: name, text: '' };
            break;
          case 'n':
            find(true);
            break;
          case 'N':
            find(false);
            break;
          case 'l':
          case '-':
            break;
          case 'h':
            message = 'j/k lines  space/b pages  g/G ends  /pattern n/N  :n :p files  q quit';
            break;
          case 'S':
            chop = !chop;
            layout();
            move(top);
            break;
          case 'L':
            numbers = !numbers;
            layout();
            move(top);
            break;
          case 'mouse':
            move(top + (key.ch === '64' ? -3 : key.ch === '65' ? 3 : 0));
            break;
          case 'F': {
            if (!config.reload) break;
            for (let following = true; following;) {
              files[file].text = await config.reload();
              layout();
              move(last());
              message = 'Waiting for data... (^C or q to abort)';
              draw();
              const next = await input.read(700);
              following =
                next !== null && !decodeKeys(next).some((k) => press(k) === '^c' || press(k) === 'q');
            }
            message = '';
          }
        }
      }
    }
  } finally {
    stop();
    input.close();
    tty.write('\x1b[?1049l');
  }
}

export const less: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'RNSiIFXEeMmrsnKqf',
    {
      'LINE-NUMBERS': 'N',
      'chop-long-lines': 'S',
      'quit-if-one-screen': 'F',
      'raw-control-chars': 'R',
      'no-init': 'X',
      'ignore-case': 'i'
    },
    { args: p.args.filter((a) => !/^\+/.test(a)) }
  );
  if (!rest.length && p.stdin.isTty)
    throw new Fatal(
      p.name === 'more'
        ? "bad usage\nTry 'more --help' for more information."
        : 'Missing filename ("less --help" for help)',
      1,
      p.name === 'more'
    );
  const files: { name: string; text: string }[] = [];
  for await (const { name, reader } of p.inputs(rest))
    files.push({ name: name === '-' ? '' : name, text: toText(await p.race(reader.bytes())) });
  if (!files.length) return 1;
  if (!p.isTty || !p.tty) {
    for (const f of files) p.out(f.text);
    return 0;
  }

  if (!opts.R && !opts.r) for (const f of files) f.text = f.text.replace(/\x1b/g, '\x1b[7mESC\x1b[27m');
  await pager(p, files, {
    numbers: !!opts.N,
    chop: !!opts.S,
    ignoreCase: !!opts.i || !!opts.I,
    quitIfShort: !!opts.F || p.name === 'more',
    reload: rest[0] ? () => p.fs.readText(p.path(rest[0])) : undefined
  });
  return 0;
};

/** Text for a pager command such as `git log`: straight out when it is not a terminal or fits. */
export async function page(p: Proc, text: string): Promise<void> {
  if (!p.isTty || !p.tty) return p.out(text);
  await pager(p, [{ name: '', text }], { quitIfShort: true, chop: false });
}

export const centred = (text: string, width: number): string => {
  const left = Math.max(0, Math.floor((width - textWidth(text)) / 2));
  return padEnd(' '.repeat(left) + text, width);
};
