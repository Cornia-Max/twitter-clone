import type { CommitChange } from './types';
import type { DiffLine, Hunk } from '@/ui/diff';

export interface FileDiff {
  path: string;
  from?: string;
  kind: CommitChange['kind'];
  hunks: Hunk[];
  added: number;
  removed: number;
  /** No lines to show: big or binary. */
  binary?: boolean;
}

/** `git diff` as the Hub hands it out at /commit/<sha>.diff. */
export function parsePatch(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let file: FileDiff | undefined;
  let hunk: Hunk | undefined;
  let before = 0;
  let after = 0;
  let seen = 0;
  for (const line of text.split('\n')) {
    const head = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (head) {
      file = { path: head[2], kind: 'modified', hunks: [], added: 0, removed: 0 };
      files.push(file);
      hunk = undefined;
      seen = 0;
      continue;
    }
    if (!file) continue;
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (at) {
      before = Number(at[1]);
      after = Number(at[2]);
      hunk = { skipped: Math.max(0, before - 1 - seen), lines: [] };
      file.hunks.push(hunk);
      continue;
    }
    if (!hunk) {
      if (line.startsWith('new file')) file.kind = 'added';
      else if (line.startsWith('deleted file')) file.kind = 'deleted';
      else if (line.startsWith('rename from ')) {
        file.kind = 'renamed';
        file.from = line.slice(12);
      } else if (line.startsWith('Binary files') || line.startsWith('GIT binary')) file.binary = true;
      continue;
    }
    const mark = line[0];
    if (mark !== ' ' && mark !== '+' && mark !== '-') continue;
    const entry: DiffLine = {
      kind: mark === '+' ? 'added' : mark === '-' ? 'removed' : 'same',
      text: line.slice(1)
    };
    if (mark !== '+') entry.before = before++;
    if (mark !== '-') entry.after = after++;
    if (mark === '+') file.added++;
    if (mark === '-') file.removed++;
    seen = before - 1;
    hunk.lines.push(entry);
  }
  return files;
}
