import { editScript, splitLines } from '../programs/diff';

interface Line {
  /** Null behind the last line. */
  text: string | null;
  /** The parents that do not have this line, one bit for each. */
  added: number;
  /** Lines of the parents that are missing here, in front of this one, with whose they were. */
  lost: { text: string; of: number }[];
  /** Where this line and what is lost in front of it begin in every parent. */
  from: number[];
}

/** Finds what the result lost and got compared with one parent. */
function compareWith(lines: Line[], parent: string[], result: string[], k: number): void {
  const bit = 1 << k;
  let row = 0;
  let old = 1;
  /** The line all that is lost until the next common line belongs to. */
  let start = 0;
  let gone: string[] = [];
  lines[0].from[k] = 1;
  const close = (): void => {
    const { lost } = lines[start];
    let from = 0;
    for (const text of gone) {
      const same = lost.findIndex((l, i) => i >= from && l.text === text && !(l.of & bit));
      if (same >= 0) {
        lost[same].of |= bit;
        from = same + 1;
      } else lost.push({ text, of: bit });
    }
    gone = [];
    for (let i = start + 1; i <= row; i++) lines[i].from[k] = old;
  };
  for (const { op, text } of editScript(parent, result)) {
    if (op === '-') {
      gone.push(text);
      old++;
    } else if (op === '+') lines[row++].added |= bit;
    else {
      close();
      old++;
      start = ++row;
      lines[row].from[k] = old;
    }
  }
  close();
}

/** The body of `git diff --cc`: one text against several it was made from, as in a conflict or a merge. */
export function combined(parents: string[], result: string, color: boolean, context = 3): string {
  const paint = (code: string, text: string): string => (color ? `\x1b[${code}m${text}\x1b[m` : text);
  const all = (1 << parents.length) - 1;
  const texts = splitLines(result);
  const old = parents.map(splitLines);
  const lines: Line[] = [...texts, null].map((text) => ({ text, added: 0, lost: [], from: [] }));
  for (const [k, parent] of old.entries()) compareWith(lines, parent, texts, k);

  const changed = (l: Line | undefined): boolean => !!l && (!!l.added || l.lost.length > 0);
  // What only repeats a change of one side is left out: this shows where the result differs from both.
  const shown = lines.map(() => false);
  for (let i = 0; i < lines.length; i++) {
    if (!changed(lines[i])) continue;
    let end = i;
    while (changed(lines[end + 1])) end++;
    const kinds = new Set(
      lines.slice(i, end + 1).flatMap((l) => [...(l.added ? [l.added] : []), ...l.lost.map((x) => x.of)])
    );
    if (kinds.size > 1 || kinds.has(all)) shown.fill(true, i, end + 1);
    i = end;
  }

  const marks = '@'.repeat(parents.length + 1);
  /** The nearest line above that starts with a letter names the place. Git leaves its last letter out. */
  const title = (from: number): string => {
    for (let i = from - 1; i >= 0; i--) {
      const name = /^[A-Za-z_$].{0,39}/.exec(texts[i])?.[0].trimEnd();
      if (name) return name.length > 1 ? ` ${name.slice(0, -1)}` : '';
    }
    return '';
  };
  let out = '';
  for (let i = shown.indexOf(true); i >= 0; i = shown.indexOf(true, i)) {
    const from = Math.max(0, i - context);
    let end = i;
    for (let k = i; k < lines.length && k <= end + 2 * context + 1; k++) if (shown[k]) end = k;
    const to = Math.min(texts.length, end + context + 1);
    const ranges = old.map((parent, k) => {
      const first = lines[from].from[k];
      return `-${first},${(to < texts.length ? lines[to].from[k] : parent.length + 1) - first}`;
    });
    out += `${paint('36', `${marks} ${ranges.join(' ')} +${from + 1},${to - from} ${marks}`)}${title(from)}\n`;
    for (let row = from; row < to || (row === texts.length && end === row); row++) {
      const { text, added, lost } = lines[row];
      const columns = (mask: number, sign: string): string =>
        old.map((_, k) => (mask & (1 << k) ? sign : ' ')).join('');
      for (const l of lost) out += `${paint('31', columns(l.of, '-') + l.text)}\n`;
      if (text === null) continue;
      const line = columns(added, '+') + text;
      out += `${added ? paint('32', line) : line}\n`;
    }
    i = Math.max(to, end + 1);
  }
  return out;
}
