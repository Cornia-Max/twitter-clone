/** A place where git could not join two versions. Line numbers of its markers, from 1. */
export interface Conflict {
  start: number;
  /** "|||||||", only in the diff3 style. */
  base: number | null;
  middle: number;
  end: number;
}
export type Keep = 'current' | 'incoming' | 'both';

export function conflictsIn(text: string): Conflict[] {
  if (!text.includes('<<<<<<<')) return [];
  const out: Conflict[] = [];
  let open: { start: number; base: number | null; middle: number | null } | null = null;
  text.split('\n').forEach((line, i) => {
    const n = i + 1;
    if (line.startsWith('<<<<<<< ')) open = { start: n, base: null, middle: null };
    else if (!open) return;
    else if (line.startsWith('|||||||') && open.middle === null) open.base = n;
    else if (/^=======\r?$/.test(line) && open.middle === null) open.middle = n;
    else if (line.startsWith('>>>>>>> ') && open.middle !== null) {
      out.push({ ...open, middle: open.middle, end: n });
      open = null;
    }
  });
  return out;
}

/** What stands in the place of the conflict afterwards, line breaks included. */
export function resolved(text: string, { start, base, middle, end }: Conflict, keep: Keep): string {
  const lines = text.split('\n');
  const current = lines.slice(start, (base ?? middle) - 1);
  const incoming = lines.slice(middle, end - 1);
  const kept = keep === 'current' ? current : keep === 'incoming' ? incoming : [...current, ...incoming];
  return kept.map((line) => `${line}\n`).join('');
}
