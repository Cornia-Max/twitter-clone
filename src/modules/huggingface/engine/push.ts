import { basename, normalizePath, vfs } from '@/kernel/vfs';
import { getHub } from '../data/client';
import { apiOf } from '../data/api';
import { awaitAnswer } from './community';
import { asPerson, me, owns } from './me';
import { hashOf, openPull } from './pulls';
import { commit } from './repos';
import { findRepo, pathOf } from './state';
import type { Id } from '@/contracts/common';
import type { RepoInfo } from '../data/api';
import type { HubCommitted, RepoType } from '@/contracts/hub';
import type { CommitInput } from './repos';
import type { Person } from './types';

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Said by the Hub to whoever may not commit there. */
export const notYours = (id: string, type: RepoType): string =>
  `403 Forbidden: Forbidden: pass \`create_pr=1\` as a query parameter to create a Pull Request.\nCannot access content at: https://huggingface.co/api/${type}s/${id}/commit/main.\nMake sure your token has the correct permissions.`;

export async function uploadFolder(input: {
  repoId: string;
  type: RepoType;
  volume: string;
  dir: string;
  message: string;
  artifactId?: Id;
  sizes?: Record<string, number>;
  branch?: string;
  createPr?: boolean;
  body?: string;
  remove?: string[];
  as?: ReturnType<typeof me>;
}): Promise<HubCommitted> {
  const account = input.as === undefined ? me() : input.as;
  const repo = findRepo(input.type, input.repoId);
  if (!input.createPr && !(repo && owns(repo.owner, account)))
    return fail(
      repo || (await getHub<RepoInfo>(apiOf(input.type, input.repoId))).data
        ? notYours(repo?.id ?? input.repoId, input.type)
        : `404 Client Error: Not Found for url: https://huggingface.co/api/${input.type}s/${input.repoId}/preupload/main`
    );
  const dir = normalizePath(input.dir);
  const stat = await vfs.stat(input.volume, dir);
  if (!stat && !input.remove?.length) return fail(`Provided path: '${input.dir}' is not a directory`);
  const found = !stat
    ? []
    : stat.type === 'file'
      ? [stat]
      : (await vfs.tree(input.volume, dir)).filter(({ type }) => type === 'file');
  const add = found
    .map((file) => {
      const path =
        stat?.type === 'file' ? basename(file.path) : file.path.slice(dir === '/' ? 1 : dir.length + 1);
      return { path, from: { volume: input.volume, path: file.path }, size: input.sizes?.[path] };
    })
    .filter(({ path }) => !/^(\.git|\.cache)\//.test(path));
  return send({
    ...input,
    title: input.message,
    add,
    author: asPerson(account)
  });
}

/** Commits it, or opens a pull request with it. */
export async function send(
  input: Pick<CommitInput, 'title' | 'body' | 'add' | 'remove' | 'sha' | 'branch' | 'artifactId'> & {
    repoId: string;
    type: RepoType;
    author: Person;
    createPr?: boolean;
  }
): Promise<HubCommitted> {
  const { repoId, type, createPr, ...change } = input;
  const page = `https://huggingface.co${pathOf(type, findRepo(type, repoId)?.id ?? repoId)}`;
  if (createPr) {
    const opened = await openPull({ ...change, add: change.add ?? [], repoId, type });
    if (!opened.ok) return opened;
    const { num } = opened.thread;
    awaitAnswer(opened.thread.id);
    const head = findRepo(type, repoId)?.branches?.[`refs/pr/${num}`]?.head;
    return {
      ok: true,
      commit: `${page}/commit/${head ?? hashOf(opened.thread)}`,
      pull: `${page}/discussions/${num}`
    };
  }
  const repo = findRepo(type, repoId);
  if (!repo) return fail('404 Client Error: Repository Not Found');
  const done = await commit(repo.key, change);
  return done.ok ? { ok: true, commit: `${page}/commit/${done.sha}` } : done;
}
