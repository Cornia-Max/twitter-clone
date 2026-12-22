export interface Edit {
  /** ' ' in both, '-' only in the old text, '+' only in the new one. */
  op: ' ' | '-' | '+';
  text: string;
}
export interface DiffLine extends Edit {
  /** Line numbers from 1; absent on the side where the line does not exist. */
  before?: number;
  after?: number;
}
export interface Hunk {
  fromA: number;
  countA: number;
  fromB: number;
  countB: number;
  lines: DiffLine[];
  /** The function or heading the hunk lies in, as git prints after the second @@. */
  heading?: string;
}

export const splitLines = (text: string): string[] => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

/** More edits than this are not worth finding the shortest way through: everything in between is replaced. */
const DEPTH = 2500;

/** Shortest edit script (Myers), with what is equal at both ends cut off first. */
export function editScript(a: string[], b: string[]): Edit[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const same = (text: string): Edit => ({ op: ' ', text });
  return [
    ...a.slice(0, start).map(same),
    ...middle(a.slice(start, endA), b.slice(start, endB)),
    ...a.slice(endA).map(same)
  ];
}

function middle(a: string[], b: string[]): Edit[] {
  const [n, m] = [a.length, b.length];
  const replaced = (): Edit[] => [
    ...a.map((text): Edit => ({ op: '-', text })),
    ...b.map((text): Edit => ({ op: '+', text }))
  ];
  if (!n || !m) return replaced();
  const max = Math.min(n + m, DEPTH);
  const size = 2 * max + 2;
  const v = new Int32Array(size);
  const trace: Int32Array[] = [];
  const cell = (k: number): number => k + max;
  let depth = -1;
  search: for (let d = 0; d <= max; d++) {
    trace.push(v.slice(Math.max(0, cell(-d - 1)), Math.min(size, cell(d + 1) + 1)));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[cell(k - 1)] < v[cell(k + 1)]) ? v[cell(k + 1)] : v[cell(k - 1)] + 1;
      while (x < n && x - k < m && a[x] === b[x - k]) x++;
      v[cell(k)] = x;
      if (x >= n && x - k >= m) {
        depth = d;
        break search;
      }
    }
  }
  if (depth < 0) return replaced();
  const edits: Edit[] = [];
  let [x, y] = [n, m];
  for (let d = depth; d > 0; d--) {
    const start = Math.max(0, cell(-d - 1));
    const at = (k: number): number => trace[d][cell(k) - start];
    const k = x - y;
    const from = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = at(from);
    const py = px - from;
    while (x > px && y > py) {
      if (x - 1 < px || y - 1 < py || a[x - 1] !== b[y - 1]) break;
      edits.push({ op: ' ', text: a[--x] });
      y--;
    }
    if (x === px) edits.push({ op: '+', text: b[--y] });
    else edits.push({ op: '-', text: a[--x] });
  }
  while (x > 0) edits.push({ op: ' ', text: a[--x] });
  return edits.reverse();
}

const HEADING = /^(?:[A-Za-z_$]|#+ )/;

/** Groups changes with `context` lines around them. */
export function hunksOf(edits: Edit[], context = 3): Hunk[] {
  const lines: DiffLine[] = [];
  let a = 0;
  let b = 0;
  for (const edit of edits)
    lines.push({
      ...edit,
      ...(edit.op !== '+' && { before: ++a }),
      ...(edit.op !== '-' && { after: ++b })
    });
  const out: Hunk[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].op === ' ') continue;
    let end = i;
    for (let j = i + 1; j < lines.length && j - end <= context * 2; j++) if (lines[j].op !== ' ') end = j;
    const from = Math.max(0, i - context);
    const part = lines.slice(from, end + context + 1);
    const before = part.filter((line) => line.op !== '+');
    const after = part.filter((line) => line.op !== '-');
    const count = (upTo: number, side: 'before' | 'after'): number =>
      lines.slice(0, upTo).findLast((line) => line[side] !== undefined)?.[side] ?? 0;
    out.push({
      fromA: before[0]?.before ?? count(from, 'before'),
      countA: before.length,
      fromB: after[0]?.after ?? count(from, 'after'),
      countB: after.length,
      lines: part,
      heading: lines
        .slice(0, from)
        .findLast(({ op, text }) => op !== '+' && HEADING.test(text))
        ?.text.slice(0, 80)
    });
    i = from + part.length - 1;
  }
  return out;
}

export const diffTexts = (before: string, after: string, context = 3): Hunk[] =>
  hunksOf(editScript(splitLines(before), splitLines(after)), context);

const range = (from: number, count: number): string => (count === 1 ? `${from}` : `${from},${count}`);
export const hunkHeader = ({ fromA, countA, fromB, countB, heading }: Hunk): string =>
  `@@ -${range(fromA, countA)} +${range(fromB, countB)} @@${heading ? ` ${heading}` : ''}`;

/** Which parts of a changed line really changed, for the stronger tint. Null when the lines have little in common. */
export function changedParts(before: string, after: string): [Edit[], Edit[]] | null {
  if (before.length + after.length > 1000) return null;
  const words = (text: string): string[] => text.match(/\w+|\s+|[^\w\s]/g) ?? [];
  const edits = editScript(words(before), words(after));
  const same = edits.reduce((n, { op, text }) => n + (op === ' ' ? text.trim().length : 0), 0);
  if (same * 2.5 < Math.min(before.trim().length, after.trim().length)) return null;
  const side = (drop: '+' | '-'): Edit[] => {
    const out: Edit[] = [];
    for (const { op, text } of edits) {
      if (op === drop) continue;
      const last = out.at(-1);
      if (last?.op === op) last.text += text;
      else out.push({ op, text });
    }
    return out;
  };
  return [side('+'), side('-')];
}

/** Hunks of the `patch` field of GitHub's API, or the body of one file in a unified diff. */
export function parseHunks(patch: string): Hunk[] {
  const out: Hunk[] = [];
  let hunk: Hunk | undefined;
  let a = 0;
  let b = 0;
  for (const line of patch.split('\n')) {
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line);
    if (head) {
      a = Number(head[1]);
      b = Number(head[3]);
      hunk = {
        fromA: a,
        countA: Number(head[2] ?? 1),
        fromB: b,
        countB: Number(head[4] ?? 1),
        lines: [],
        heading: head[5] || undefined
      };
      out.push(hunk);
      continue;
    }
    const op = line[0];
    if (!hunk || (op !== ' ' && op !== '+' && op !== '-')) continue;
    hunk.lines.push({
      op,
      text: line.slice(1),
      ...(op !== '+' && { before: a++ }),
      ...(op !== '-' && { after: b++ })
    });
  }
  return out;
}

/** Applies hunks to a text that may have moved a little since. Null when one of them no longer fits. */
export function applyHunks(text: string, hunks: Hunk[]): string | null {
  const lines = splitLines(text);
  let shift = 0;
  for (const { fromA, countA, lines: part } of hunks) {
    const before = part.filter(({ op }) => op !== '+').map((line) => line.text);
    const after = part.filter(({ op }) => op !== '-').map((line) => line.text);
    const start = Math.max(0, (countA ? fromA - 1 : fromA) + shift);
    const fits = (at: number): boolean => at >= 0 && before.every((line, i) => lines[at + i] === line);
    let at = -1;
    for (let away = 0; away <= 300 && at < 0; away++)
      at = fits(start + away) ? start + away : fits(start - away) ? start - away : -1;
    if (at < 0) return null;
    lines.splice(at, before.length, ...after);
    shift += after.length - before.length + (at - start);
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}

interface Region {
  from: number;
  to: number;
  lines: string[];
}
function regions(base: string[], side: string[]): Region[] {
  const out: Region[] = [];
  let at = 0;
  let open: Region | null = null;
  for (const { op, text } of editScript(base, side)) {
    if (op === ' ') {
      open = null;
      at++;
      continue;
    }
    if (!open) out.push((open = { from: at, to: at, lines: [] }));
    if (op === '-') open.to = ++at;
    else open.lines.push(text);
  }
  return out;
}

/** Three-way merge. Null when both sides changed the same or touching lines differently. */
export function mergeTexts(base: string, ours: string, theirs: string): string | null {
  if (ours === theirs || theirs === base) return ours;
  if (ours === base) return theirs;
  const old = splitLines(base);
  const a = regions(old, splitLines(ours));
  const b = regions(old, splitLines(theirs));
  const out: string[] = [];
  let at = 0;
  while (a.length || b.length) {
    const [x, y] = [a[0], b[0]];
    const clash = x && y && x.from <= y.to && y.from <= x.to;
    if (clash && (x.from !== y.from || x.to !== y.to || x.lines.join('\n') !== y.lines.join('\n')))
      return null;
    const next = !y || (x && x.from <= y.from) ? (a.shift() as Region) : (b.shift() as Region);
    if (clash) b.shift();
    out.push(...old.slice(at, next.from), ...next.lines);
    at = next.to;
  }
  out.push(...old.slice(at));
  return out.length ? `${out.join('\n')}\n` : '';
}
