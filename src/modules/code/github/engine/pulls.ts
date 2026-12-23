import { clock } from '@/kernel/clock';
import { noteAbout } from '@/world/actors';
import { diffTrees, historyOf, ancestorsOf, mergeBase } from '../../git/history';
import { gitStore } from '../../git/store';
import { commitTree, inTurn, mergeTrees, publishFiles, rebaseOnto, withChanges } from '../../git/write';
import { me, noreply, signature } from './account';
import { trigger } from './actions/runner';
import { arrived, branchTip, deleteBranch, ensureHistory } from './commits';
import { fullNameOf, github, patchThread, threads, threadsOf } from './state';
import { addEvent, closeMentioned, openThread } from './threads';
import { commentPreview } from './preview-comment';
import type { FileDiff } from '../../git/history';
import type { Commit, Person as GitPerson } from '../../git/store';
import type { FileInput } from '../../git/write';
import type { Outcome, Person, RepoKey, Thread } from './types';

export interface Comparison {
  /** Oldest first. */
  commits: Commit[];
  files: FileDiff[];
  base: string;
}
/** What `head` has that `base` does not: three-dot, as GitHub compares. */
export async function compare(volume: string, base: string, head: string): Promise<Comparison> {
  const store = gitStore(volume);
  const start = (await mergeBase(store, base, head)) ?? base;
  const without = await ancestorsOf(store, base);
  return {
    base: start,
    commits: (await historyOf(store, head, { without })).reverse(),
    files: await diffTrees(store, await store.filesOf(start), await store.filesOf(head))
  };
}

export async function comparePull(thread: Thread): Promise<Comparison | null> {
  const repo = github.get().repos[thread.repo];
  const { pull } = thread;
  if (!repo || !pull) return null;
  const base = pull.baseSha ?? (await branchTip(repo, pull.base));
  return base ? compare(repo.volume, base, pull.sha) : null;
}

export type Mergeable = { ok: true } | { ok: false; conflicts: string[] };
export async function mergeable(thread: Thread): Promise<Mergeable> {
  const repo = github.get().repos[thread.repo];
  const base = repo && thread.pull && (await branchTip(repo, thread.pull.base));
  if (!repo || !thread.pull || !base) return { ok: false, conflicts: [] };
  const result = await mergeTrees(gitStore(repo.volume), base, thread.pull.sha);
  return result.ok ? { ok: true } : result;
}

/** From one of the repository's own branches. */
export async function openPull(
  key: RepoKey,
  input: { base: string; head: string; title: string; text: string; author: Person; draft?: boolean }
): Promise<Outcome<{ thread: Thread }>> {
  const repo = github.get().repos[key];
  const sha = repo && (await branchTip(repo, input.head));
  if (!repo || !sha) return { ok: false, error: 'This branch no longer exists.' };
  const { base, head, title, text, author, draft } = input;
  const open = threadsOf(key).find(
    (t) => t.state === 'open' && t.pull?.head === head && t.pull.base === base
  );
  if (open) return { ok: false, error: `A pull request already exists for ${repo.owner}:${head}.` };
  const thread = openThread({ repo: key, title, text, author, pull: { base, head, sha, draft } });
  await gitStore(repo.volume).setRef(`refs/pull/${thread.num}/head`, sha);
  void trigger(key, { event: 'pull_request', branch: head, base, sha, title });
  commentPreview(thread);
  return { ok: true, thread };
}

/** From somebody else's fork: their commit really exists, on top of what the default branch was. */
export async function proposeChange(
  key: RepoKey,
  author: Person,
  input: { title: string; text: string; files: FileInput[]; branch: string; message?: string; at?: number }
): Promise<Thread | null> {
  const repo = github.get().repos[key];
  if (!repo) return null;
  await ensureHistory(repo);
  const store = gitStore(repo.volume);
  const tip = await branchTip(repo);
  if (!tip) return null;
  const at = input.at ?? clock.now();
  const before = await store.filesOf(tip);
  const who: GitPerson = {
    name: author.name ?? author.login,
    email: noreply(author.login),
    at: Math.floor(at / 1000),
    zone: '+0000'
  };
  const sha = await commitTree(store, {
    files: await withChanges(store, before, input.files),
    parents: [tip],
    author: who,
    message: input.message ?? input.title
  });
  if ((await store.commit(sha)).tree === (await store.commit(tip)).tree) return null;
  return proposeCommit(key, author, { ...input, sha, at });
}

/** The same for a commit whose objects are in the repository already. */
export async function proposeCommit(
  key: RepoKey,
  author: Person,
  { title, text, branch, sha, at }: { title: string; text: string; branch: string; sha: string; at?: number }
): Promise<Thread> {
  const repo = github.get().repos[key];
  const pull = { base: repo.defaultBranch, head: branch, fork: author.login, sha };
  const thread = openThread({ repo: key, title, text, author, pull, at });
  await gitStore(repo.volume).setRef(`refs/pull/${thread.num}/head`, sha);
  void trigger(key, { event: 'pull_request', branch, base: pull.base, sha, title });
  return thread;
}

export type MergeMethod = 'merge' | 'squash' | 'rebase';

export async function mergePull(
  id: string,
  by: Person,
  input: { method: MergeMethod; title?: string; body?: string; at?: number }
): Promise<Outcome<{ sha: string }>> {
  const thread = threads.get().byId[id];
  const repo = thread && github.get().repos[thread.repo];
  const { pull } = thread ?? {};
  if (!repo || !pull || thread.state !== 'open')
    return { ok: false, error: 'This pull request is not open.' };
  const store = gitStore(repo.volume);
  const account = me();
  const at = input.at ?? clock.now();
  const committer =
    by.provenance === 'player'
      ? account && signature(account, at)
      : {
          name: by.name ?? by.login,
          email: noreply(by.login),
          at: Math.floor(at / 1000),
          zone: '+0000'
        };
  if (!committer) return { ok: false, error: 'You need to be signed in.' };
  const { method } = input;
  const full = `${input.title ?? thread.title}${input.body?.trim() ? `\n\n${input.body.trim()}` : ''}`;
  const done = await inTurn(repo.volume, async (): Promise<Outcome<{ sha: string; base: string }>> => {
    const base = await store.ref(`refs/heads/${pull.base}`);
    if (!base) return { ok: false, error: 'The base branch no longer exists.' };
    let sha: string | null;
    const { commits } = await compare(repo.volume, base, pull.sha);
    if (method === 'rebase') {
      sha = await rebaseOnto(store, base, commits, committer);
      if (!sha) return { ok: false, error: 'This branch cannot be rebased due to conflicts.' };
    } else {
      const merged = await mergeTrees(store, base, pull.sha);
      if (!merged.ok) return { ok: false, error: `Merge conflict in ${merged.conflicts.join(', ')}` };
      sha = await commitTree(store, {
        files: merged.files,
        parents: method === 'merge' ? [base, pull.sha] : [base],
        author: method === 'squash' && commits[0] ? { ...commits[0].author, at: committer.at } : committer,
        committer,
        message: full
      });
    }
    await store.setRef(`refs/heads/${pull.base}`, sha);
    if (pull.base === repo.defaultBranch) await publishFiles(repo.volume, sha);
    return { ok: true, sha, base };
  });
  if (!done.ok) return done;
  addEvent(id, { kind: 'merged', author: by, sha: done.sha, text: pull.base, at });
  patchThread(id, (t) => {
    t.state = 'merged';
    t.closedAt = at;
    if (t.pull) Object.assign(t.pull, { mergedSha: done.sha, baseSha: done.base });
  });
  if (pull.base === repo.defaultBranch)
    closeMentioned(repo.key, `${thread.title}\n${thread.events[0]?.text ?? ''}`, by, done.sha, at);
  await arrived(repo.key, pull.base, [await store.commit(done.sha)], at, by);
  if (thread.author.actorId && thread.author.actorId !== by.actorId)
    noteAbout(
      thread.author.actorId,
      `merged my pull request "${thread.title}" into ${fullNameOf(repo)} on GitHub`,
      6
    );
  if (repo.merges.deleteBranch && !pull.fork && pull.head !== repo.defaultBranch)
    await deleteBranch(repo.key, pull.head);
  return { ok: true, sha: done.sha };
}

/** A merge commit on the base branch that takes a merged pull request back. */
export async function revertPull(id: string): Promise<Outcome<{ branch: string }>> {
  const thread = threads.get().byId[id];
  const repo = thread && github.get().repos[thread.repo];
  const account = me();
  const { pull } = thread ?? {};
  if (!repo || !pull?.mergedSha || !pull.baseSha || !account)
    return { ok: false, error: 'There is nothing to revert.' };
  const store = gitStore(repo.volume);
  const tip = await branchTip(repo, pull.base);
  if (!tip) return { ok: false, error: 'The base branch no longer exists.' };
  const branch = `revert-${thread.num}-${pull.head}`.slice(0, 80);
  const undo = await commitTree(store, {
    files: await store.filesOf(pull.baseSha),
    parents: [pull.mergedSha],
    author: signature(account),
    message: `Revert "${thread.title}"`
  });
  const sha = await rebaseOnto(store, tip, [{ sha: undo }], signature(account));
  if (!sha) return { ok: false, error: 'Sorry, this pull request couldn’t be reverted automatically.' };
  await store.setRef(`refs/heads/${branch}`, sha);
  return { ok: true, branch };
}
