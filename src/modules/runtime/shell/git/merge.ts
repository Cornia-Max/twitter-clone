import { editScript, splitLines } from '../programs/diff';

interface Region {
  /** Lines of the base this replaces: [from, to). */
  from: number;
  to: number;
  lines: string[];
}
function changes(base: string[], side: string[]): Region[] {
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

/** Three-way merge of texts, with conflict markers where both sides changed the same lines. */
export function mergeText(
  base: string,
  ours: string,
  theirs: string,
  labels: [ours: string, theirs: string],
  /** Takes this side where both changed the same lines, instead of leaving a conflict. */
  favor?: 'ours' | 'theirs'
): { text: string; conflicts: number } {
  const old = splitLines(base);
  const [a, b] = [changes(old, splitLines(ours)), changes(old, splitLines(theirs))];
  const out: string[] = [];
  let conflicts = 0;
  let at = 0;
  const side = (regions: Region[], from: number, to: number): string[] => {
    const lines: string[] = [];
    let k = from;
    for (const region of regions) {
      lines.push(...old.slice(k, region.from), ...region.lines);
      k = region.to;
    }
    return [...lines, ...old.slice(k, to)];
  };
  while (a.length || b.length) {
    const from = Math.min(a[0]?.from ?? Infinity, b[0]?.from ?? Infinity);
    let to = from;
    const mine: Region[] = [];
    const other: Region[] = [];
    for (;;) {
      const pick =
        a[0] && a[0].from <= to && (a[0].from < to || !mine.length)
          ? [a, mine]
          : b[0] && b[0].from <= to && (b[0].from < to || !other.length)
            ? [b, other]
            : null;
      if (!pick) break;
      const region = pick[0].shift() as Region;
      pick[1].push(region);
      to = Math.max(to, region.to);
    }
    out.push(...old.slice(at, from));
    const [x, y] = [side(mine, from, to), side(other, from, to)];
    if (!other.length) out.push(...x);
    else if (!mine.length || x.join('\n') === y.join('\n')) out.push(...y);
    else if (favor) out.push(...(favor === 'ours' ? x : y));
    else {
      conflicts++;
      out.push(`<<<<<<< ${labels[0]}`, ...x, '=======', ...y, `>>>>>>> ${labels[1]}`);
    }
    at = to;
  }
  out.push(...old.slice(at));
  const ends = [ours, theirs].some((t) => t.endsWith('\n') || !t);
  return { text: out.length ? out.join('\n') + (ends ? '\n' : '') : '', conflicts };
}
