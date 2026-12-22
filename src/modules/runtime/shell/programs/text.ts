import { reason } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { concat, toBytes, toText } from '../host/streams';
import { unescapeAnsi } from '../lang/parser';
import { formatNumber } from '../lang/printf';
import { CLASSES } from '../lang/glob';
import { padEnd, textWidth } from '../tty/width';
import { parseSize } from './util';
import type { Reader } from '../host/streams';
import type { Program } from '../host/proc';

export const cat: Program = async (p) => {
  const { opts, rest } = options(p, 'nbsAevtTuE', {
    number: 'n',
    'number-nonblank': 'b',
    'squeeze-blank': 's',
    'show-all': 'A',
    'show-ends': 'E',
    'show-tabs': 'T'
  });
  const plain = !Object.keys(opts).length;
  let number = 0;
  let blank = false;
  for await (const { reader } of p.inputs(rest)) {
    if (plain) {
      for (let chunk = await p.race(reader.read()); chunk !== null; chunk = await p.race(reader.read())) {
        // Large files are written in pieces so that Ctrl-C and `| head` work.
        for (let at = 0; at < chunk.length; at += 32768) {
          p.out(chunk.slice(at, at + 32768));
          if (chunk.length > 32768) await p.drain();
        }
      }
      continue;
    }
    for await (const line of reader.lines()) {
      if (opts.s && !line && blank) continue;
      blank = !line;
      let text = line;
      if (opts.A || opts.T || opts.t) text = text.replace(/\t/g, '^I');

      if (opts.A || opts.v || opts.e || opts.t)
        text = text.replace(/[\x00-\x08\x0b-\x1f]/g, (c) => `^${String.fromCharCode(c.charCodeAt(0) + 64)}`);
      if (opts.A || opts.E || opts.e) text += '$';
      const counted = opts.b ? !!line : opts.n;
      p.line(counted ? `${String(++number).padStart(6)}\t${text}` : text);
    }
  }
};

export const tac: Program = async (p) => {
  for await (const { reader } of p.inputs(p.args)) {
    const lines = (await reader.text()).replace(/\n$/, '').split('\n');
    p.out(`${lines.reverse().join('\n')}\n`);
  }
};
export const rev: Program = async (p) => {
  for await (const { reader } of p.inputs(p.args))
    for await (const line of reader.lines()) p.line([...line].reverse().join(''));
};

export const head: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'n:c:qvz',
    { 'zero-terminated': 'z', 'lines:': 'n', 'bytes:': 'c', quiet: 'q', silent: 'q', verbose: 'v' },
    { numeric: 'n' }
  );
  const count = opts.n === undefined ? 10 : Number(opts.n);
  if (Number.isNaN(count)) throw new Fatal(`invalid number of lines: '${opts.n}'`);
  let first = true;
  for await (const { name, reader } of p.inputs(rest)) {
    if ((rest.length > 1 && !opts.q) || opts.v)
      p.line(`${first ? '' : '\n'}==> ${name === '-' ? 'standard input' : name} <==`);
    first = false;
    if (opts.c !== undefined) {
      const bytes = parseSize(String(opts.c));
      const parts: Uint8Array[] = [];
      let size = 0;
      while (size < bytes || bytes < 0) {
        const chunk = await p.race(reader.read());
        if (chunk === null) break;
        parts.push(toBytes(chunk));
        size += parts.at(-1)?.length ?? 0;
      }
      const all = concat(parts);
      p.out(all.subarray(0, bytes < 0 ? all.length + bytes : bytes));
    } else if (count < 0) {
      const lines = (await reader.text()).replace(/\n$/, '').split('\n').slice(0, count);
      if (lines.length) p.out(`${lines.join('\n')}\n`);
    } else {
      let left = count;
      if (left > 0)
        for await (const line of opts.z ? zeroLines(reader) : reader.lines()) {
          p.out(line + (opts.z ? '\0' : '\n'));
          if (--left <= 0) break;
        }
    }
    reader.cancel();
  }
};

export const tail: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'n:c:fFqvs:z',
    {
      'zero-terminated': 'z',
      'lines:': 'n',
      'bytes:': 'c',
      'follow?': 'f',
      quiet: 'q',
      retry: 'retry',
      'pid:': 'pid',
      'sleep-interval:': 's'
    },
    { numeric: 'n' }
  );
  const spec = String(opts.n ?? '10');
  const pick = (text: string): string => {
    if (opts.c !== undefined) {
      const c = String(opts.c);
      return c.startsWith('+') ? text.slice(Number(c) - 1) : text.slice(-parseSize(c));
    }
    const end = opts.z ? '\0' : '\n';
    const ended = text.endsWith(end);
    const lines = (ended ? text.slice(0, -1) : text).split(end);
    const kept = spec.startsWith('+')
      ? lines.slice(Math.max(0, Number(spec) - 1))
      : Number(spec) === 0
        ? []
        : lines.slice(-Math.abs(Number(spec)));
    return kept.length ? kept.join(end) + (ended ? end : '') : '';
  };
  const headed = rest.length > 1 && !opts.q;
  let first = true;
  for await (const { name, reader } of p.inputs(rest)) {
    if (headed) p.line(`${first ? '' : '\n'}==> ${name} <==`);
    first = false;
    const text = await p.race(reader.text());
    if (text) p.out(pick(text));
  }
  if (!(opts.f || opts.F) || !rest.length) return;
  const files = rest.filter((f) => f !== '-').map((name) => ({ name, path: p.path(name), size: -1 }));
  for (const f of files) f.size = (await p.fs.stat(f.path))?.stored ?? -1;
  let last = files.at(-1);
  let wake: (() => void) | undefined;
  const stops = files.map((f) => p.fs.watch(f.path, () => wake?.()));
  try {
    for (;;) {
      for (const f of files) {
        const now = await p.fs.stat(f.path);
        if (!now || now.stored === f.size) {
          if (!now) f.size = -1;
          continue;
        }
        if (f.size > now.stored) {
          p.err(`tail: ${f.name}: file truncated\n`);
          f.size = 0;
        }
        const data = await p.fs.read(f.path);
        if (headed && last !== f) p.line(`\n==> ${f.name} <==`);
        last = f;
        p.out(toText(data.subarray(Math.max(0, f.size))));
        f.size = data.length;
      }
      await Promise.race([new Promise<void>((resolve) => (wake = resolve)), p.sleep(1000)]);
    }
  } finally {
    for (const stop of stops) stop();
  }
};

export const wc: Program = async (p) => {
  const { opts, rest } = options(p, 'lwcmL', {
    lines: 'l',
    words: 'w',
    bytes: 'c',
    chars: 'm',
    'max-line-length': 'L'
  });
  const all = !Object.keys(opts).length;
  const rows: { counts: number[]; name: string }[] = [];
  for await (const { name, reader } of p.inputs(rest)) {
    const bytes = await p.race(reader.bytes());
    const text = new TextDecoder().decode(bytes);
    const counts = [];
    if (all || opts.l) counts.push(text.split('\n').length - 1);
    if (all || opts.w) counts.push(text.split(/\s+/).filter(Boolean).length);
    if (opts.m) counts.push([...text].length);
    if (all || opts.c) counts.push(bytes.length);
    if (opts.L) counts.push(Math.max(...text.split('\n').map(textWidth)));
    rows.push({ counts, name: name === '-' && !rest.includes('-') ? '' : name });
  }
  if (rows.length > 1)
    rows.push({
      counts: rows[0].counts.map((_, i) => rows.reduce((s, r) => s + r.counts[i], 0)),
      name: 'total'
    });
  const single = rows.length === 1 && rows[0]?.counts.length === 1;
  const width = single
    ? 0
    : Math.max(rest.length ? 0 : 7, ...rows.flatMap((r) => r.counts.map((c) => String(c).length)));
  for (const { counts, name } of rows)
    p.line(`${counts.map((c) => String(c).padStart(width)).join(' ')}${name ? ` ${name}` : ''}`);
};

/* ----------------------------------------------------- order and sets ---------------------------------------------- */

export const sort: Program = async (p) => {
  const { opts, all, rest } = options(p, 'nruk:t:hfbVgsMRzco:CdimS:T:', {
    'zero-terminated': 'z',
    'dictionary-order': 'd',
    'ignore-leading-blanks': 'b',
    'ignore-nonprinting': 'i',
    'month-sort': 'M',
    merge: 'm',
    'buffer-size:': 'S',
    'temporary-directory:': 'T',
    'parallel:': 'parallel',
    'batch-size:': 'batch',
    'numeric-sort': 'n',
    reverse: 'r',
    unique: 'u',
    'key:': 'k',
    'field-separator:': 't',
    'human-numeric-sort': 'h',
    'ignore-case': 'f',
    'version-sort': 'V',
    'general-numeric-sort': 'g',
    'random-sort': 'R',
    'output:': 'o',
    stable: 's',
    check: 'c'
  });
  const end = opts.z ? '\0' : '\n';
  const lines: string[] = [];
  for await (const { reader } of p.inputs(rest)) {
    const text = await p.race(reader.text());
    if (text) for (const line of (text.endsWith(end) ? text.slice(0, -1) : text).split(end)) lines.push(line);
  }
  const separator = typeof opts.t === 'string' ? unescapeAnsi(opts.t) : null;
  const keys = (all.k ?? []).map((spec) => {
    const [, f1, c1, m1, f2, , m2] =
      /^(\d+)(?:\.(\d+))?([a-zA-Z]*)(?:,(\d+)(?:\.(\d+))?([a-zA-Z]*))?$/.exec(spec) ?? [];
    if (!f1) throw new Fatal(`invalid number at field start: invalid count at start of '${spec}'`, 2);
    return {
      from: Number(f1),
      char: Number(c1 ?? 1),
      to: f2 ? Number(f2) : Infinity,
      flags: (m1 ?? '') + (m2 ?? '')
    };
  });
  const global = Object.keys(opts).join('');
  const split = (line: string): string[] =>
    separator === null ? (line.match(/\s*\S+/g) ?? []) : line.split(separator);
  const compare = (a: string, b: string, flags: string): number => {
    if (/b/.test(flags) || /[nhgM]/.test(flags)) [a, b] = [a.trimStart(), b.trimStart()];
    if (/d/.test(flags)) [a, b] = [a.replace(/[^\w\s]|_/g, ''), b.replace(/[^\w\s]|_/g, '')];
    if (/f/.test(flags)) [a, b] = [a.toUpperCase(), b.toUpperCase()];
    if (/[ng]/.test(flags)) return (parseFloat(a) || 0) - (parseFloat(b) || 0);
    if (/h/.test(flags)) return humanValue(a) - humanValue(b);
    if (/V/.test(flags)) return a.localeCompare(b, 'en', { numeric: true });
    if (/M/.test(flags)) return month(a) - month(b);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  const pick = (line: string, key: (typeof keys)[number]): string =>
    split(line)
      .slice(key.from - 1, key.to)
      .join(separator ?? '')
      .slice(key.char - 1);
  const total = (a: string, b: string): number => {
    for (const key of keys) {
      const flags = key.flags || global;
      const order = compare(pick(a, key), pick(b, key), flags);
      if (order) return /r/.test(flags) ? -order : order;
    }
    if (keys.length && (opts.s || opts.u)) return 0;
    const order = keys.length ? compare(a, b, '') : compare(a, b, global);
    return opts.r ? -order : order;
  };
  if (opts.c) {
    const at = lines.findIndex((l, i) => i > 0 && total(lines[i - 1], l) > 0);
    if (at < 0) return 0;
    p.err(`sort: ${rest[0] ?? '-'}:${at + 1}: disorder: ${lines[at]}\n`);
    return 1;
  }
  let sorted = opts.R
    ? shuffled(lines)
    : lines.sort((a, b) => total(a, b) || (opts.s || opts.u ? 0 : a < b ? -1 : a > b ? 1 : 0));
  if (opts.u) sorted = sorted.filter((l, i) => i === 0 || total(sorted[i - 1], l) !== 0);
  const out = sorted.length ? `${sorted.join(end)}${end}` : '';
  if (typeof opts.o === 'string') await p.fs.write(p.path(opts.o), out);
  else p.out(out);
};
const humanValue = (text: string): number => {
  const match = /^([-\d.]+)\s*([KMGTPE]?)/i.exec(text);
  return match ? Number(match[1]) * 1024 ** ' KMGTPE'.indexOf(match[2].toUpperCase() || ' ') : 0;
};
const month = (text: string): number =>
  'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC'.indexOf(text.slice(0, 3).toUpperCase());
function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
export const shuf: Program = async (p) => {
  const { opts, rest } = options(p, 'n:i:er', { 'head-count:': 'n', 'input-range:': 'i', echo: 'e' });
  let lines: string[] = [];
  if (typeof opts.i === 'string') {
    const [from, to] = opts.i.split('-').map(Number);
    lines = Array.from({ length: Math.min(1e6, to - from + 1) }, (_, i) => String(from + i));
  } else if (opts.e) lines = rest;
  else
    for await (const { reader } of p.inputs(rest)) for await (const line of reader.lines()) lines.push(line);
  for (const line of shuffled(lines).slice(0, opts.n === undefined ? undefined : Number(opts.n)))
    p.line(line);
};

async function* zeroLines(reader: Reader): AsyncGenerator<string> {
  const text = await reader.text();
  if (text) yield* (text.endsWith('\0') ? text.slice(0, -1) : text).split('\0');
}

export const uniq: Program = async (p) => {
  const { opts, rest } = options(p, 'cduif:s:w:zD', {
    'zero-terminated': 'z',
    'all-repeated?': 'D',
    'skip-chars:': 's',
    'check-chars:': 'w',
    count: 'c',
    repeated: 'd',
    unique: 'u',
    'ignore-case': 'i',
    'skip-fields:': 'f'
  });
  const key = (line: string): string => {
    let k = line;
    if (opts.f) k = k.replace(new RegExp(`^(?:\\s*\\S+){0,${Number(opts.f)}}`), '');
    if (opts.s) k = k.slice(Number(opts.s));
    if (opts.w) k = k.slice(0, Number(opts.w));
    return opts.i ? k.toLowerCase() : k;
  };
  let current: string | null = null;
  let count = 0;
  const flush = (): void => {
    if (current === null || opts.D || (opts.d && count < 2) || (opts.u && count > 1)) return;
    p.out(`${opts.c ? `${String(count).padStart(7)} ` : ''}${current}${opts.z ? '\0' : '\n'}`);
  };
  for await (const { reader } of p.inputs(rest.slice(0, 1)))
    for await (const line of opts.z ? zeroLines(reader) : reader.lines()) {
      if (current !== null && key(line) === key(current)) {
        count++;
        if (opts.D) p.line(count === 2 ? `${current}\n${line}` : line);
      } else {
        flush();
        current = line;
        count = 1;
      }
    }
  flush();
};

export const comm: Program = async (p) => {
  const { opts, rest } = options(p, '123', {});
  if (rest.length < 2)
    throw new Fatal("comm: missing operand\nTry 'comm --help' for more information.", 1, false);
  const [a, b] = await Promise.all(
    rest
      .slice(0, 2)
      .map(async (f) => (await p.textOf(f)).split('\n').filter((l, i, all) => l || i < all.length - 1))
  );
  const print = (column: 1 | 2 | 3, line: string): void => {
    if (opts[String(column)]) return;
    const tabs = [1, 2].filter((c) => c < column && !opts[String(c)]).length;
    p.line('\t'.repeat(tabs) + line);
  };
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (j >= b.length || (i < a.length && a[i] < b[j])) print(1, a[i++]);
    else if (i >= a.length || b[j] < a[i]) print(2, b[j++]);
    else {
      print(3, a[i++]);
      j++;
    }
  }
};

/* -------------------------------------------------------- columns -------------------------------------------------- */

/** '1,3-5,7-' as a test on 1-based positions. */
function ranges(spec: string): { has: (n: number) => boolean; open: boolean } {
  const list = spec.split(',').map((part) => {
    const match = /^(\d*)(-?)(\d*)$/.exec(part);
    if (!match || (!match[1] && !match[3])) throw new Fatal(`invalid field range`);
    const from = Number(match[1] || 1);
    return { from, to: match[2] ? (match[3] ? Number(match[3]) : Infinity) : from };
  });
  return {
    has: (n) => list.some((r) => n >= r.from && n <= r.to),
    open: list.some((r) => r.to === Infinity)
  };
}

export const cut: Program = async (p) => {
  const { opts, rest } = options(p, 'd:f:c:b:snz', {
    'zero-terminated': 'z',
    'delimiter:': 'd',
    'fields:': 'f',
    'characters:': 'c',
    'bytes:': 'b',
    'only-delimited': 's',
    'output-delimiter:': 'out',
    complement: 'not'
  });
  const spec = opts.f ?? opts.c ?? opts.b;
  if (typeof spec !== 'string')
    throw new Fatal(
      "cut: you must specify a list of bytes, characters, or fields\nTry 'cut --help' for more information.",
      1,
      false
    );
  const wanted = ranges(spec);
  const has = (n: number): boolean => wanted.has(n) !== !!opts.not;
  const delimiter = typeof opts.d === 'string' ? opts.d : '\t';
  if ([...delimiter].length !== 1) throw new Fatal('the delimiter must be a single character');
  const joiner = typeof opts.out === 'string' ? opts.out : delimiter;
  const put = (line: string): void => p.out(line + (opts.z ? '\0' : '\n'));
  for await (const { reader } of p.inputs(rest))
    for await (const line of opts.z ? zeroLines(reader) : reader.lines()) {
      if (!opts.f) put([...line].filter((_, i) => has(i + 1)).join(''));
      else if (!line.includes(delimiter)) {
        if (!opts.s) put(line);
      } else
        put(
          line
            .split(delimiter)
            .filter((_, i) => has(i + 1))
            .join(joiner)
        );
    }
};

export const paste: Program = async (p) => {
  const { opts, rest } = options(p, 'd:s', { 'delimiters:': 'd', serial: 's' });
  const delimiters = [...unescapeAnsi(typeof opts.d === 'string' ? opts.d : '\t')];
  const columns: string[][] = [];
  for await (const { reader } of p.inputs(rest))
    columns.push((await reader.text()).replace(/\n$/, '').split('\n'));
  const join = (cells: string[]): string =>
    cells.reduce(
      (out, cell, i) => out + (i ? (delimiters[(i - 1) % delimiters.length] ?? '') : '') + cell,
      ''
    );
  if (opts.s) for (const column of columns) p.line(join(column));
  else
    for (let i = 0; i < Math.max(0, ...columns.map((c) => c.length)); i++)
      p.line(join(columns.map((c) => c[i] ?? '')));
};

export const join: Program = async (p) => {
  const { opts, rest } = options(p, 't:1:2:j:a:', {});
  const sep = typeof opts.t === 'string' ? opts.t : null;
  const load = async (name: string, field: number): Promise<{ key: string; others: string[] }[]> =>
    (name === '-' ? await p.stdin.text() : await p.textOf(name))
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const cells = sep ? l.split(sep) : l.trim().split(/\s+/);
        return { key: cells[field - 1] ?? '', others: cells.filter((_, i) => i !== field - 1) };
      });
  if (rest.length !== 2)
    throw new Fatal(
      `missing operand${rest[0] ? ` after '${rest[0]}'` : ''}\nTry 'join --help' for more information.`
    );
  const [a, b] = [
    await load(rest[0], Number(opts[1] ?? opts.j ?? 1)),
    await load(rest[1], Number(opts[2] ?? opts.j ?? 1))
  ];
  const line = (key: string, ...cells: string[][]): void => p.line([key, ...cells.flat()].join(sep ?? ' '));
  for (const x of a) {
    const hits = b.filter((y) => y.key === x.key);
    for (const y of hits) line(x.key, x.others, y.others);
    if (!hits.length && opts.a === '1') line(x.key, x.others);
  }
  if (opts.a === '2') for (const y of b) if (!a.some((x) => x.key === y.key)) line(y.key, y.others);
};
export const expand: Program = async (p) => {
  const { opts, rest } = options(p, 't:i', { 'tabs:': 't' });
  const size = Number(opts.t ?? 8);
  for await (const { reader } of p.inputs(rest))
    for await (const line of reader.lines()) {
      let out = '';
      for (const c of line) out += c === '\t' ? ' '.repeat(size - (out.length % size)) : c;
      p.line(out);
    }
};

export const unexpand: Program = async (p) => {
  const { opts, rest } = options(p, 'at:', { all: 'a', 'first-only': 'first', 'tabs:': 't' });
  const size = Number(opts.t ?? 8);
  const all = (opts.a || opts.t) && !opts.first;
  for await (const { reader } of p.inputs(rest))
    for await (const line of reader.lines()) {
      let out = '';
      let column = 0;
      let blanks = 0;
      let leading = true;
      for (const c of `${line}\n`) {
        if ((c === ' ' || c === '\t') && (leading || all)) {
          blanks++;
          column += c === '\t' ? size - (column % size) : 1;
          if (column % size === 0) {
            out += blanks > 1 || c === '\t' ? '\t' : ' ';
            blanks = 0;
          }
          continue;
        }
        out += ' '.repeat(blanks) + (c === '\n' ? '' : c);
        blanks = 0;
        leading = false;
        column++;
      }
      p.line(out);
    }
};

export const column: Program = async (p) => {
  const { opts, rest } = options(p, 'ts:o:c:x', { table: 't', 'separator:': 's', 'output-separator:': 'o' });
  const lines: string[] = [];
  for await (const { reader } of p.inputs(rest))
    for await (const line of reader.lines()) if (line.trim()) lines.push(line);
  if (!opts.t) {
    const width = Math.max(0, ...lines.map(textWidth));
    const cell = Math.ceil((width + 1) / 8) * 8;
    const count = Math.max(1, Math.floor(p.cols / cell));
    const rows = Math.ceil(lines.length / count);
    for (let r = 0; r < rows; r++)
      p.line(
        lines
          .filter((_, i) => i % rows === r)
          .map((l) => padEnd(l, cell))
          .join('')
          .trimEnd()
      );
    return;
  }
  const cells = lines.map((l) =>
    typeof opts.s === 'string'
      ? l.split(new RegExp(`[${opts.s.replace(/[\]\\^-]/g, '\\$&')}]`))
      : l.trim().split(/\s+/)
  );
  const widths: number[] = [];
  for (const row of cells) row.forEach((c, i) => (widths[i] = Math.max(widths[i] ?? 0, textWidth(c))));
  for (const row of cells)
    p.line(
      row
        .map((c, i) => (i === row.length - 1 ? c : padEnd(c, widths[i])))
        .join(typeof opts.o === 'string' ? opts.o : '  ')
    );
};

export const nl: Program = async (p) => {
  const { opts, rest } = options(p, 'b:w:s:n:v:', {});
  let n = Number(opts.v ?? 1);
  for await (const { reader } of p.inputs(rest))
    for await (const line of reader.lines())
      p.line(
        line || opts.b === 'a'
          ? `${String(n++).padStart(Number(opts.w ?? 6))}${opts.s ?? '\t'}${line}`
          : ' '.repeat(7)
      );
};

export const fold: Program = async (p) => {
  const { opts, rest } = options(p, 'w:sb', { 'width:': 'w', spaces: 's' }, { numeric: 'w' });
  const width = Number(opts.w ?? 80);
  for await (const { reader } of p.inputs(rest))
    for await (let line of reader.lines()) {
      while (line.length > width) {
        const space = opts.s ? line.lastIndexOf(' ', width - 1) : -1;
        const at = space > 0 ? space + 1 : width;
        p.line(line.slice(0, at));
        line = line.slice(at);
      }
      p.line(line);
    }
};

/* ----------------------------------------------------- transformation ---------------------------------------------- */

function charSet(spec: string): string[] {
  const out: string[] = [];
  const text = unescapeAnsi(spec).replace(/\[:(\w+):\]/g, (all, name: string) => {
    const regex = CLASSES[name] && new RegExp(`[${CLASSES[name]}]`);
    if (!regex) throw new Fatal(`invalid character class '${name}'`);
    for (let c = 0; c < 128; c++) if (regex.test(String.fromCharCode(c))) out.push(String.fromCharCode(c));
    return '';
  });
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i + 1] === '-' && i + 2 < chars.length) {
      const [a, b] = [chars[i].charCodeAt(0), chars[i + 2].charCodeAt(0)];
      if (a > b)
        throw new Fatal(
          `range-endpoints of '${chars[i]}-${chars[i + 2]}' are in reverse collating sequence order`
        );
      for (let c = a; c <= b; c++) out.push(String.fromCharCode(c));
      i += 2;
    } else out.push(chars[i]);
  }
  return out;
}

export const tr: Program = async (p) => {
  const { opts, rest } = options(p, 'dscCt', {
    delete: 'd',
    'squeeze-repeats': 's',
    complement: 'c',
    'truncate-set1': 't'
  });
  if (!rest.length || (rest.length < 2 && !opts.d && !opts.s))
    throw new Fatal(
      `tr: missing operand${rest.length ? ` after '${rest[0]}'\nTwo strings must be given when translating.` : ''}\nTry 'tr --help' for more information.`,
      1,
      false
    );
  const from = charSet(rest[0]);
  const to = rest[1] === undefined ? null : charSet(rest[1]);
  const set = new Set(from);
  const inSet = (c: string): boolean => set.has(c) !== !!(opts.c || opts.C);
  const map = new Map<string, string>();
  if (to && !opts.d) from.forEach((c, i) => map.set(c, to[Math.min(i, to.length - 1)] ?? ''));
  const squeeze = new Set(opts.s ? (to ?? from) : []);
  let last = '';
  // Bytes above 127 that are not UTF-8 (from /dev/urandom) are looked at one by one.
  const decoder = new TextDecoder('latin1');
  for (let chunk = await p.race(p.stdin.read()); chunk !== null; chunk = await p.race(p.stdin.read())) {
    const text = typeof chunk === 'string' ? chunk : isUtf8(chunk) ? toText(chunk) : decoder.decode(chunk);
    let out = '';
    for (const c of text) {
      const member = inSet(c);
      if (opts.d && member) continue;
      const next = !opts.d && to && member ? (opts.c || opts.C ? (to.at(-1) ?? '') : (map.get(c) ?? c)) : c;
      if (opts.s && next === last && (squeeze.has(next) || (!to && member))) continue;
      last = next;
      out += next;
    }
    p.out(out);
    await p.drain();
  }
};
const isUtf8 = (bytes: Uint8Array): boolean => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
};

export const tee: Program = async (p) => {
  const { opts, rest } = options(p, 'aip', { append: 'a' });
  const files = [];
  for (const name of rest)
    try {
      files.push(await p.shell.openFile(p.path(name), !!opts.a));
    } catch (error) {
      p.warn(`${name}: ${reason(error)}`);
      p.failed = true;
    }
  try {
    for (let chunk = await p.race(p.stdin.read()); chunk !== null; chunk = await p.race(p.stdin.read())) {
      for (const file of files) file.write(chunk);
      p.out(chunk);
    }
  } finally {
    for (const file of files) await file.close();
  }
};

export const split: Program = async (p) => {
  const { opts, rest } = options(p, 'l:b:da:n:', {
    'lines:': 'l',
    'bytes:': 'b',
    'numeric-suffixes?': 'd',
    'suffix-length:': 'a',
    'additional-suffix:': 'extra'
  });
  const data = rest[0] && rest[0] !== '-' ? await p.fs.read(p.path(rest[0])) : await p.stdin.bytes();
  const prefix = rest[1] ?? 'x';
  const width = Number(opts.a ?? 2);
  const pieces: (string | Uint8Array)[] = [];
  if (opts.b)
    for (let at = 0, size = parseSize(String(opts.b)); at < data.length; at += size)
      pieces.push(data.slice(at, at + size));
  else {
    const lines = toText(data).split(/(?<=\n)/);
    for (let at = 0, size = Number(opts.l ?? 1000); at < lines.length; at += size)
      pieces.push(lines.slice(at, at + size).join(''));
  }
  for (const [i, piece] of pieces.entries()) {
    const suffix = opts.d
      ? String(i).padStart(width, '0')
      : Array.from({ length: width }, (_, k) =>
          String.fromCharCode(97 + (Math.floor(i / 26 ** (width - 1 - k)) % 26))
        ).join('');
    await p.fs.write(p.path(prefix + suffix + (typeof opts.extra === 'string' ? opts.extra : '')), piece);
  }
};

export const seq: Program = async (p) => {
  const { opts, rest } = options(
    p,
    's:wf:',
    { 'separator:': 's', 'equal-width': 'w', 'format:': 'f' },
    { args: p.args.filter((a) => !/^-[\d.]/.test(a)) }
  );
  const numbers = p.args
    .filter((a) => /^[-+]?[\d.]/.test(a) && (rest.includes(a) || a.startsWith('-')))
    .map(Number);
  if (!numbers.length || numbers.some(Number.isNaN))
    throw new Fatal(
      p.args.length
        ? `invalid floating point argument: '${p.args[0]}'`
        : "seq: missing operand\nTry 'seq --help' for more information.",
      1,
      !!p.args.length
    );
  const [from, step, to] =
    numbers.length === 1 ? [1, 1, numbers[0]] : numbers.length === 2 ? [numbers[0], 1, numbers[1]] : numbers;
  if (!step) throw new Fatal(`invalid Zero increment value: '${p.args[1]}'`);
  const digits = Math.max(...p.args.map((a) => /^[-+]?\d*\.(\d+)$/.exec(a)?.[1].length ?? 0));
  const width = opts.w ? Math.max(from.toFixed(digits).length, to.toFixed(digits).length) : 0;
  const separator = typeof opts.s === 'string' ? unescapeAnsi(opts.s) : '\n';
  let buffer = '';
  let written = false;
  for (let i = 0; ; i++) {
    const n = from + i * step;
    if (step > 0 ? n > to + 1e-9 : n < to - 1e-9) break;
    const text =
      typeof opts.f === 'string'
        ? opts.f.replace(/%[0-9.]*[feg]/, (f) =>
            formatNumber(n, f.at(-1) as string, Number(/\.(\d+)/.exec(f)?.[1] ?? 6))
          )
        : n.toFixed(digits).padStart(width, '0');
    buffer += (written ? separator : '') + text;
    written = true;
    if (buffer.length > 16_384) {
      p.out(buffer);
      buffer = '';
      await p.drain();
    }
  }
  if (written) p.out(`${buffer}\n`);
};

export const yes: Program = async (p) => {
  const block = `${p.args.join(' ') || 'y'}\n`.repeat(200);
  for (;;) {
    p.out(block);
    await p.drain();
    if (p.isTty) await p.sleep(16);
  }
};

/* ------------------------------------------------------- encoding -------------------------------------------------- */

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const digestCommand =
  (algorithm: 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512' | 'MD5'): Program =>
  async (p) => {
    const { opts, rest } = options(p, 'cbt', { check: 'c', status: 'status', tag: 'tag', quiet: 'quiet' });
    const digest = async (data: Uint8Array): Promise<string> =>
      algorithm === 'MD5'
        ? md5(data)
        : hex(new Uint8Array(await crypto.subtle.digest(algorithm, data.slice())));
    if (opts.c) {
      let bad = 0;
      for await (const { reader } of p.inputs(rest))
        for await (const line of reader.lines()) {
          const [, sum, name] = /^([0-9a-f]+)\s[ *](.+)$/.exec(line) ?? [];
          if (!name) continue;
          const data = await p.fs.read(p.path(name)).catch(() => null);
          const ok = data && (await digest(data)) === sum;
          if (!ok) bad++;
          if (!opts.status && !(ok && opts.quiet))
            p.line(`${name}: ${ok ? 'OK' : data ? 'FAILED' : 'FAILED open or read'}`);
        }
      if (bad && !opts.status) p.warn(`WARNING: ${bad} computed checksum${bad > 1 ? 's' : ''} did NOT match`);
      return bad ? 1 : 0;
    }
    for await (const { name, reader } of p.inputs(rest))
      p.line(`${await digest(await reader.bytes())}  ${name}`);
  };
export const md5sum = digestCommand('MD5');
export const sha1sum = digestCommand('SHA-1');
export const sha256sum = digestCommand('SHA-256');
export const sha384sum = digestCommand('SHA-384');
export const sha512sum = digestCommand('SHA-512');

export function md5(data: Uint8Array): string {
  const size = data.length;
  const padded = new Uint8Array((((size + 8) >> 6) + 1) << 6);
  padded.set(data);
  padded[size] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (size * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(size / 0x20000000), true);
  const s = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const k = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let at = 0; at < padded.length; at += 64) {
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const f =
        round === 0
          ? (b & c) | (~b & d)
          : round === 1
            ? (d & b) | (~d & c)
            : round === 2
              ? b ^ c ^ d
              : c ^ (b | ~d);
      const g =
        round === 0 ? i : round === 1 ? (5 * i + 1) % 16 : round === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const sum = (f + a + k[i] + view.getUint32(at + g * 4, true)) | 0;
      const shift = s[round * 4 + (i % 4)];
      [a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0];
    }
    [a0, b0, c0, d0] = [(a0 + a) | 0, (b0 + b) | 0, (c0 + c) | 0, (d0 + d) | 0];
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((v, i) => out.setUint32(i * 4, v, true));
  return hex(new Uint8Array(out.buffer));
}

export const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
};
export const fromBase64 = (text: string): Uint8Array =>
  Uint8Array.from(atob(text.replace(/\s+/g, '')), (c) => c.charCodeAt(0));

export const base64: Program = async (p) => {
  const { opts, rest } = options(p, 'dw:i', { decode: 'd', 'wrap:': 'w', 'ignore-garbage': 'i' });
  for await (const { reader } of p.inputs(rest.slice(0, 1))) {
    if (opts.d) {
      try {
        p.out(fromBase64(await reader.text()));
      } catch {
        throw new Fatal('invalid input');
      }
      continue;
    }
    const text = toBase64(await reader.bytes());
    const width = Number(opts.w ?? 76);
    p.out(width ? text.replace(new RegExp(`.{1,${width}}`, 'g'), '$&\n') : text);
  }
};

const printable = (byte: number): string => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.');
export const xxd: Program = async (p) => {
  const { opts, rest } = options(p, 'pl:s:c:g:rubi', {});
  let data = rest[0] && rest[0] !== '-' ? await p.fs.read(p.path(rest[0])) : await p.stdin.bytes();
  if (opts.r) {
    const digits = toText(data)
      .split('\n')
      .map((l) => (opts.p ? l : (/^[0-9a-f]+:\s*((?:[0-9a-f]{2,4} ?)+)/i.exec(l)?.[1] ?? '')))
      .join('')
      .replace(/\s/g, '');
    p.out(Uint8Array.from(digits.match(/../g) ?? [], (b) => parseInt(b, 16)));
    return;
  }
  data = data.subarray(Number(opts.s ?? 0), opts.l ? Number(opts.s ?? 0) + Number(opts.l) : undefined);
  const width = Number(opts.c ?? (opts.p ? 30 : 16));
  for (let at = 0; at < data.length; at += width) {
    const row = data.subarray(at, at + width);
    if (opts.p) p.line(hex(row));
    else
      p.line(
        `${at.toString(16).padStart(8, '0')}: ${hex(row)
          .replace(/(.{4})/g, '$1 ')
          .padEnd(width * 2.5)} ${Array.from(row, printable).join('')}`
      );
    if (at % 16384 === 0) await p.drain();
  }
};
export const hexdump: Program = async (p) => {
  const { opts, rest } = options(p, 'Cn:v', {});
  if (p.name === 'hd') opts.C = true;
  const all = rest[0] ? await p.fs.read(p.path(rest[0])) : await p.stdin.bytes();
  const data = all.subarray(0, opts.n ? Number(opts.n) : undefined);
  for (let at = 0; at < data.length; at += 16) {
    const row = data.subarray(at, at + 16);
    const offset = at.toString(16).padStart(opts.C ? 8 : 7, '0');
    if (opts.C) {
      const cells = Array.from(row, (b) => b.toString(16).padStart(2, '0'));
      p.line(
        `${offset}  ${cells.slice(0, 8).join(' ').padEnd(23)}  ${cells.slice(8).join(' ').padEnd(23)}  |${Array.from(row, printable).join('')}|`
      );
    } else
      p.line(
        `${offset} ${Array.from({ length: Math.ceil(row.length / 2) }, (_, i) => ((row[i * 2 + 1] ?? 0) * 256 + row[i * 2]).toString(16).padStart(4, '0')).join(' ')}`
      );
  }
  p.line(data.length.toString(16).padStart(opts.C ? 8 : 7, '0'));
};
export const od: Program = async (p) => {
  const { opts, rest } = options(p, 'A:t:N:j:w:cxbdovav', {
    'address-radix:': 'A',
    'format:': 't',
    'read-bytes:': 'N',
    'skip-bytes:': 'j',
    'width:': 'w'
  });
  const all = rest[0] ? await p.fs.read(p.path(rest[0])) : await p.stdin.bytes();
  const from = Number(opts.j ?? 0);
  const data = all.subarray(from, opts.N ? from + Number(opts.N) : undefined);
  const address = (n: number): string =>
    opts.A === 'n' ? '' : n.toString(opts.A === 'x' ? 16 : opts.A === 'd' ? 10 : 8).padStart(7, '0');
  const type = String(
    opts.t ?? (opts.c ? 'c' : opts.x ? 'x2' : opts.d ? 'u2' : opts.b ? 'o1' : opts.a ? 'a' : 'o2')
  );
  const found = /^([acdoux])([1248CSIL]?)z?$/.exec(type);
  if (!found) throw new Fatal(`invalid type string '${type}'`);
  const [, kind, unit] = found;
  const size = unit ? ({ C: 1, S: 2, I: 4, L: 8 }[unit] ?? Number(unit)) : /[ac]/.test(kind) ? 1 : 4;
  const width = Number(opts.w ?? 16);
  // As wide as the largest number of this size.
  const digits =
    kind === 'x'
      ? size * 2
      : kind === 'o'
        ? Math.ceil((size * 8) / 3)
        : String(2n ** BigInt(size * 8 - (kind === 'd' ? 1 : 0))).length + (kind === 'd' ? 1 : 0);
  const escapes: Record<number, string> = {
    0: '\\0',
    7: '\\a',
    8: '\\b',
    9: '\\t',
    10: '\\n',
    11: '\\v',
    12: '\\f',
    13: '\\r'
  };
  const cell = (row: Uint8Array, i: number): string => {
    if (kind === 'c')
      return (
        escapes[row[i]] ??
        (row[i] >= 32 && row[i] < 127 ? String.fromCharCode(row[i]) : row[i].toString(8).padStart(3, '0'))
      ).padStart(4);
    if (kind === 'a')
      return (
        'nul soh stx etx eot enq ack bel bs ht nl vt ff cr so si dle dc1 dc2 dc3 dc4 nak syn etb can em sub esc fs gs rs us sp'.split(
          ' '
        )[row[i] & 127] ?? ((row[i] & 127) === 127 ? 'del' : String.fromCharCode(row[i] & 127))
      ).padStart(4);
    let value = 0n;
    for (let k = size - 1; k >= 0; k--) value = value * 256n + BigInt(row[i * size + k] ?? 0);
    if (kind === 'd') value = BigInt.asIntN(size * 8, value);
    return kind === 'x'
      ? ` ${value.toString(16).padStart(digits, '0')}`
      : kind === 'o'
        ? ` ${value.toString(8).padStart(digits, '0')}`
        : ` ${String(value).padStart(digits)}`;
  };
  let before = '';
  let marked = false;
  for (let at = 0; at < data.length; at += width) {
    const row = data.subarray(at, at + width);
    const text = Array.from({ length: Math.ceil(row.length / size) }, (_, i) => cell(row, i)).join('');
    // Rows like the one above are only marked, unless somebody wants to see them all.
    const again = text === before && row.length === width && !opts.v;
    if (!again) p.line(address(from + at) + text);
    else if (!marked) p.line('*');
    [before, marked] = [text, again];
  }
  if (opts.A !== 'n') p.line(address(from + data.length));
};
export const strings: Program = async (p) => {
  const { opts, rest } = options(p, 'n:a', {}, { numeric: 'n' });
  for await (const { reader } of p.inputs(rest)) {
    const text = String.fromCharCode(...(await reader.bytes()).subarray(0, 100_000));
    for (const run of text.match(new RegExp(`[\\x20-\\x7e\\t]{${Number(opts.n ?? 4)},}`, 'g')) ?? [])
      p.line(run);
  }
};
export const envsubst: Program = async (p) => {
  p.out((await p.stdin.text()).replace(/\$\{?([A-Za-z_]\w*)\}?/g, (_, name: string) => p.env[name] ?? ''));
};
