import { mirror } from '@/mirror';
import { clock } from '@/kernel/clock';
import { commitDiff, historyOf, historyOfPath, lastTouched } from '../../git/history';
import { parseHunks } from '../../git/diff';
import { bytesOf, gitStore, isBinary, textOf } from '../../git/store';
import { asPerson, identicon, isMyEmail, me } from '../engine/account';
import { ensureHistory } from '../engine/commits';
import { totalAt } from '../engine/growth';
import { canSee, hasStarred } from '../engine/repos';
import { findRepo, fullNameOf, github, threadsOf } from '../engine/state';
import { changeOf, differs, nameNow } from '../engine/changes';
import { getApi, getRawFile } from './client';
import type { FileDiff } from '../../git/history';
import type { Commit } from '../../git/store';
import type { RepoChange } from '../engine/changes';
import type { Person, RepoRecord } from '../engine/types';
import type { ApiBranch, ApiCommit, ApiCommitDetail, ApiFile, ApiRepo, ApiTree, ApiUser } from './api';

/** A repository as its page shows it, whether it exists in this world or is read from the real GitHub. */
export interface RepoView {
  own?: RepoRecord;
  /** What the company that owns the real one changed here. */
  change?: RepoChange;
  fullName: string;
  owner: string;
  name: string;
  ownerAvatar?: string;
  description: string;
  homepage: string;
  topics: string[];
  private: boolean;
  archived: boolean;
  parent?: string;
  stars: number;
  forks: number;
  watchers: number;
  openIssues: number;
  openPulls: number;
  hasIssues: boolean;
  defaultBranch: string;
  license?: string;
  createdAt: number;
  pushedAt: number;
}

export const personOfApi = (user: ApiUser | null): Person => ({
  login: user?.login ?? 'ghost',
  avatarUrl: user?.avatar_url,
  provenance: 'mirrored'
});

export function viewOwn(repo: RepoRecord): RepoView {
  const now = clock.now();
  const open = threadsOf(repo.key).filter(({ state }) => state === 'open');
  const starred = hasStarred(fullNameOf(repo)) ? 1 : 0;
  return {
    own: repo,
    fullName: fullNameOf(repo),
    owner: repo.owner,
    name: repo.name,
    ownerAvatar: avatarOf(repo.owner),
    description: repo.description,
    homepage: repo.homepage,
    topics: repo.topics,
    private: repo.private,
    archived: repo.archived,
    parent: repo.parent,
    stars: totalAt(repo.growth, 'stars', now) + starred,
    forks: totalAt(repo.growth, 'forks', now),
    watchers: github.get().watching[repo.key] ? 1 : 0,
    openIssues: open.filter(({ kind }) => kind === 'issue').length,
    openPulls: open.filter(({ kind }) => kind === 'pull').length,
    hasIssues: repo.hasIssues,
    defaultBranch: repo.defaultBranch,
    createdAt: repo.createdAt,
    pushedAt: repo.pushedAt
  };
}
const avatarOf = (login: string): string => {
  const account = me();
  return account?.username.toLowerCase() === login.toLowerCase() && account.avatarUrl
    ? account.avatarUrl
    : identicon(login);
};

const changedOf = (full: string): RepoChange | undefined => {
  const change = changeOf(full);
  return change && differs(change) ? change : undefined;
};

export const viewApi = (repo: ApiRepo): RepoView => ({
  change: changedOf(repo.full_name),
  fullName: repo.full_name,
  owner: repo.owner.login,
  name: repo.name,
  ownerAvatar: repo.owner.avatar_url,
  description: repo.description ?? '',
  homepage: repo.homepage ?? '',
  topics: repo.topics ?? [],
  private: !!repo.private,
  archived: repo.archived,
  parent: repo.parent?.full_name,
  stars: repo.stargazers_count + (hasStarred(repo.full_name) ? 1 : 0),
  forks: repo.forks_count,
  watchers: repo.subscribers_count ?? 0,
  // GitHub counts pull requests as issues here; the page corrects it once it knows both.
  openIssues: repo.open_issues_count,
  openPulls: 0,
  hasIssues: repo.has_issues !== false,
  defaultBranch: repo.default_branch,
  license: repo.license && repo.license.spdx_id !== 'NOASSERTION' ? repo.license.name : undefined,
  createdAt: Date.parse(repo.created_at),
  pushedAt: Date.parse(repo.pushed_at)
});

export type Loaded<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'offline' };

export async function loadRepo(fullName: string): Promise<Loaded<RepoView>> {
  const own = findRepo(fullName);
  if (own) {
    if (!canSee(own)) return { state: 'missing' };
    await ensureHistory(own);
    return { state: 'ok', data: viewOwn(findRepo(fullName) ?? own) };
  }
  const { data, status } = await getApi<ApiRepo>(`/repos/${fullName}`);
  if (data) return { state: 'ok', data: viewApi(data) };
  if (status === 404 || status === 451) return { state: 'missing' };
  // The hourly allowance is used up: our own server may still know it.
  const change = changedOf(fullName);
  const known = await mirror.githubRepo(change?.full ?? fullName);
  if (!known) return { state: 'offline' };
  const [owner, name] = (change ? nameNow(change) : known.fullName).split('/');
  return {
    state: 'ok',
    data: {
      change,
      fullName: `${owner}/${name}`,
      owner,
      name,
      ownerAvatar: `https://github.com/${owner}.png?size=80`,
      description: change?.description ?? known.description,
      homepage: change?.homepage ?? '',
      topics: change?.topics ?? [],
      private: !!change?.private,
      archived: !!change?.archived,
      stars: known.stars + (hasStarred(known.fullName) ? 1 : 0),
      forks: known.forks,
      watchers: known.watchers ?? 0,
      openIssues: 0,
      openPulls: 0,
      hasIssues: !change?.issuesOff,
      defaultBranch: known.defaultBranch,
      createdAt: 0,
      pushedAt: 0
    }
  };
}

/* ------------------------------------------------------- files ----------------------------------------------------- */

export interface TreeFile {
  path: string;
  mode: string;
  sha: string;
  size?: number;
}
export interface Tree {
  /** The commit, where it is known. */
  tip: string | null;
  files: TreeFile[];
  truncated: boolean;
}

export async function loadTree(repo: RepoView, ref: string): Promise<Loaded<Tree>> {
  if (repo.own) {
    const store = gitStore(repo.own.volume);
    const tip = await store.resolve(ref);
    if (!tip)
      return ref === repo.defaultBranch
        ? { state: 'ok', data: { tip: null, files: [], truncated: false } }
        : { state: 'missing' };
    const files = [...(await store.filesOf(tip))].map(([path, entry]) => ({ path, ...entry }));
    return { state: 'ok', data: { tip, files, truncated: false } };
  }
  const { data, status } = await getApi<ApiTree>(
    `/repos/${repo.fullName}/git/trees/${encodeURIComponent(ref)}?recursive=1`
  );
  if (data)
    return {
      state: 'ok',
      data: {
        tip: data.sha,
        truncated: data.truncated,
        files: data.tree.filter(({ type }) => type !== 'tree')
      }
    };
  if (status === 404 || status === 409) return { state: 'missing' };
  const files = ref === repo.defaultBranch ? await mirror.githubTree(repo.fullName, 600) : [];
  if (!files.length) return { state: 'offline' };
  return {
    state: 'ok',
    data: {
      tip: null,
      truncated: files.length >= 600,
      files: files.map(({ path, content }) => ({ path, mode: '100644', sha: '', size: content.length }))
    }
  };
}

export interface FileContent {
  data: Uint8Array;
  /** Null for binary files. */
  text: string | null;
}
const asContent = (data: Uint8Array): FileContent => ({ data, text: isBinary(data) ? null : textOf(data) });

export async function loadFile(repo: RepoView, ref: string, path: string): Promise<Loaded<FileContent>> {
  if (repo.own) {
    const store = gitStore(repo.own.volume);
    const tip = await store.resolve(ref);
    const entry = (await store.filesOf(tip)).get(path);
    return entry ? { state: 'ok', data: asContent(await store.blob(entry.sha)) } : { state: 'missing' };
  }
  const text = await getRawFile(repo.fullName, ref, path);
  if (text !== null) return { state: 'ok', data: { data: bytesOf(text), text } };
  const known =
    ref === repo.defaultBranch
      ? (await mirror.githubTree(repo.fullName, 600)).find((file) => file.path === path)
      : undefined;
  return known
    ? { state: 'ok', data: { data: bytesOf(known.content), text: known.content } }
    : { state: 'offline' };
}

/* ------------------------------------------------------ commits ---------------------------------------------------- */

export interface CommitView {
  sha: string;
  title: string;
  body: string;
  author: Person;
  at: number;
  parents: string[];
}

export function viewCommit({ sha, message, author, parents }: Commit): CommitView {
  const [title, ...rest] = message.trim().split('\n');
  const login = /^(?:\d+\+)?([\w-]+)@users\.noreply\.github\.com$/.exec(author.email)?.[1];
  const mine = isMyEmail(author.email);
  return {
    sha,
    title,
    body: rest.join('\n').trim(),
    author: mine
      ? asPerson()
      : {
          login: login ?? author.name,
          name: author.name,
          avatarUrl: login ? identicon(login) : undefined,
          provenance: 'fictional'
        },
    at: author.at * 1000,
    parents
  };
}
const viewApiCommit = ({ sha, commit, author, parents }: ApiCommit): CommitView => {
  const [title, ...rest] = commit.message.split('\n');
  return {
    sha,
    title,
    body: rest.join('\n').trim(),
    author: author
      ? personOfApi(author)
      : { login: commit.author.name, name: commit.author.name, provenance: 'mirrored' },
    at: Date.parse(commit.committer.date),
    parents: parents.map((parent) => parent.sha)
  };
};

export const COMMITS_PER_PAGE = 35;
export async function loadCommits(
  repo: RepoView,
  ref: string,
  options: { path?: string; page?: number } = {}
): Promise<Loaded<{ commits: CommitView[]; more: boolean; total?: number; partial?: boolean }>> {
  const { path, page = 1 } = options;
  if (repo.own) {
    const store = gitStore(repo.own.volume);
    const tip = await store.resolve(ref);
    if (!tip) return { state: 'ok', data: { commits: [], more: false, total: 0 } };
    const all = path ? await historyOfPath(store, tip, path, 1000) : await historyOf(store, tip);
    const from = (page - 1) * COMMITS_PER_PAGE;
    return {
      state: 'ok',
      data: {
        commits: all.slice(from, from + COMMITS_PER_PAGE).map(viewCommit),
        more: all.length > from + COMMITS_PER_PAGE,
        total: all.length
      }
    };
  }
  const query = new URLSearchParams({ sha: ref, per_page: String(COMMITS_PER_PAGE) });
  if (page > 1) query.set('page', String(page));
  if (path) query.set('path', path);
  const { data, status, partial } = await getApi<ApiCommit[]>(`/repos/${repo.fullName}/commits?${query}`);
  if (!data) return { state: status === 404 ? 'missing' : 'offline' };
  return {
    state: 'ok',
    data: { commits: data.map(viewApiCommit), more: data.length === COMMITS_PER_PAGE, partial }
  };
}

const viewApiFile = (file: ApiFile): FileDiff => ({
  path: file.filename,
  from: file.previous_filename,
  status:
    file.status === 'added' || file.status === 'removed' || file.status === 'renamed'
      ? file.status
      : 'modified',
  additions: file.additions,
  deletions: file.deletions,
  binary: file.patch === undefined && !file.additions && !file.deletions,
  hunks: parseHunks(file.patch ?? '')
});
export const viewApiFiles = (files: ApiFile[] = []): FileDiff[] => files.map(viewApiFile);

export async function loadCommit(
  repo: RepoView,
  sha: string
): Promise<Loaded<{ commit: CommitView; files: FileDiff[] }>> {
  if (repo.own) {
    const store = gitStore(repo.own.volume);
    const full = await store.resolve(sha);
    if (!full) return { state: 'missing' };
    return {
      state: 'ok',
      data: { commit: viewCommit(await store.commit(full)), files: await commitDiff(store, full) }
    };
  }
  const { data, status } = await getApi<ApiCommitDetail>(`/repos/${repo.fullName}/commits/${sha}`);
  if (!data) return { state: status === 404 || status === 422 ? 'missing' : 'offline' };
  return { state: 'ok', data: { commit: viewApiCommit(data), files: viewApiFiles(data.files) } };
}

/** Last commit per entry of a directory. Real repositories do not tell without a request for each. */
export async function loadTouched(
  repo: RepoView,
  tip: string | null,
  dir: string
): Promise<Map<string, CommitView>> {
  if (!repo.own || !tip) return new Map();
  const found = await lastTouched(gitStore(repo.own.volume), tip, dir);
  return new Map([...found].map(([name, commit]) => [name, viewCommit(commit)]));
}

export async function loadBranches(repo: RepoView): Promise<{ name: string; sha: string }[]> {
  if (repo.own) return gitStore(repo.own.volume).branches();
  const { data } = await getApi<ApiBranch[]>(`/repos/${repo.fullName}/branches?per_page=100`);
  return (
    data?.map(({ name, commit }) => ({ name, sha: commit.sha })) ?? [{ name: repo.defaultBranch, sha: '' }]
  );
}
export async function loadTags(repo: RepoView): Promise<{ name: string; sha: string }[]> {
  if (repo.own) return (await gitStore(repo.own.volume).tags()).reverse();
  const { data } = await getApi<ApiBranch[]>(`/repos/${repo.fullName}/tags?per_page=60`);
  return data?.map(({ name, commit }) => ({ name, sha: commit.sha })) ?? [];
}

/** Sizes of the files of an own repository, for the language bar and the size of its archive. */
const sizes = new Map<string, number>();
export async function withSizes(repo: RepoView, files: TreeFile[]): Promise<TreeFile[]> {
  const { own } = repo;
  if (!own) return files;
  const store = gitStore(own.volume);
  return Promise.all(
    files.slice(0, 3000).map(async (file) => {
      let size = sizes.get(file.sha);
      if (size === undefined) sizes.set(file.sha, (size = (await store.blob(file.sha)).length));
      return { ...file, size };
    })
  );
}
