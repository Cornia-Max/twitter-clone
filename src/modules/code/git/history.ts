import { bytesOf, isBinary, textOf } from './store';
import { diffTexts, splitLines } from './diff';
import type { Hunk } from './diff';
import type { Commit, Files, GitStore, TreeEntry } from './store';

/** Commits reachable from here, newest first. `without` leaves out what is already elsewhere. */
export async function historyOf(
  store: GitStore,
  from: string | null,
  options: { limit?: number; without?: Set<string> } = {}
): Promise<Commit[]> {
  const { limit = Infinity, without } = options;
  const out: Commit[] = [];
  const seen = new Set(without);
  const open: Commit[] = [];
  const visit = async (sha: string): Promise<void> => {
    if (seen.has(sha)) return;
    seen.add(sha);
    if (await store.has(sha)) open.push(await store.commit(sha));
  };
  if (from) await visit(from);
  while (open.length && out.length < limit) {
    let newest = 0;
    for (let i = 1; i < open.length; i++) if (open[i].committer.at > open[newest].committer.at) newest = i;
    const [commit] = open.splice(newest, 1);
    out.push(commit);
    for (const parent of commit.parents) await visit(parent);
  }
  return out;
}

export const ancestorsOf = async (store: GitStore, sha: string | null): Promise<Set<string>> =>
  new Set((await historyOf(store, sha)).map((commit) => commit.sha));

export async function mergeBase(store: GitStore, a: string, b: string): Promise<string | null> {
  const known = await ancestorsOf(store, a);
  return (await historyOf(store, b)).find(({ sha }) => known.has(sha))?.sha ?? null;
}

export interface FileChange {
  path: string;
  status: 'added' | 'removed' | 'modified' | 'renamed';
  /** The old path of a renamed file. */
  from?: string;
  before?: TreeEntry;
  after?: TreeEntry;
}

export function changesBetween(before: Files, after: Files): FileChange[] {
  const out: FileChange[] = [];
  const gone = new Map([...before].filter(([path]) => !after.has(path)));
  for (const [path, entry] of after) {
    const old = before.get(path);
    if (old) {
      if (old.sha !== entry.sha || old.mode !== entry.mode)
        out.push({ path, status: 'modified', before: old, after: entry });
      continue;
    }
    const moved = [...gone].find(([, { sha }]) => sha === entry.sha);
    if (!moved) {
      out.push({ path, status: 'added', after: entry });
      continue;
    }
    gone.delete(moved[0]);
    out.push({ path, status: 'renamed', from: moved[0], before: moved[1], after: entry });
  }
  for (const [path, entry] of gone) out.push({ path, status: 'removed', before: entry });
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}

export interface FileDiff {
  path: string;
  from?: string;
  status: FileChange['status'];
  additions: number;
  deletions: number;
  binary: boolean;
  hunks: Hunk[];
}

export async function diffOf(store: GitStore, change: FileChange): Promise<FileDiff> {
  const read = (entry?: TreeEntry): Promise<Uint8Array> =>
    entry ? store.blob(entry.sha) : Promise.resolve(bytesOf(''));
  const [old, fresh] = await Promise.all([read(change.before), read(change.after)]);
  const { path, from, status } = change;
  const binary = isBinary(old) || isBinary(fresh);
  const hunks = binary ? [] : diffTexts(textOf(old), textOf(fresh));
  const lines = (op: '+' | '-'): number =>
    hunks.reduce((n, hunk) => n + hunk.lines.filter((line) => line.op === op).length, 0);
  return { path, from, status, binary, hunks, additions: lines('+'), deletions: lines('-') };
}

export async function diffTrees(store: GitStore, before: Files, after: Files): Promise<FileDiff[]> {
  return Promise.all(changesBetween(before, after).map((change) => diffOf(store, change)));
}

/** What one commit changed, against its first parent. */
export async function commitDiff(store: GitStore, sha: string): Promise<FileDiff[]> {
  const { parents, tree } = await store.commit(sha);
  return diffTrees(store, await store.filesOf(parents[0] ?? null), await store.files(tree));
}

/** The commit that last touched each entry of a directory ('' is the root), like GitHub's file list. */
export async function lastTouched(
  store: GitStore,
  tip: string,
  dir: string,
  limit = 400
): Promise<Map<string, Commit>> {
  const prefix = dir ? `${dir}/` : '';
  const entriesOf = (files: Files): Map<string, string> => {
    const out = new Map<string, string>();
    for (const [path, { sha, mode }] of files) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash < 0) out.set(rest, sha + mode);
      else out.set(rest.slice(0, slash), `${out.get(rest.slice(0, slash)) ?? ''}${rest}${sha}${mode}`);
    }
    return out;
  };
  const found = new Map<string, Commit>();
  let commit = await store.commit(tip);
  let now = entriesOf(await store.files(commit.tree));
  const open = new Set(now.keys());
  for (let i = 0; i < limit && open.size; i++) {
    const parents = await Promise.all(
      commit.parents.map(async (sha) => {
        const parent = await store.commit(sha);
        return { commit: parent, entries: entriesOf(await store.files(parent.tree)) };
      })
    );
    // What came in with a merge belongs to the side it came from.
    const side =
      parents.length > 1
        ? parents.find(({ entries }) => [...open].every((name) => entries.get(name) === now.get(name)))
        : undefined;
    if (side) {
      ({ commit, entries: now } = side);
      continue;
    }
    for (const name of open)
      if (!parents.some(({ entries }) => entries.get(name) === now.get(name))) {
        found.set(name, commit);
        open.delete(name);
      }
    if (!parents.length) break;
    ({ commit, entries: now } = parents[0]);
  }
  for (const name of open) found.set(name, commit);
  return found;
}

/** Commits that changed one file or anything below a directory. */
export async function historyOfPath(
  store: GitStore,
  tip: string,
  path: string,
  limit = 200
): Promise<Commit[]> {
  const stateAt = async (commit: Commit): Promise<string> => {
    const files = await store.files(commit.tree);
    const own = files.get(path);
    if (own) return own.sha + own.mode;
    return [...files]
      .filter(([name]) => name.startsWith(`${path}/`))
      .map(([name, { sha }]) => name + sha)
      .join();
  };
  const out: Commit[] = [];
  for (const commit of await historyOf(store, tip)) {
    if (out.length >= limit) break;
    const now = await stateAt(commit);
    const parents = await Promise.all(commit.parents.map(async (sha) => stateAt(await store.commit(sha))));
    if (parents.length ? parents.every((before) => before !== now) : now) out.push(commit);
  }
  return out;
}

export interface BlamedLine {
  text: string;
  commit: Commit;
}
/** Who last changed each line, following the file through its first parents. */
export async function blame(store: GitStore, tip: string, path: string): Promise<BlamedLine[]> {
  const commits = await historyOfPath(store, tip, path);
  const textAt = async (commit?: Commit): Promise<string> => {
    const entry = commit && (await store.files(commit.tree)).get(path);
    return entry ? textOf(await store.blob(entry.sha)) : '';
  };
  let lines: BlamedLine[] = [];
  let before = '';
  for (const commit of commits.reverse()) {
    const after = await textAt(commit);
    const next: BlamedLine[] = [];
    let at = 0;
    for (const hunk of diffTexts(before, after, 0)) {
      const start = hunk.countA ? hunk.fromA - 1 : hunk.fromA;
      next.push(...lines.slice(at, start));
      for (const { op, text } of hunk.lines) if (op === '+') next.push({ text, commit });
      at = start + hunk.countA;
    }
    lines = [...next, ...lines.slice(at)];
    before = after;
  }
  return lines.length === splitLines(before).length ? lines : [];
}
