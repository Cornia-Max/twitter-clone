import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { commits, repos } from './state';
import type { Ms } from '@/contracts/common';
import type { Outcome } from './repos';
import type { Commit, RepoKey, RepoRecord } from './types';

export const MAIN = 'main';
const isMain = (name: string | undefined): boolean => !name || /^(main|HEAD|refs\/heads\/main)$/.test(name);
const short = (name: string): string => name.replace(/^refs\/(heads|tags)\//, '');

/** Where the commits of a branch are kept. */
export const historyKey = (key: RepoKey, branch?: string): string =>
  isMain(branch) ? key : `${key}@${short(branch!)}`;
export const historyOf = (key: RepoKey, branch?: string): Commit[] =>
  commits.get().byKey[historyKey(key, branch)] ?? [];

/** The repo as it stands on a branch. Undefined: there is no such branch. */
export function onBranch(repo: RepoRecord, name?: string): RepoRecord | undefined {
  if (isMain(name)) return repo;
  const branch = repo.branches?.[short(name!)];
  return branch && { ...repo, ...branch, base: repo.volume };
}

/** The commit that a name, a tag or the beginning of a hash stands for, and the line it is on. */
export function resolveRevision(
  repo: RepoRecord,
  revision: string
): { sha: string; branch: string } | undefined {
  if (isMain(revision)) return { sha: repo.head, branch: MAIN };
  const name = short(revision);
  const branch = repo.branches?.[name];
  if (branch) return { sha: branch.head, branch: name };
  const wanted = repo.tags?.[name]?.sha ?? (/^[0-9a-f]{7,40}$/.test(name) ? name : undefined);
  if (!wanted) return undefined;
  for (const line of [MAIN, ...Object.keys(repo.branches ?? {})]) {
    const found = historyOf(repo.key, line).find(({ sha }) => sha.startsWith(wanted));
    if (found) return { sha: found.sha, branch: line };
  }
  return undefined;
}

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
/** What git allows, as far as people get it wrong. */
const badName = (name: string): boolean =>
  !/^[\w][\w./-]{0,99}$/.test(name) || /\.\.|\/\/|[/.]$|\.lock$/.test(name) || /^[0-9a-f]{40}$/.test(name);

/** A copy of the files and of how they came about, to go on from. */
export async function createBranch(key: RepoKey, name: string, from = MAIN): Promise<Outcome> {
  const repo = repos.get().byKey[key];
  if (!repo || repo.deletedAt) return fail('404 Client Error: Repository Not Found');
  if (badName(name) && !/^refs\/pr\/\d+$/.test(name)) return fail(`400 Invalid branch name: ${name}`);
  if (isMain(name) || repo.branches?.[name]) return fail(`409 Reference already exists: ${name}`);
  const source = onBranch(repo, from);
  if (!source)
    return fail(
      repo.tags?.[from] || /^[0-9a-f]{7,40}$/.test(from)
        ? '400 [mirrorworld] A branch can only start where another branch ends, not at an older commit.'
        : `404 Client Error: Invalid rev id: ${from}`
    );
  const volume = `repo_${newId('hf').slice(3)}`;
  for (const { path } of source.files)
    if (await vfs.exists(source.volume, `/${path}`))
      await vfs.copy(source.volume, `/${path}`, volume, `/${path}`);
  commits.set((s) => {
    s.byKey[historyKey(key, name)] = /^refs\/pr\//.test(name) ? [] : [...historyOf(key, from)];
  });
  repos.set((s) => {
    const { files, readme, head } = source;
    (s.byKey[key].branches ??= {})[name] = { volume, files, readme, head, updatedAt: clock.now() };
  });
  return { ok: true };
}

export async function deleteBranch(key: RepoKey, name: string): Promise<Outcome> {
  const repo = repos.get().byKey[key];
  const branch = repo?.branches?.[name];
  if (isMain(name)) return fail('403 Forbidden: The default branch cannot be deleted.');
  if (!branch) return fail(`404 Client Error: Reference does not exist: ${name}`);
  const tagged = Object.values(repo.tags ?? {}).some(({ sha }) =>
    historyOf(key, name).some((commit) => commit.sha === sha)
  );
  // A tag keeps the commits it stands on, as in git.
  const kept = tagged ? `refs/kept/${branch.head}` : null;
  repos.set((s) => {
    const { branches = {} } = s.byKey[key];
    if (kept) branches[kept] = branches[name];
    delete branches[name];
  });
  commits.set((s) => {
    if (kept) s.byKey[historyKey(key, kept)] = s.byKey[historyKey(key, name)];
    delete s.byKey[historyKey(key, name)];
  });
  if (kept) return { ok: true };
  await vfs.removeVolume(branch.volume).catch(() => undefined);
  return { ok: true };
}

export function createTag(
  key: RepoKey,
  name: string,
  { revision = MAIN, message, at = clock.now() }: { revision?: string; message?: string; at?: Ms } = {}
): Outcome {
  const repo = repos.get().byKey[key];
  if (!repo) return fail('404 Client Error: Repository Not Found');
  if (badName(name)) return fail(`400 Invalid tag name: ${name}`);
  if (repo.tags?.[name]) return fail(`409 Tag reference exists already: ${name}`);
  const found = resolveRevision(repo, revision);
  if (!found) return fail(`404 Client Error: Invalid rev id: ${revision}`);
  repos.set((s) => {
    (s.byKey[key].tags ??= {})[name] = { sha: found.sha, at, ...(message?.trim() && { message }) };
  });
  return { ok: true };
}

export function deleteTag(key: RepoKey, name: string): Outcome {
  if (!repos.get().byKey[key]?.tags?.[name])
    return fail(`404 Client Error: Reference does not exist: ${name}`);
  repos.set((s) => void delete s.byKey[key].tags?.[name]);
  return { ok: true };
}
