export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
  /** Line numbers from 1. */
  before?: number;
  after?: number;
}
export interface Hunk {
  /** Unchanged lines left out before this hunk. */
  skipped: number;
  lines: DiffLine[];
}

const linesOf = (text: string): string[] => {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

/** Longest common subsequence by Myers' algorithm; falls back to "all replaced" when two texts share next to nothing. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = linesOf(before);
  const b = linesOf(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const middle = myers(a.slice(head, a.length - tail), b.slice(head, b.length - tail));

  const out: DiffLine[] = a
    .slice(0, head)
    .map((text, i) => ({ kind: 'same', text, before: i + 1, after: i + 1 }));
  let [i, j] = [head, head];
  for (const { kind, text } of middle) {
    if (kind === 'same') out.push({ kind, text, before: ++i, after: ++j });
    else if (kind === 'removed') out.push({ kind, text, before: ++i });
    else out.push({ kind, text, after: ++j });
  }
  for (let k = 0; k < tail; k++) out.push({ kind: 'same', text: a[i], before: ++i, after: ++j });
  return out;
}

const MOST_EDITS = 2500;

function myers(a: string[], b: string[]): Pick<DiffLine, 'kind' | 'text'>[] {
  const replaced = (): Pick<DiffLine, 'kind' | 'text'>[] => [
    ...a.map((text) => ({ kind: 'removed' as const, text })),
    ...b.map((text) => ({ kind: 'added' as const, text }))
  ];
  if (!a.length || !b.length) return replaced();
  const max = Math.min(a.length + b.length, MOST_EDITS);
  let reach = new Map<number, number>([[1, 0]]);
  const trail: Map<number, number>[] = [];
  for (let d = 0; d <= max; d++) {
    trail.push(new Map(reach));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (reach.get(k - 1) ?? -1) < (reach.get(k + 1) ?? -1));
      let x = down ? (reach.get(k + 1) ?? 0) : (reach.get(k - 1) ?? 0) + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      reach.set(k, x);
      if (x >= a.length && x - k >= b.length) return walkBack(a, b, trail);
    }
    reach = new Map(reach);
  }
  return replaced();
}

function walkBack(a: string[], b: string[], trail: Map<number, number>[]): Pick<DiffLine, 'kind' | 'text'>[] {
  const out: Pick<DiffLine, 'kind' | 'text'>[] = [];
  let [x, y] = [a.length, b.length];
  for (let d = trail.length - 1; d >= 0; d--) {
    const reach = trail[d];
    const k = x - y;
    const down = k === -d || (k !== d && (reach.get(k - 1) ?? -1) < (reach.get(k + 1) ?? -1));
    const from = down ? k + 1 : k - 1;
    const startX = reach.get(from) ?? 0;
    const startY = startX - from;
    while (x > startX && y > startY && x > 0 && y > 0) {
      out.push({ kind: 'same', text: a[--x] });
      y--;
    }
    if (d === 0) break;
    if (down) out.push({ kind: 'added', text: b[--y] });
    else out.push({ kind: 'removed', text: a[--x] });
  }
  return out.reverse();
}

/** Only what changed, with a few lines around it. */
export function hunksOf(lines: DiffLine[], context = 3): Hunk[] {
  const near = new Set<number>();
  lines.forEach((line, i) => {
    if (line.kind !== 'same') for (let k = i - context; k <= i + context; k++) near.add(k);
  });
  const hunks: Hunk[] = [];
  let skipped = 0;
  lines.forEach((line, i) => {
    if (!near.has(i)) return void skipped++;
    if (skipped || !hunks.length) hunks.push({ skipped, lines: [] });
    skipped = 0;
    hunks.at(-1)?.lines.push(line);
  });
  return hunks;
}

export const countChanges = (lines: DiffLine[]): { added: number; removed: number } => ({
  added: lines.filter(({ kind }) => kind === 'added').length,
  removed: lines.filter(({ kind }) => kind === 'removed').length
});

/** Pairs for the split view: what was removed next to what replaced it. */
export function sideBySide(lines: DiffLine[]): { left?: DiffLine; right?: DiffLine }[] {
  const rows: { left?: DiffLine; right?: DiffLine }[] = [];
  for (let i = 0; i < lines.length;) {
    if (lines[i].kind === 'same') {
      rows.push({ left: lines[i], right: lines[i] });
      i++;
      continue;
    }
    const removed: DiffLine[] = [];
    const added: DiffLine[] = [];
    while (i < lines.length && lines[i].kind !== 'same')
      (lines[i].kind === 'removed' ? removed : added).push(lines[i++]);
    for (let k = 0; k < Math.max(removed.length, added.length); k++)
      rows.push({ left: removed[k], right: added[k] });
  }
  return rows;
}
