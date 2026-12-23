import { clock } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { apiOf } from '../data/api';
import { getHub, getHubText } from '../data/client';
import { createBranch, deleteBranch, historyOf } from './branches';
import { isText } from './inspect';
import { commit, readFile } from './repos';
import { findRepo, hub, keyOf, pathOf, repos, threads } from './state';
import { addEvent, openThread, setStatus } from './threads';
import type { Ms } from '@/contracts/common';
import type { RepoType } from '@/contracts/hub';
import type { ApiDiscussionPage } from '../data/api';
import type { Outcome, Upload } from './repos';
import type { Person, Thread } from './types';

export const refOf = (thread: Pick<Thread, 'num'>): string => `refs/pr/${thread.num}`;

/** The number git gives what it proposes, the same each time somebody asks. */
export const hashOf = (thread: Pick<Thread, 'id' | 'patch'>): string =>
  Array.from({ length: 5 }, (_, i) =>
    hash(`${i}/${thread.id}/${thread.patch?.map(({ after }) => after).join()}`)
      .toString(16)
      .padStart(8, '0')
  ).join('');

const textOf = async (upload: Upload): Promise<string | null> => {
  const content = upload.content ?? (await vfs.raw(upload.from.volume, upload.from.path));
  if (typeof content === 'string') return content;
  return isText(upload.path, Math.max(content.length, upload.size ?? 0))
    ? new TextDecoder().decode(content)
    : null;
};

/** A change to a repo from somebody who may not, or does not want to, commit it right away. */
export async function openPull(input: {
  repoId: string;
  type: RepoType;
  title: string;
  body?: string;
  author: Person;
  add: Upload[];
  remove?: string[];
  at?: Ms;
}): Promise<Outcome<{ thread: Thread }>> {
  const { type, title, body = '', author, add, remove = [], at } = input;
  const repo = findRepo(type, input.repoId);
  if (repo?.discussionsOff)
    return { ok: false, error: '403 Forbidden: Discussions are disabled for this repository.' };
  const before = async (path: string): Promise<string> =>
    repo
      ? repo.files.some((file) => file.path === path)
        ? readFile(repo, path).catch(() => '')
        : ''
      : ((await getHubText(`${pathOf(type, input.repoId)}/raw/main/${path}`)).text ?? '');
  const patch: NonNullable<Thread['patch']> = [];
  const files: NonNullable<Thread['files']> = [];
  for (const upload of add) {
    const after = await textOf(upload);
    if (after === null)
      files.push({
        path: upload.path,
        size: Math.max(
          upload.size ?? 0,
          upload.content?.length ?? (await vfs.stat(upload.from!.volume, upload.from!.path))?.size ?? 0
        )
      });
    else {
      const old = await before(upload.path);
      if (old !== after) patch.push({ path: upload.path, before: old, after });
    }
  }
  if (!repo && (files.length || remove.length))
    return {
      ok: false,
      error:
        '403 [mirrorworld] A pull request to a repository of the real Hub can only change text files in this world.'
    };
  for (const path of remove) patch.push({ path, before: await before(path), after: '' });
  if (!patch.length && !files.length)
    return {
      ok: false,
      error: 'No files have been modified since last commit. Skipping to prevent empty commit.'
    };
  const taken = repo ? null : await getHub<ApiDiscussionPage>(`${apiOf(type, input.repoId)}/discussions`);
  const thread = openThread({
    after: taken?.data?.discussions[0]?.num,
    key: repo?.key ?? keyOf(type, input.repoId),
    title,
    text: body,
    author,
    patch,
    at,
    files
  });
  if (repo) {
    const made = await createBranch(repo.key, refOf(thread));
    if (made.ok) await commit(repo.key, { title, body, author, add, remove, at, branch: refOf(thread) });
  }
  return { ok: true, thread };
}

/** Applies it: as a commit to a repo of this world, or laid over the file of a real one. Null when it worked. */
export async function mergePull(threadId: string, by: Person, at = clock.now()): Promise<string | null> {
  const thread = threads.get().byId[threadId];
  if (!thread?.patch || thread.status !== 'open') return 'This pull request cannot be merged';
  const repo = repos.get().byKey[thread.key];
  if (!repo) {
    hub.set((s) => {
      for (const { path, after } of thread.patch ?? [])
        (s.overlays[thread.key] ??= {})[path] = { text: after, at, num: thread.num };
    });
    setStatus(threadId, 'merged', by, at);
    return null;
  }
  for (const { path, before } of thread.patch) {
    const now = repo.files.some((file) => file.path === path)
      ? await readFile(repo, path).catch(() => '')
      : '';
    if (now.trimEnd() !== before.trimEnd())
      return 'This branch has merge conflicts: the file changed since the pull request was opened.';
  }
  const branch = repo.branches?.[refOf(thread)];
  const changed = [
    ...new Set(historyOf(repo.key, refOf(thread)).flatMap(({ changes }) => changes.map(({ path }) => path)))
  ];
  const there = (path: string): { size: number } | undefined =>
    branch?.files.find((file) => file.path === path);
  const done = await commit(repo.key, {
    title: `${thread.title} (#${thread.num})`,
    body: thread.events[0]?.text,
    author: thread.author,
    add: branch
      ? changed.flatMap((path) => {
          const file = there(path);
          return file ? [{ path, from: { volume: branch.volume, path: `/${path}` }, size: file.size }] : [];
        })
      : thread.patch.map(({ path, after }) => ({ path, content: after })),
    remove: branch ? changed.filter((path) => !there(path)) : [],
    pr: thread.num,
    at
  });
  if (!done.ok) return done.error;
  if (branch) await deleteBranch(repo.key, refOf(thread));
  addEvent(threadId, { kind: 'commit', author: by, text: done.sha, at });
  setStatus(threadId, 'merged', by, at);
  return null;
}
