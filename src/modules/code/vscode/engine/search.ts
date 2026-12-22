import { vfs } from '@/kernel/vfs';
import { isBinary, textOf } from '../../git/store';
import { heavy } from './files';
import { relative } from './folders';
import { keyFor } from './docs';
import { code } from './state';
import type { Folder } from './types';

export interface Query {
  text: string;
  caseSensitive: boolean;
  word: boolean;
  regex: boolean;
  include: string;
  exclude: string;
}
export interface Match {
  line: number;
  column: number;
  length: number;
  /** The whole line. */
  text: string;
}
export interface Hit {
  path: string;
  matches: Match[];
}
export const LIMIT = 2000;

/** Null for an empty search; throws the message of the browser for a broken expression. */
export function patternOf({ text, caseSensitive, word, regex }: Query): RegExp | null {
  if (!text) return null;
  const source = regex ? text : text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  return new RegExp(word ? `\\b(?:${source})\\b` : source, `gm${caseSensitive ? '' : 'i'}`);
}

/** '*.py', 'src/', './src/ ** /test' as VS Code reads them: a bare name matches at any depth. */
export function globMatcher(list: string): ((path: string) => boolean) | null {
  const globs = list
    .split(',')
    .map((glob) => glob.trim().replace(/^\.\//, ''))
    .filter(Boolean);
  if (!globs.length) return null;
  const tests = globs.map((glob) => {
    const body = glob
      .replace(/\/$/, '')
      .replace(/[.+^$()|[\]\\]/g, '\\$&')
      .replace(/\*\*\/?|\*|\?|\{([^}]*)\}/g, (found, choices?: string) =>
        choices !== undefined
          ? `(?:${choices.split(',').join('|')})`
          : found.startsWith('**')
            ? '(?:.*)'
            : found === '*'
              ? '[^/]*'
              : '[^/]'
      );
    return new RegExp(`${glob.includes('/') && !glob.endsWith('/') ? '^' : '(?:^|/)'}${body}(?:/|$)`);
  });
  return (path) => tests.some((test) => test.test(path));
}

export function matchesIn(text: string, pattern: RegExp, room = LIMIT): Match[] {
  const out: Match[] = [];
  let line = 1;
  let start = 0;
  pattern.lastIndex = 0;
  for (const found of text.matchAll(pattern)) {
    if (!found[0]) continue;
    for (
      let next = text.indexOf('\n', start);
      next >= 0 && next < found.index;
      next = text.indexOf('\n', start)
    ) {
      line++;
      start = next + 1;
    }
    const end = text.indexOf('\n', found.index);
    const whole = text.slice(start, end < 0 ? undefined : end);
    out.push({
      line,
      column: found.index - start + 1,
      length: Math.min(found[0].length, whole.length),
      text: whole
    });
    if (out.length >= room) break;
  }
  return out;
}

async function* textsOf(
  folder: Folder,
  query: Query
): AsyncGenerator<{ path: string; text: string; draft: boolean }> {
  const include = globMatcher(query.include);
  const exclude = globMatcher(query.exclude);
  for (const { path, type, size } of await vfs.tree(folder.volume, folder.root)) {
    const inner = relative(folder, path);
    if (type !== 'file' || heavy(inner) || size > 2_000_000) continue;
    if ((include && !include(inner)) || exclude?.(inner)) continue;
    const draft = code.get().drafts[keyFor(folder.volume, path)];
    if (draft) yield { path, text: draft.text, draft: true };
    else {
      const data = await vfs.read(folder.volume, path);
      if (!isBinary(data)) yield { path, text: textOf(data), draft: false };
    }
  }
}

/** Unsaved changes count: what is searched is what the editors show. */
export async function searchFolder(folder: Folder, query: Query, stopped: () => boolean): Promise<Hit[]> {
  const pattern = patternOf(query);
  const hits: Hit[] = [];
  if (!pattern) return hits;
  let left = LIMIT;
  for await (const { path, text } of textsOf(folder, query)) {
    if (stopped() || left <= 0) break;
    const matches = matchesIn(text, pattern, left);
    if (matches.length) hits.push({ path, matches });
    left -= matches.length;
  }
  return hits;
}

/** Replaces in the given files, or in all. Returns how many places changed in how many files. */
export async function replaceIn(
  folder: Folder,
  query: Query,
  by: string,
  only?: string[]
): Promise<{ files: number; places: number }> {
  const pattern = patternOf(query);
  const done = { files: 0, places: 0 };
  if (!pattern) return done;
  for await (const { path, text, draft } of textsOf(folder, query)) {
    if (only && !only.includes(path)) continue;
    const places = matchesIn(text, pattern, Infinity).length;
    if (!places) continue;
    // `$1` means a group only in a regular expression; otherwise the text is taken as it is.
    const next = query.regex ? text.replace(pattern, by) : text.replace(pattern, () => by);
    if (draft) code.set((s) => void (s.drafts[keyFor(folder.volume, path)].text = next));
    else await vfs.write(folder.volume, path, next);
    done.files++;
    done.places += places;
  }
  return done;
}
