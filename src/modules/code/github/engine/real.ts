import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { layOver } from '@/mirror/layers';
import { record } from '@/world/journal';
import { applyHunks, parseHunks } from '../../git/diff';
import { bytesOf } from '../../git/store';
import { getApi, getRawFile, getReal, peekReal } from '../data/client';
import { changeAt, changed, changeOf, fileIn, lensFor, nameNow } from './changes';
import { leads } from './orgs';
import { findRepo, keyOf, threads } from './state';
import { addEvent, setState, threadId } from './threads';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { MirrorApi, RawResponse } from '@/contracts/mirror';
import type { ApiComment, ApiFile, ApiIssue, ApiProfile, ApiRelease, ApiRepo, ApiUser } from '../data/api';
import type { Edit, RepoChange } from './changes';
import type { Outcome, Person, RepoKey, Thread } from './types';

/* The hand of whoever runs a company on its real repositories. */

const no = (error: string): { ok: false; error: string } => ({ ok: false, error });

export const repoPath = (full: string): string => `/repos/${full}`;
const listPath = (login: string): string => `/users/${login}/repos?per_page=100&sort=pushed`;

/** All public repositories of an account, as they really are. */
export const reposOf = async (login: string): Promise<ApiRepo[]> =>
  (await getReal<ApiRepo[]>(listPath(login))).data ?? [];
export const knownRepos = (login: string): ApiRepo[] => peekReal<ApiRepo[]>(listPath(login)) ?? [];

/** The face of the organisation for what it writes. */
export function voiceOf(login: string): ApiUser {
  const profile = peekReal<ApiProfile>(`/users/${login}`);
  return {
    login: profile?.login ?? login,
    avatar_url: profile?.avatar_url ?? `https://github.com/${login}.png?size=80`,
    type: 'Organization'
  };
}
export const personOfOrg = (login: string): Person => {
  const { login: name, avatar_url: avatarUrl } = voiceOf(login);
  return { login: name, avatarUrl, provenance: 'simulated' };
};

function spelled(full: string): string {
  const key = keyOf(full);
  const listed = knownRepos(full.split('/')[0]).find((repo) => keyOf(repo.full_name) === key);
  return listed?.full_name ?? peekReal<ApiRepo>(repoPath(full))?.full_name ?? full;
}

/** Changes a real repository in this world. From then on everybody sees it like that. */
export function changeRepo(full: string, recipe: (change: RepoChange) => void): RepoChange {
  const key = changeOf(full)?.key ?? keyOf(full);
  const name = changeAt(key)?.full ?? spelled(full);
  const at = clock.now();
  changed.set((s) => {
    const entry = (s.repos[key] ??= {
      key,
      full: name,
      companyId: leads(name.split('/')[0]) ?? undefined,
      at
    });
    entry.at = at;
    recipe(entry);
  });
  return changed.get().repos[key];
}

/** The name is free, on the real GitHub as far as it is known and here. */
export function nameTaken(owner: string, name: string): boolean {
  const key = keyOf(`${owner}/${name}`);
  const change = changeOf(key);
  if (findRepo(key)) return true;
  if (change) return !change.deletedAt && keyOf(nameNow(change)) === key;
  return knownRepos(owner).some((repo) => keyOf(repo.full_name) === key);
}

export function renameReal(full: string, name: string): Outcome<{ full: string }> {
  const slug = name
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .slice(0, 100);
  if (!slug) return no('New repository name must not be blank');
  const owner = full.split('/')[0];
  const known = changeOf(full)?.key ?? keyOf(full);
  if (keyOf(`${owner}/${slug}`) !== known && nameTaken(owner, slug))
    return no(`The repository ${slug} already exists on this account.`);
  const change = changeRepo(full, (entry) => {
    if (keyOf(`${owner}/${slug}`) === entry.key) delete entry.name;
    else entry.name = slug;
  });
  return { ok: true, full: nameNow(change) };
}

export function deleteReal(full: string): void {
  const change = changeRepo(full, (entry) => void (entry.deletedAt = clock.now()));
  record({
    text: `Deleted the repository ${nameNow(change)} from GitHub`,
    public: true,
    weight: 0.5,
    mine: true
  });
}

const randomSha = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const branchOf = async (full: string): Promise<string> =>
  (await getApi<ApiRepo>(repoPath(full))).data?.default_branch ?? 'main';

/** A text file of the default branch as it is here now. */
export const textOf = async (full: string, path: string): Promise<string | null> =>
  getRawFile(full, await branchOf(full), path);

export async function commitReal(
  full: string,
  input: { files: { path: string; text: string | null }[]; message: string; by?: ApiUser }
): Promise<Outcome<{ sha: string }>> {
  if ((await getApi<ApiRepo>(repoPath(full))).data?.archived)
    return no('This repository was archived. It is read-only.');
  const edits: Edit[] = [];
  for (const { path, text } of input.files) {
    const before = await textOf(full, path);
    if (before !== text) edits.push({ path, before, after: text });
  }
  if (!edits.length) return no('There are no changes to commit.');
  const sha = randomSha();
  const at = clock.now();
  changeRepo(full, (entry) => {
    entry.files = { ...entry.files, ...Object.fromEntries(edits.map(({ path, after }) => [path, after])) };
    entry.commits = [
      {
        sha,
        at,
        edits,
        message: input.message.trim() || 'Update files',
        by: input.by ?? voiceOf(full.split('/')[0])
      },
      ...(entry.commits ?? [])
    ].slice(0, 200);
    entry.updatedAt = at;
  });
  return { ok: true, sha };
}

/** Takes the newest change of files back, with a commit of its own as git does it. */
export async function revertReal(full: string): Promise<Outcome<{ title: string; paths: string[] }>> {
  const last = changeOf(full)?.commits?.find(({ message }) => !message.startsWith('Revert "'));
  if (!last) return no('nothing was changed in its files in this world');
  const title = last.message.split('\n')[0];
  const done = await commitReal(full, {
    files: last.edits.map(({ path, before }) => ({ path, text: before })),
    message: `Revert "${title}"\n\nThis reverts commit ${last.sha}.`
  });
  return done.ok ? { ok: true, title, paths: last.edits.map(({ path }) => path) } : done;
}

/* ---------------------------------------------------- releases ---------------------------------------------------- */

export async function releaseReal(
  full: string,
  input: { tag: string; title: string; notes: string; prerelease?: boolean; replaces?: string }
): Promise<Outcome<{ tag: string }>> {
  const tag = input.tag.trim();
  if (!tag || /[\s~^:?*[\\]|\.\.|^[-/.]|[/.]$/.test(tag)) return no('tag name is not well-formed');
  const { data } = await getApi<ApiRelease[]>(`${repoPath(full)}/releases?per_page=10`);
  const old = data?.find((release) => release.tag_name === tag);
  if (old && input.replaces !== tag) return no('tag name has already been taken by another release');
  const release: ApiRelease = {
    id: old?.id ?? -Math.floor(Math.random() * 1e9) - 1,
    tag_name: tag,
    name: input.title.trim() || tag,
    body: input.notes,
    prerelease: !!input.prerelease,
    published_at: old?.published_at ?? new Date(clock.now()).toISOString(),
    author: voiceOf(full.split('/')[0]),
    assets: old?.assets ?? []
  };
  changeRepo(full, (entry) => {
    entry.releases = [release, ...(entry.releases ?? []).filter(({ id }) => id !== release.id)];
    if (old && old.id > 0) entry.released = [...new Set([...(entry.released ?? []), old.id])];
  });
  return { ok: true, tag };
}
export const dropRelease = (full: string, id: number): void =>
  void changeRepo(full, (entry) => {
    entry.releases = entry.releases?.filter((release) => release.id !== id);
    if (id > 0) entry.released = [...new Set([...(entry.released ?? []), id])];
  });

/* ----------------------------------------------------- threads ---------------------------------------------------- */

const asPerson = (user: ApiUser | null): Person => ({
  login: user?.login ?? 'ghost',
  avatarUrl: user?.avatar_url,
  provenance: 'mirrored'
});

/** Takes a real conversation in hand: from now on it goes on here. The key stays the one of the real repository. */
export async function adopt(full: string, num: number): Promise<Thread | null> {
  const key: RepoKey = changeOf(full)?.key ?? keyOf(full);
  const id = threadId(key, num);
  const known = threads.get().byId[id];
  if (known) return known;
  const path = `${repoPath(full)}/issues/${num}`;
  const [{ data: issue }, { data: comments }] = await Promise.all([
    getApi<ApiIssue>(path),
    getApi<ApiComment[]>(`${path}/comments?per_page=60`)
  ]);
  if (!issue) return null;
  const at = Date.parse(issue.created_at);
  const thread: Thread = {
    id,
    repo: key,
    num,
    kind: issue.pull_request ? 'pull' : 'issue',
    title: issue.title,
    author: asPerson(issue.user),
    at,
    updatedAt: at,
    state: issue.pull_request?.merged_at ? 'merged' : issue.state,
    ...(issue.closed_at && { closedAt: Date.parse(issue.closed_at) }),
    labels: issue.labels.map(({ name }) => name),
    colors: Object.fromEntries(issue.labels.map(({ name, color }) => [name, color])),
    assigned: false,
    real: issue.state,
    events: [
      { id: newId('ghe'), kind: 'comment', author: asPerson(issue.user), text: issue.body ?? '', at },
      ...(comments ?? []).map((comment) => ({
        id: newId('ghe'),
        kind: 'comment' as const,
        author: asPerson(comment.user),
        text: comment.body,
        at: Date.parse(comment.created_at)
      }))
    ]
  };
  if (!threads.get().byId[id]) threads.set((s) => void (s.byId[id] = thread));
  return threads.get().byId[id];
}

/** Puts the changes of a real pull request into the files as they are here. */
export async function mergeReal(id: Id, by: Person): Promise<Outcome<{ sha: string }>> {
  const thread = threads.get().byId[id];
  if (!thread || thread.kind !== 'pull') return no('This is not a pull request.');
  if (thread.state !== 'open') return no('This pull request is not open.');
  const change = changeAt(thread.repo);
  const full = change ? nameNow(change) : spelled(thread.repo);
  const { data: list } = await getApi<ApiFile[]>(`${repoPath(full)}/pulls/${thread.num}/files?per_page=100`);
  if (!list?.length) return no('GitHub does not serve the changes of this pull request right now.');
  const files: { path: string; text: string | null }[] = [];
  for (const file of list) {
    if (file.status === 'removed') {
      files.push({ path: file.filename, text: null });
      continue;
    }
    if (file.patch === undefined) return no(`${file.filename} is not a text file.`);
    const before = file.status === 'added' ? '' : await textOf(full, file.previous_filename ?? file.filename);
    const after = before === null ? null : applyHunks(before, parseHunks(file.patch));
    if (after === null) return no(`Merge conflict in ${file.filename}`);
    if (file.previous_filename) files.push({ path: file.previous_filename, text: null });
    files.push({ path: file.filename, text: after });
  }
  const done = await commitReal(full, {
    files,
    message: `Merge pull request #${thread.num} from ${thread.author.login}\n\n${thread.title}`
  });
  if (!done.ok) return done;
  const at = clock.now();
  addEvent(id, { kind: 'merged', author: by, sha: done.sha, text: await branchOf(full), at });
  threads.set((s) => {
    s.byId[id].state = 'merged';
    s.byId[id].closedAt = at;
  });
  return done;
}
export { setState as setThreadState };

/* ------------------------------------------------- through every door --------------------------------------------- */

const REPO_PAGE = /^https:\/\/github\.com\/([^/?#]+\/[^/?#]+?)(?:\.git)?(?:\/(.*))?$/;
const RAW = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/(?:refs\/heads\/)?([^/]+)\/(.+)$/;
const API = 'https://api.github.com';

const answer = (url: string, status: number, body: string): RawResponse => ({
  status,
  contentType:
    body.startsWith('{') || body.startsWith('[') ? 'application/json' : 'text/plain; charset=utf-8',
  body,
  url
});

const toBase64 = (data: Uint8Array): string =>
  btoa(Array.from(data, (byte) => String.fromCharCode(byte)).join(''));

function overRaw(real: MirrorApi['raw']): MirrorApi['raw'] {
  return async (url, options) => {
    const { repos, orgs } = changed.get();
    if (!Object.keys(repos).length && !Object.keys(orgs).length) return real(url, options);
    if (url.startsWith(API)) {
      const lens = lensFor(url.slice(API.length), 'world');
      if (!lens) return real(url, options);
      if (lens.gone) return answer(url, 404, '{"message":"Not Found"}');
      if (lens.answer) return answer(url, 200, JSON.stringify(lens.answer));
      const got = await real(API + lens.path, options);
      if (got?.status !== 200 || !lens.patch || got.truncated || got.encoding) return got;
      return { ...got, body: JSON.stringify(lens.patch(JSON.parse(got.body))) };
    }
    const [, full, ref, path] = RAW.exec(url) ?? [];
    const change = changeOf(full ?? REPO_PAGE.exec(url)?.[1] ?? '');
    if (!change) return real(url, options);
    if (change.deletedAt || change.private) return answer(url, 404, '404: Not Found');
    if (!full) return real(url.replace(REPO_PAGE.exec(url)![1], change.full), options);
    const own = fileIn(full, decodeURIComponent(path));
    if (own === null) return answer(url, 404, '404: Not Found');
    if (own !== undefined)
      return options?.base64
        ? { ...answer(url, 200, ''), body: toBase64(bytesOf(own)), encoding: 'base64' }
        : answer(url, 200, own);
    return real(`https://raw.githubusercontent.com/${change.full}/${ref}/${path}`, options);
  };
}

export function startReal(): Unsubscribe[] {
  return [
    layOver('github', {
      raw: overRaw,
      githubRepo: (real) => async (full) => {
        const change = changeOf(full);
        if (!change) return real(full);
        if (change.deletedAt || change.private) return null;
        const got = await real(change.full);
        return (
          got && {
            ...got,
            fullName: nameNow(change),
            ...(change.description !== undefined && { description: change.description })
          }
        );
      },
      githubTree: (real) => async (full, limit) => {
        const change = changeOf(full);
        if (!change) return real(full, limit);
        if (change.deletedAt || change.private) return [];
        const got = await real(change.full, limit);
        if (!change.files) return got;
        return [
          ...got.filter(({ path }) => change.files![path] === undefined),
          ...Object.entries(change.files).flatMap(([path, content]) =>
            content === null ? [] : [{ path, content }]
          )
        ];
      }
    })
  ];
}
