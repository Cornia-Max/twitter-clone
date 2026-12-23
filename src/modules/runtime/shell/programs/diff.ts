import { Fatal, options } from '../host/proc';
import { basename } from '@/kernel/vfs';
import { padEnd } from '../tty/width';
import { isBinaryContent, stamp } from './util';
import type { Program } from '../host/proc';

export interface Edit {
  /** ' ' in both, '-' only in the old text, '+' only in the new one. */
  op: ' ' | '-' | '+';
  text: string;
}

/** Shortest edit script between two lists of lines (Myers). */
export function editScript(a: string[], b: string[]): Edit[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const middle = myers(a.slice(start, endA), b.slice(start, endB));
  return [
    ...a.slice(0, start).map((text) => ({ op: ' ' as const, text })),
    ...middle,
    ...a.slice(endA).map((text) => ({ op: ' ' as const, text }))
  ];
}

function myers(a: string[], b: string[]): Edit[] {
  const max = a.length + b.length;
  if (!max) return [];
  // Beyond this the exact answer is not worth the wait: replace everything.
  const limit = Math.min(max, 4000);
  const v = new Map<number, number>([[1, 0]]);
  const trace: Map<number, number>[] = [];
  let depth = -1;
  outer: for (let d = 0; d <= limit; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1))
          ? (v.get(k + 1) ?? 0)
          : (v.get(k - 1) ?? 0) + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      v.set(k, x);
      if (x >= a.length && x - k >= b.length) {
        depth = d;
        break outer;
      }
    }
  }
  if (depth < 0)
    return [
      ...a.map((text) => ({ op: '-' as const, text })),
      ...b.map((text) => ({ op: '+' as const, text }))
    ];
  const edits: Edit[] = [];
  let [x, y] = [a.length, b.length];
  for (let d = depth; d >= 0; d--) {
    const before = trace[d];
    const k = x - y;
    const from =
      k === -d || (k !== d && (before.get(k - 1) ?? -1) < (before.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const px = before.get(from) ?? 0;
    const py = px - from;
    while (x > px && y > py && x > 0 && y > 0) {
      edits.push({ op: ' ', text: a[--x] });
      y--;
    }
    if (d === 0) break;
    if (x === px) edits.push({ op: '+', text: b[--y] });
    else edits.push({ op: '-', text: a[--x] });
  }
  return edits.reverse();
}

export interface Hunk {
  fromA: number;
  countA: number;
  fromB: number;
  countB: number;
  edits: Edit[];
}

export function hunks(edits: Edit[], context = 3): Hunk[] {
  const out: Hunk[] = [];
  let a = 1;
  let b = 1;
  let current: Hunk | null = null;
  let quiet = 0;
  const lead: Edit[] = [];
  for (const edit of edits) {
    if (edit.op === ' ') {
      if (current) {
        current.edits.push(edit);
        quiet++;
        if (quiet > context * 2) {
          const spare = current.edits.splice(current.edits.length - quiet + context);
          out.push(current);
          current = null;
          lead.push(...spare.slice(spare.length - context, -1));
        }
      }
      if (!current) {
        lead.push(edit);
        if (lead.length > context) lead.shift();
      }
      a++;
      b++;
      continue;
    }
    if (!current) {
      current = { fromA: a - lead.length, countA: 0, fromB: b - lead.length, countB: 0, edits: [...lead] };
      lead.length = 0;
    }
    quiet = 0;
    current.edits.push(edit);
    if (edit.op === '-') a++;
    else b++;
  }
  if (current) {
    if (quiet > context) current.edits.splice(current.edits.length - quiet + context);
    out.push(current);
  }
  for (const h of out) {
    h.countA = h.edits.filter((e) => e.op !== '+').length;
    h.countB = h.edits.filter((e) => e.op !== '-').length;
    if (!h.countA) h.fromA--;
    if (!h.countB) h.fromB--;
  }
  return out;
}

export const splitLines = (text: string): string[] => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

const range = (from: number, count: number): string => (count === 1 ? String(from) : `${from},${count}`);

/** Body of a unified diff, without file headers. */
export function unified(
  oldText: string,
  newText: string,
  context = 3,
  color = false,
  /** Names the function a change is in, as git does. */
  named = false
): string {
  const paint = (code: string, text: string): string => (color ? `\x1b[${code}m${text}\x1b[m` : text);
  const missingOld = oldText !== '' && !oldText.endsWith('\n');
  const missingNew = newText !== '' && !newText.endsWith('\n');
  const [a, b] = [splitLines(oldText), splitLines(newText)];
  // A missing final newline makes the last lines differ.
  if (missingOld !== missingNew) {
    if (missingOld) a[a.length - 1] += '\0';
    else b[b.length - 1] += '\0';
  }
  /** The nearest line above that starts at the left edge with a letter. */
  let seen = 0;
  let title = '';
  const heading = (from: number): string => {
    for (; seen < from - 1; seen++) if (/^[A-Za-z_$]/.test(a[seen])) title = a[seen].slice(0, 80).trimEnd();
    return title && ` ${title}`;
  };
  let out = '';
  for (const h of hunks(editScript(a, b), context)) {
    out += `${paint('36', `@@ -${range(h.fromA, h.countA)} +${range(h.fromB, h.countB)} @@`)}${named ? heading(h.fromA) : ''}\n`;
    for (const { op, text } of h.edits) {
      const bare = text.replace('\0', '');
      const line = op + bare;
      out += `${op === '-' ? paint('31', line) : op === '+' ? paint('32', line) : line}\n`;
      if (text.endsWith('\0')) out += '\\ No newline at end of file\n';
    }
  }
  return out;
}

export const diff: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'urNqyU:wbBiEsc',
    {
      unified: 'u',
      recursive: 'r',
      brief: 'q',
      'new-file': 'N',
      'side-by-side': 'y',
      'color?': 'color',
      'ignore-all-space': 'w',
      'ignore-case': 'i',
      'exclude:': 'x',
      'label:': 'label'
    },
    { status: 2 }
  );
  const labels = all.label ?? [];
  if (rest.length !== 2)
    throw new Fatal(
      `diff: missing operand${rest[0] ? ` after '${rest[0]}'` : ''}\ndiff: Try 'diff --help' for more information.`,
      2,
      false
    );
  const color = opts.color === 'always' || ((opts.color === 'auto' || opts.color === true) && p.isTty);
  const paint = (code: string, text: string): string => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const fold = (line: string): string => {
    let l = line;
    if (opts.w) l = l.replace(/\s+/g, '');
    if (opts.b) l = l.replace(/\s+/g, ' ').trimEnd();
    return opts.i ? l.toLowerCase() : l;
  };
  let different = false;
  const compareFiles = async (left: string, right: string, header: boolean): Promise<void> => {
    const [a, b] = await Promise.all(
      [left, right].map(async (name) =>
        name === '-'
          ? new TextEncoder().encode(await p.stdin.text())
          : opts.N && !(await p.fs.exists(p.path(name)))
            ? new Uint8Array()
            : p.fs.read(p.path(name)).catch(() => {
                throw new Fatal(`${name}: No such file or directory`, 2);
              })
      )
    );
    if (a.length === b.length && a.every((v, i) => v === b[i])) {
      if (opts.s) p.line(`Files ${left} and ${right} are identical`);
      return;
    }
    const [x, y] = [new TextDecoder().decode(a), new TextDecoder().decode(b)];
    if (isBinaryContent(a) || isBinaryContent(b)) {
      different = true;
      p.line(`Binary files ${left} and ${right} differ`);
      return;
    }
    const [linesA, linesB] = [splitLines(x), splitLines(y)];
    if (fold('A b') !== 'A b' && linesA.map(fold).join('\n') === linesB.map(fold).join('\n')) return;
    different = true;
    if (opts.q) return p.line(`Files ${left} and ${right} differ`);
    if (header)
      p.line(paint('1', `diff ${p.args.filter((q) => q.startsWith('-')).join(' ')} ${left} ${right}`));
    if (opts.y) {
      const width = Math.floor((Math.min(p.cols, 130) - 3) / 2);
      const edits = editScript(linesA, linesB);
      for (let i = 0; i < edits.length; i++) {
        const { op, text } = edits[i];
        const cell = (t: string): string => padEnd(t.slice(0, width), width);
        if (op === ' ') p.line(`${cell(text)}   ${text.slice(0, width)}`);
        else if (op === '-' && edits[i + 1]?.op === '+')
          p.line(`${cell(text)} | ${edits[++i].text.slice(0, width)}`);
        else p.line(op === '-' ? `${cell(text)} <` : `${cell('')} > ${text.slice(0, width)}`);
      }
      return;
    }
    if (opts.u || opts.U !== undefined) {
      const time = async (name: string): Promise<string> =>
        stamp(p.host, '%Y-%m-%d %H:%M:%S.%N %z', (await p.fs.stat(p.path(name)))?.mtime ?? p.fs.now());
      p.line(paint('1', `--- ${labels[0] ?? `${left}\t${await time(left)}`}`));
      p.line(paint('1', `+++ ${labels[1] ?? `${right}\t${await time(right)}`}`));
      p.out(unified(x, y, opts.U === undefined ? 3 : Number(opts.U), color));
      return;
    }
    let [la, lb] = [1, 1];
    const edits = editScript(linesA, linesB);
    for (let i = 0; i < edits.length;) {
      if (edits[i].op === ' ') {
        la++;
        lb++;
        i++;
        continue;
      }
      const removed: string[] = [];
      const added: string[] = [];
      for (; i < edits.length && edits[i].op !== ' '; i++)
        (edits[i].op === '-' ? removed : added).push(edits[i].text);
      const span = (from: number, count: number): string =>
        count > 1 ? `${from},${from + count - 1}` : String(count ? from : from - 1);
      const kind = removed.length && added.length ? 'c' : removed.length ? 'd' : 'a';
      p.line(paint('36', `${span(la, removed.length)}${kind}${span(lb, added.length)}`));
      for (const line of removed) p.line(paint('31', `< ${line}`));
      if (kind === 'c') p.line('---');
      for (const line of added) p.line(paint('32', `> ${line}`));
      la += removed.length;
      lb += added.length;
    }
  };
  const [left, right] = rest;
  const [dirA, dirB] = await Promise.all(rest.map((n) => p.fs.isDir(p.path(n))));
  const compareDirs = async (a: string, b: string): Promise<void> => {
    const [listA, listB] = await Promise.all(
      [a, b].map(async (d) => new Map((await p.fs.list(p.path(d))).map((s) => [s.name, s])))
    );
    for (const name of [...new Set([...listA.keys(), ...listB.keys()])].sort()) {
      if (name === opts.x) continue;
      const [inA, inB] = [listA.get(name), listB.get(name)];
      if (!inA || !inB) {
        if (opts.N && (inA ?? inB)?.type === 'file') await compareFiles(`${a}/${name}`, `${b}/${name}`, true);
        else p.line(`Only in ${inA ? a : b}: ${name}`);
        different = true;
      } else if (inA.type === 'dir' && inB.type === 'dir') {
        if (opts.r) await compareDirs(`${a}/${name}`, `${b}/${name}`);
        else p.line(`Common subdirectories: ${a}/${name} and ${b}/${name}`);
      } else await compareFiles(`${a}/${name}`, `${b}/${name}`, true);
    }
  };
  if (dirA && dirB) await compareDirs(left.replace(/\/$/, ''), right.replace(/\/$/, ''));
  else
    await compareFiles(
      dirA ? `${left}/${basename(right)}` : left,
      dirB ? `${right}/${basename(left)}` : right,
      false
    );
  return different ? 1 : 0;
};

export const cmp: Program = async (p) => {
  const { opts, rest } = options(p, 'sl', { silent: 's', quiet: 's' }, { status: 2 });
  const [a, b] = await Promise.all(
    [...rest, '-']
      .slice(0, 2)
      .map((f) =>
        (f === '-' ? p.race(p.stdin.bytes()) : p.fs.read(p.path(f))).catch(() =>
          Promise.reject(new Fatal(`${f}: No such file or directory`, 2))
        )
      )
  );
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    if (a[i] !== b[i]) {
      if (!opts.s)
        p.line(
          `${rest[0]} ${rest[1] ?? '-'} differ: byte ${i + 1}, line ${new TextDecoder().decode(a.subarray(0, i)).split('\n').length}`
        );
      return 1;
    }
  if (a.length === b.length) return 0;
  if (!opts.s)
    p.err(
      `cmp: EOF on ${a.length < b.length ? rest[0] : (rest[1] ?? '-')} after byte ${Math.min(a.length, b.length)}\n`
    );
  return 1;
};

/** Applies unified diffs. */
export const patch: Program = async (p) => {
  const { opts, rest } = options(p, 'p:i:RNs', { 'strip:': 'p', 'input:': 'i', reverse: 'R' });
  const text =
    typeof opts.i === 'string'
      ? await p.textOf(opts.i)
      : rest[1]
        ? await p.textOf(rest[1])
        : await p.stdin.text();
  const lines = text.split('\n');
  let i = 0;
  let status = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('--- ')) {
      i++;
      continue;
    }
    const strip = (name: string): string =>
      name
        .split('\t')[0]
        .split('/')
        .slice(opts.p === undefined ? 0 : Number(opts.p))
        .join('/');
    const oldName = strip(lines[i].slice(4));
    const newName = strip((lines[i + 1] ?? '').slice(4));
    i += 2;
    const target = rest[0] ?? (newName === 'null' || newName.endsWith('dev/null') ? oldName : newName);
    const source = splitLines(await p.fs.readText(p.path(target)).catch(() => ''));
    let shift = 0;
    let failedHunks = 0;
    let count = 0;
    p.line(`patching file ${target}`);
    while (lines[i]?.startsWith('@@')) {
      const at = Number(/^@@ -(\d+)/.exec(lines[i++])?.[1] ?? 1);
      const before: string[] = [];
      const after: string[] = [];
      count++;
      while (i < lines.length && /^[-+ \\]/.test(lines[i]) && !lines[i].startsWith('--- ')) {
        const mark = opts.R ? ({ '-': '+', '+': '-' }[lines[i][0]] ?? lines[i][0]) : lines[i][0];
        if (mark === ' ' || mark === '-') before.push(lines[i].slice(1));
        if (mark === ' ' || mark === '+') after.push(lines[i].slice(1));
        i++;
      }
      const start = Math.max(0, at - 1 + shift);
      const fits = (from: number): boolean => from >= 0 && before.every((l, k) => source[from + k] === l);
      const where = [0, ...Array.from({ length: 200 }, (_, k) => [k + 1, -k - 1]).flat()]
        .map((d) => start + d)
        .find(fits);
      if (where === undefined) {
        failedHunks++;
        p.line(`Hunk #${count} FAILED at ${at}.`);
        continue;
      }
      if (where !== start)
        p.line(
          `Hunk #${count} succeeded at ${where + 1} (offset ${where - start} line${Math.abs(where - start) === 1 ? '' : 's'}).`
        );
      source.splice(where, before.length, ...after);
      shift += after.length - before.length;
    }
    if (failedHunks) {
      p.line(
        `${failedHunks} out of ${count} hunk${count === 1 ? '' : 's'} FAILED -- saving rejects to file ${target}.rej`
      );
      status = 1;
    }
    await p.fs.write(p.path(target), source.length ? `${source.join('\n')}\n` : '');
  }
  return status;
};
