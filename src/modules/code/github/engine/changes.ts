import { createSlice } from '@/kernel/slice';
import { diffTexts, hunkHeader } from '../../git/diff';
import { leads } from './orgs';
import { keyOf, threadsOf } from './state';
import type { Id, Ms } from '@/contracts/common';
import type {
  ApiCommit,
  ApiCommitDetail,
  ApiProfile,
  ApiRelease,
  ApiRepo,
  ApiSearch,
  ApiTree,
  ApiUser
} from '../data/api';
import type { RepoKey, RepoRole } from './types';

/*
 * What whoever runs a company changes at its real repositories. The real ones stay as they are: this lies over them, and
 * every page, list, search, program and person of this world sees them through it.
 */

export interface Edit {
  path: string;
  before: string | null;
  after: string | null;
}
export interface OwnCommit {
  sha: string;
  message: string;
  at: Ms;
  by: ApiUser;
  edits: Edit[];
}
export interface RepoChange {
  /** The real one. Stays when it is renamed. */
  key: RepoKey;
  /** As it is written on the real GitHub. */
  full: string;
  companyId?: Id;
  at: Ms;
  deletedAt?: Ms;
  private?: boolean;
  archived?: boolean;
  /** Its name in this world. */
  name?: string;
  description?: string;
  homepage?: string;
  topics?: string[];
  issuesOff?: boolean;
  /** By path. null: taken out. */
  files?: Record<string, string | null>;
  /** Newest first. */
  commits?: OwnCommit[];
  releases?: ApiRelease[];
  /** Real releases that were taken off. */
  released?: number[];
  access?: { login: string; name?: string; actorId?: Id; role: RepoRole; at: Ms }[];
  updatedAt?: Ms;
}
export interface OrgChange {
  name?: string;
  bio?: string;
  blog?: string;
  location?: string;
}

export const changed = createSlice('github_changed', () => ({
  repos: {} as Record<RepoKey, RepoChange>,
  orgs: {} as Record<string, OrgChange>
}));

const ownerOf = (full: string): string => full.split('/')[0];
export const nameNow = (change: RepoChange): string =>
  change.name ? `${ownerOf(change.full)}/${change.name}` : change.full;
export const changeAt = (key: RepoKey): RepoChange | undefined => changed.get().repos[key];
/** By the name it has here or on the real GitHub. */
export function changeOf(full: string, repos = changed.get().repos): RepoChange | undefined {
  const key = keyOf(full);
  return Object.values(repos).find((change) => change.name && keyOf(nameNow(change)) === key) ?? repos[key];
}
/** Whether anything is still different from the real one. */
export const differs = (change: RepoChange): boolean =>
  !!(
    change.deletedAt ||
    change.private ||
    change.archived !== undefined ||
    change.name ||
    change.description !== undefined ||
    change.homepage !== undefined ||
    change.topics ||
    change.issuesOff !== undefined ||
    change.commits?.length ||
    change.releases?.length ||
    change.released?.length
  );

/** 'world': whoever does not work there. A private repository does not exist for them. */
export type Eyes = 'house' | 'world';
export const eyesFor = (owner: string): Eyes => (leads(owner) ? 'house' : 'world');
const hidden = (change: RepoChange, eyes: Eyes): boolean =>
  !!change.deletedAt || (!!change.private && eyes === 'world');

const iso = (at: Ms): string => new Date(at).toISOString();

function patchRepo(repo: ApiRepo, change: RepoChange): ApiRepo {
  const full = nameNow(change);
  const taken = threadsOf(change.key).filter(({ real }) => real);
  const closed = taken.filter(({ real, state }) => real === 'open' && state !== 'open').length;
  const opened = taken.filter(({ real, state }) => real === 'closed' && state === 'open').length;
  return {
    ...repo,
    full_name: full,
    name: full.split('/')[1],
    ...(change.description !== undefined && { description: change.description }),
    ...(change.homepage !== undefined && { homepage: change.homepage }),
    ...(change.topics && { topics: change.topics }),
    ...(change.archived !== undefined && { archived: change.archived }),
    ...(change.private && { private: true }),
    ...(change.issuesOff !== undefined && { has_issues: !change.issuesOff }),
    ...(change.commits?.[0] && { pushed_at: iso(change.commits[0].at) }),
    open_issues_count: Math.max(0, repo.open_issues_count - closed + opened)
  };
}
/** A list with repositories in it, as it is here. */
const patchList = (list: ApiRepo[], eyes: Eyes): ApiRepo[] => {
  const { repos } = changed.get();
  if (!Object.keys(repos).length) return list;
  return list.flatMap((repo) => {
    const change = repos[keyOf(repo.full_name)];
    if (!change) return [repo];
    return hidden(change, eyes) ? [] : [patchRepo(repo, change)];
  });
};

function patchTree(tree: ApiTree, change: RepoChange): ApiTree {
  if (!change.files) return tree;
  const files = Object.entries(change.files);
  const list = tree.tree.filter(({ path }) => change.files![path] === undefined);
  for (const [path, text] of files)
    if (text !== null)
      list.push({
        path,
        mode: tree.tree.find((entry) => entry.path === path)?.mode ?? '100644',
        type: 'blob',
        size: new TextEncoder().encode(text).length,
        sha: `${change.commits?.[0]?.sha.slice(0, 12) ?? ''}${path}`
      });
  return {
    ...tree,
    sha: change.commits?.[0]?.sha ?? tree.sha,
    tree: list.sort((a, b) => a.path.localeCompare(b.path))
  };
}

const asCommit = ({ sha, message, at, by }: OwnCommit, parent?: string): ApiCommit => ({
  sha,
  commit: {
    message,
    author: { name: by.login, email: `${by.login}@users.noreply.github.com`, date: iso(at) },
    committer: { name: by.login, date: iso(at) }
  },
  author: by,
  parents: parent ? [{ sha: parent }] : []
});
function asDetail(commit: OwnCommit): ApiCommitDetail {
  const files = commit.edits.map(({ path, before, after }) => {
    const hunks = diffTexts(before ?? '', after ?? '');
    const lines = hunks.flatMap(({ lines: all }) => all);
    return {
      filename: path,
      status: before === null ? 'added' : after === null ? 'removed' : 'modified',
      additions: lines.filter(({ op }) => op === '+').length,
      deletions: lines.filter(({ op }) => op === '-').length,
      patch: hunks
        .map((hunk) => [hunkHeader(hunk), ...hunk.lines.map(({ op, text }) => `${op}${text}`)].join('\n'))
        .join('\n')
    };
  });
  return { ...asCommit(commit), files };
}

export interface Lens {
  /** Where the real answer is. */
  path: string;
  /** It cannot be found here. */
  gone?: boolean;
  /** Only this world knows the answer. */
  answer?: unknown;
  patch?: (data: unknown) => unknown;
  /** What was added here, for when GitHub does not answer and the rest cannot be known. */
  known?: unknown[];
}

/** How the answer of GitHub's API at this address looks through what was changed here. null: it does not. */
export function lensFor(path: string, eyes: Eyes): Lens | null {
  const { repos, orgs } = changed.get();
  if (!Object.keys(repos).length && !Object.keys(orgs).length) return null;
  const [, full, rest = ''] = /^\/repos\/([^/?]+\/[^/?]+)([/?].*)?$/.exec(path) ?? [];
  if (full) {
    const change = changeOf(full);
    if (!change) return null;
    if (hidden(change, eyes)) return { path, gone: true };
    return inRepo(change, `/repos/${change.full}${rest}`, rest);
  }
  const [, login, what = ''] = /^\/(?:users|orgs)\/([^/?]+)(\/repos)?(?:\?.*)?$/.exec(path) ?? [];
  if (login && what) return { path, patch: (data) => patchList(data as ApiRepo[], eyes) };
  if (login) {
    const org = orgs[login.toLowerCase()];
    const away = Object.values(repos).filter(
      (change) => keyOf(ownerOf(change.full)) === login.toLowerCase() && hidden(change, eyes)
    ).length;
    return {
      path,
      patch: (data) => {
        const profile = data as ApiProfile;
        return { ...profile, ...org, public_repos: Math.max(0, profile.public_repos - away) };
      }
    };
  }
  if (path.startsWith('/search/repositories'))
    return {
      path,
      patch: (data) => {
        const found = data as ApiSearch<ApiRepo>;
        return { ...found, items: patchList(found.items, eyes) };
      }
    };
  return null;
}

function inRepo(change: RepoChange, path: string, rest: string): Lens {
  const [where, search = ''] = rest.split('?');
  const query = new URLSearchParams(search);
  const parts = where.split('/').filter(Boolean);
  const own = change.commits ?? [];
  if (!parts.length) return { path, patch: (data) => patchRepo(data as ApiRepo, change) };
  if (parts[0] === 'git' && parts[1] === 'trees')
    return { path, patch: (data) => patchTree(data as ApiTree, change) };
  if (parts[0] === 'commits' && parts[1]) {
    const commit = own.find(({ sha }) => sha.startsWith(parts[1]));
    return commit ? { path, answer: asDetail(commit) } : { path };
  }
  if (parts[0] === 'commits') {
    const at = query.get('path');
    const mine = own.filter(
      ({ edits }) => !at || edits.some((edit) => edit.path === at || edit.path.startsWith(`${at}/`))
    );
    if (!mine.length || (query.get('page') ?? '1') !== '1') return { path };
    const known = mine.map((commit, i) => asCommit(commit, mine[i + 1]?.sha));
    return { path, known, patch: (data) => [...known, ...(data as ApiCommit[])] };
  }
  if (parts[0] === 'releases')
    return {
      path,
      known: change.releases,
      patch: (data) => [
        ...(change.releases ?? []),
        ...(data as ApiRelease[]).filter(({ id }) => !change.released?.includes(id))
      ]
    };
  if (parts[0] === 'issues' && !parts[1] && change.issuesOff) return { path, answer: [] };
  return { path };
}

/** A file as it is here: a text, null when it was taken out, undefined when nobody touched it. */
export const fileIn = (full: string, path: string): string | null | undefined =>
  changeOf(full)?.files?.[path];
