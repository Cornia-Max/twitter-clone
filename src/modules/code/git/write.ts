import { vfs } from '@/kernel/vfs';
import { mergeTexts } from './diff';
import { changesBetween, mergeBase } from './history';
import { bytesOf, gitStore, isBinary, textOf } from './store';
import type { Files, GitStore, Person, TreeEntry } from './store';

/** Two writers must not race for the same branch: everything that moves refs of a volume waits in line here. */
const lines = new Map<string, Promise<unknown>>();
export function inTurn<T>(volume: string, work: () => Promise<T>): Promise<T> {
  const next = (lines.get(volume) ?? Promise.resolve()).catch(() => undefined).then(work);
  lines.set(volume, next);
  return next;
}

export interface FileInput {
  path: string;
  /** Null deletes the file. */
  data: Uint8Array | string | null;
}

export const cleanPath = (path: string): string =>
  path
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..' && part !== '.git')
    .join('/');

/** A copy of `files` with the inputs written into it. A new file where a directory was replaces it, and the reverse. */
export async function withChanges(store: GitStore, files: Files, inputs: FileInput[]): Promise<Files> {
  const out: Files = new Map(files);
  for (const { path: raw, data } of inputs) {
    const path = cleanPath(raw);
    if (!path) continue;
    if (data === null) {
      out.delete(path);
      continue;
    }
    for (const known of [...out.keys()])
      if (known.startsWith(`${path}/`) || path.startsWith(`${known}/`)) out.delete(known);
    const sha = await store.write('blob', typeof data === 'string' ? bytesOf(data) : data);
    out.set(path, { mode: files.get(path)?.mode ?? '100644', sha });
  }
  return out;
}

/** The volume's own files are those of the default branch: Vercel, VS Code and previews read them from there. */
export async function publishFiles(volume: string, sha: string): Promise<void> {
  const store = gitStore(volume);
  const wanted = await store.filesOf(sha);
  for (const { path, type } of await vfs.tree(volume, '/'))
    if (type === 'file' && !path.startsWith('/.git/') && !wanted.has(path.slice(1)))
      await vfs.rm(volume, path);
  for (const [path, entry] of wanted) {
    const data = await store.blob(entry.sha);
    const known = await vfs.read(volume, `/${path}`).catch(() => null);
    if (!known || known.length !== data.length || known.some((byte, i) => byte !== data[i]))
      await vfs.write(volume, `/${path}`, data);
  }
}

/** A repository whose files came from somewhere else than git: they become its first commit, like the shell does it. */
export async function adoptFiles(volume: string, branch: string, author: Person): Promise<string | null> {
  const store = gitStore(volume);
  const known = await store.ref(`refs/heads/${branch}`);
  if (known) return known;
  const found = (await vfs.tree(volume, '/')).filter(
    ({ type, path }) => type === 'file' && !path.startsWith('/.git/')
  );
  if (!found.length) return null;
  const files: Files = new Map();
  for (const { path } of found)
    files.set(path.slice(1), {
      mode: '100644',
      sha: await store.write('blob', await vfs.read(volume, path))
    });
  const sha = await store.writeCommit({
    tree: await store.writeTree(files),
    parents: [],
    author,
    committer: author,
    message: 'Initial commit'
  });
  await store.setRef(`refs/heads/${branch}`, sha);
  await vfs.write(volume, '/.git/HEAD', `ref: refs/heads/${branch}\n`);
  return sha;
}

export async function commitTree(
  store: GitStore,
  input: { files: Files; parents: string[]; author: Person; committer?: Person; message: string }
): Promise<string> {
  const { files, parents, author, committer = author, message } = input;
  return store.writeCommit({ tree: await store.writeTree(files), parents, author, committer, message });
}

export type Merge = { ok: true; files: Files } | { ok: false; conflicts: string[] };

/** What a merge of `theirs` into `ours` gives, without writing a commit. */
export async function mergeTrees(store: GitStore, ours: string, theirs: string): Promise<Merge> {
  const base = await store.filesOf(await mergeBase(store, ours, theirs));
  const mine = await store.filesOf(ours);
  const other = await store.filesOf(theirs);
  const files: Files = new Map(mine);
  const conflicts: string[] = [];
  const same = (a?: TreeEntry, b?: TreeEntry): boolean => a?.sha === b?.sha && a?.mode === b?.mode;
  const paths = new Set(
    changesBetween(base, other).flatMap(({ path, from }) => (from ? [path, from] : [path]))
  );
  for (const path of paths) {
    const [old, own, fresh] = [base.get(path), mine.get(path), other.get(path)];
    if (same(own, fresh)) continue;
    if (same(own, old)) {
      if (fresh) files.set(path, fresh);
      else files.delete(path);
      continue;
    }
    const text = async (entry?: TreeEntry): Promise<string | null> => {
      const data = entry ? await store.blob(entry.sha) : new Uint8Array();
      return isBinary(data) ? null : textOf(data);
    };
    const [a, b, c] = own && fresh ? await Promise.all([text(old), text(own), text(fresh)]) : [];
    const merged = a != null && b != null && c != null ? mergeTexts(a, b, c) : null;
    if (merged === null || !own) conflicts.push(path);
    else files.set(path, { mode: own.mode, sha: await store.write('blob', bytesOf(merged)) });
  }
  return conflicts.length ? { ok: false, conflicts: conflicts.sort() } : { ok: true, files };
}

/** Moves the commits of `theirs` that `onto` does not have on top of it. Null when one no longer applies. */
export async function rebaseOnto(
  store: GitStore,
  onto: string,
  commits: { sha: string }[],
  committer: Person
): Promise<string | null> {
  let tip = onto;
  for (const { sha } of commits) {
    const commit = await store.commit(sha);
    const before = await store.filesOf(commit.parents[0] ?? null);
    const after = await store.files(commit.tree);
    const files: Files = new Map(await store.filesOf(tip));
    for (const { path, from, before: old, after: fresh } of changesBetween(before, after)) {
      const now = files.get(from ?? path);
      if (now?.sha === old?.sha) {
        if (from || !fresh) files.delete(from ?? path);
        if (fresh) files.set(path, fresh);
        continue;
      }
      if (!now || !old || !fresh) return null;
      const [a, b, c] = await Promise.all([old, now, fresh].map(({ sha: blob }) => store.blob(blob)));
      const merged = [a, b, c].some(isBinary) ? null : mergeTexts(textOf(a), textOf(b), textOf(c));
      if (merged === null) return null;
      files.set(path, { mode: fresh.mode, sha: await store.write('blob', bytesOf(merged)) });
    }
    tip = await commitTree(store, {
      files,
      parents: [tip],
      author: commit.author,
      committer,
      message: commit.message
    });
  }
  return tip;
}
