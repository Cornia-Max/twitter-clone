import { clock } from '@/kernel/clock';
import { gitStore, textOf as asText } from '../../git/store';
import { getApi } from '../data/client';
import { changeOf } from './changes';
import { commitFiles } from './commits';
import { mergePull } from './pulls';
import {
  adopt,
  branchOf,
  changeRepo,
  commitReal,
  deleteReal,
  mergeReal,
  releaseReal,
  renameReal,
  repoPath,
  revertReal,
  textOf
} from './real';
import { deleteRepo, renameRepo, saveRelease, setArchived, setVisibility } from './repos';
import { allRepos, fullNameOf, github, keyOf, patchRepo, threads, threadsOf } from './state';
import { threadId } from './threads';
import type { Talk } from '@/world/orders';
import type { ApiIssue, ApiRelease } from '../data/api';
import type { Outcome, Person, RepoKey, RepoRecord, Thread } from './types';

/*
 * What is done at a repository, the same whether it is on the real GitHub with the changes of this world laid over it, or
 * was made here with files and a history of its own.
 */

/** GitHub answers this app sixty questions an hour. When they are used up, that is said as it is. */
export const LIMIT =
  'GitHub answers only so many questions an hour here, and they are used up. It works again within the hour';

/** What was put online here, and is not among the real ones. */
export const madeHere = (login: string): RepoRecord[] =>
  allRepos().filter(({ owner, removal }) => owner.toLowerCase() === login.toLowerCase() && !removal);
const own = (id: string): RepoRecord | undefined => {
  const { repos, moved } = github.get();
  return repos[keyOf(id)] ?? repos[moved[keyOf(id)] ?? ''];
};

export interface Look {
  private?: boolean;
  archived?: boolean;
  description?: string;
  homepage?: string;
  topics?: string[];
  issuesOff?: boolean;
}
export function dress(id: string, look: Look): void {
  const repo = own(id);
  if (!repo) return void changeRepo(id, (r) => void Object.assign(r, look));
  if (look.private !== undefined) setVisibility(repo.key, look.private);
  if (look.archived !== undefined) setArchived(repo.key, look.archived);
  patchRepo(repo.key, (r) => {
    r.description = look.description ?? r.description;
    r.homepage = look.homepage ?? r.homepage;
    r.topics = look.topics ?? r.topics;
    if (look.issuesOff !== undefined) r.hasIssues = !look.issuesOff;
  });
}

export async function rename(id: string, name: string): Promise<Outcome<{ full: string }>> {
  const repo = own(id);
  if (!repo) return renameReal(id, name);
  const done = await renameRepo(repo.key, name);
  return done.ok ? { ok: true, full: fullNameOf(done.repo) } : done;
}

export const drop = async (id: string): Promise<void> => {
  const repo = own(id);
  if (repo) await deleteRepo(repo.key);
  else deleteReal(id);
};

export const branchAt = async (id: string): Promise<string> => own(id)?.defaultBranch ?? (await branchOf(id));

export async function textAt(id: string, path: string): Promise<string | null> {
  const repo = own(id);
  if (!repo) return textOf(id, path);
  const store = gitStore(repo.volume);
  const file = (await store.filesOf(await store.ref(`refs/heads/${repo.defaultBranch}`))).get(path);
  return file ? asText(await store.blob(file.sha)) : null;
}

const signed = (person: Person): { name: string; email: string; at: number; zone: string } => ({
  name: person.name ?? person.login,
  email: `${person.login}@users.noreply.github.com`,
  at: Math.floor(clock.now() / 1000),
  zone: '+0000'
});

export async function put(
  id: string,
  files: { path: string; text: string | null }[],
  message: string,
  person: Person
): Promise<Outcome<{ sha: string }>> {
  const repo = own(id);
  if (!repo) return commitReal(id, { files, message });
  for (const { path, text } of files)
    if (text === null && (await textAt(id, path)) === null)
      return { ok: false, error: `there is no file ${path} in it` };
  return commitFiles(repo.key, {
    branch: repo.defaultBranch,
    files: files.map(({ path, text }) => ({ path, data: text })),
    message,
    author: signed(person),
    by: person
  });
}

/** Takes the newest change of the files back, with a commit of its own. */
export async function undo(id: string, person: Person): Promise<Outcome<{ title: string; paths: string[] }>> {
  const repo = own(id);
  if (!repo) return revertReal(id);
  const store = gitStore(repo.volume);
  const tip = await store.ref(`refs/heads/${repo.defaultBranch}`);
  const last = tip ? await store.commit(tip) : null;
  if (!tip || !last?.parents.length)
    return { ok: false, error: 'nothing was changed in its files since it was opened' };
  const [now, before] = await Promise.all([store.filesOf(tip), store.filesOf(last.parents[0])]);
  const files: { path: string; data: Uint8Array | null }[] = [];
  for (const path of new Set([...now.keys(), ...before.keys()])) {
    const old = before.get(path);
    if (old?.sha !== now.get(path)?.sha) files.push({ path, data: old ? await store.blob(old.sha) : null });
  }
  const title = last.message.split('\n')[0];
  const done = await commitFiles(repo.key, {
    branch: repo.defaultBranch,
    files,
    message: `Revert "${title}"\n\nThis reverts commit ${tip}.`,
    author: signed(person),
    by: person
  });
  return done.ok ? { ok: true, title, paths: files.map(({ path }) => path) } : done;
}

/** What was released and committed so far, for whoever writes the notes. null: GitHub does not say. */
export async function past(
  id: string
): Promise<{ releases: { tag: string; at: string; notes: string }[]; commits: string[] } | null> {
  const repo = own(id);
  if (repo) {
    const store = gitStore(repo.volume);
    const commits: string[] = [];
    let at = await store.ref(`refs/heads/${repo.defaultBranch}`);
    while (at && commits.length < 35) {
      const commit = await store.commit(at);
      commits.push(commit.message.split('\n')[0]);
      at = commit.parents[0] ?? null;
    }
    return {
      releases: repo.releases.map(({ tag, at: when, notes }) => ({
        tag,
        at: new Date(when).toISOString().slice(0, 10),
        notes
      })),
      commits
    };
  }
  const [{ data }, { data: log }] = await Promise.all([
    getApi<ApiRelease[]>(`${repoPath(id)}/releases?per_page=10`),
    getApi<{ commit: { message: string } }[]>(`${repoPath(id)}/commits?sha=${await branchOf(id)}&per_page=35`)
  ]);
  return (
    data && {
      releases: data.map(({ tag_name: tag, published_at, body }) => ({
        tag,
        at: published_at.slice(0, 10),
        notes: body ?? ''
      })),
      commits: (log ?? []).map(({ commit }) => commit.message.split('\n')[0])
    }
  );
}

export async function launch(
  id: string,
  input: { tag: string; title: string; notes: string; prerelease: boolean }
): Promise<Outcome<{ tag: string }>> {
  const repo = own(id);
  return repo
    ? saveRelease(repo.key, { ...input, target: repo.defaultBranch, draft: false, assets: [] })
    : releaseReal(id, input);
}

export const keyAt = (id: string): RepoKey => own(id)?.key ?? changeOf(id)?.key ?? keyOf(id);

/** The open issues or pull requests, the newest first. null: GitHub does not say. */
export async function openTalks(id: string, kind: Thread['kind'] | null): Promise<Talk[] | null> {
  const here = threadsOf(keyAt(id));
  const { data } = own(id)
    ? { data: [] }
    : await getApi<ApiIssue[]>(`${repoPath(id)}/issues?state=open&per_page=100`);
  const taken = new Set(here.map(({ num }) => num));
  const open = [
    ...here
      .filter(({ state, kind: is }) => state === 'open' && (!kind || is === kind))
      .map(({ num, title, at }) => ({ num, title, at })),
    ...(data ?? [])
      .filter(
        ({ number, pull_request }) => !taken.has(number) && (!kind || (kind === 'pull') === !!pull_request)
      )
      .map(({ number: num, title, created_at }) => ({ num, title, at: Date.parse(created_at) }))
  ].sort((a, b) => b.at - a.at);
  return !data && !open.length ? null : open;
}
export const talkAt = async (id: string, num: number): Promise<Thread | null> =>
  own(id) ? (threads.get().byId[threadId(keyAt(id), num)] ?? null) : adopt(id, num);

export const join = (id: string, thread: Thread, by: Person): Promise<Outcome<{ sha: string }>> =>
  own(id) ? mergePull(thread.id, by, { method: 'merge' }) : mergeReal(thread.id, by);
