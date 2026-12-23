import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { getActor } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { ancestorsOf, historyOf } from '../../git/history';
import { gitStore } from '../../git/store';
import { adoptFiles, commitTree, inTurn, publishFiles, withChanges } from '../../git/write';
import { asPerson, isMyEmail, me, noreply, signature } from './account';
import { personOf } from './people';
import { heldBack, raise, resolveAlert, scans, secretsIn } from './protection';
import { findRepo, fullNameOf, github, patchRepo, patchThread, tell, threads, threadsOf } from './state';
import { addEvent, closeMentioned } from './threads';
import { deleteToken, findToken } from './tokens';
import { startPublic } from './repos';
import type { Commit, GitStore, Person as GitPerson } from '../../git/store';
import type { FileInput } from '../../git/write';
import type { Held } from './protection';
import type { Outcome, Person, RepoKey, RepoRecord } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Commits arrived on a branch of one of the player's repositories, however they were made. */
    'github.pushed': {
      fullName: string;
      volume: string;
      branch: string;
      isDefault: boolean;
      sha: string;
      commits: { sha: string; message: string; at: number }[];
    };
    /** A working credential went into public code. Anybody can have copied it. */
    'github.secret': { fullName: string; issuer: string; path: string; secret: string; at: number };
  }
}

export const branchTip = (repo: RepoRecord, branch = repo.defaultBranch): Promise<string | null> =>
  gitStore(repo.volume).ref(`refs/heads/${branch}`);

/** Files that got into the volume without git (an upload from another app) become the first commit. */
export const ensureHistory = (repo: RepoRecord): Promise<string | null> =>
  inTurn(repo.volume, () =>
    adoptFiles(repo.volume, repo.defaultBranch, {
      name: repo.owner,
      email: noreply(repo.owner),
      at: Math.floor(clock.now() / 1000),
      zone: '+0000'
    })
  );

export const branchProblem = (name: string): string | null =>
  !name.trim()
    ? 'Branch name must not be blank'
    : /[\s~^:?*[\\]|\.\.|@\{|^[-/.]|[/.]$|\.lock$|\/\//.test(name)
      ? 'Sorry, branch name is invalid'
      : null;

/** A commit made on the website, on an existing branch or on a new one that starts at `from`. */
export async function commitFiles(
  key: RepoKey,
  input: {
    branch: string;
    /** Where a new branch starts. */
    from?: string;
    files: FileInput[];
    message: string;
    /** The tip the page was showing. When somebody pushed in between, nothing is overwritten. */
    expected?: string | null;
    author?: GitPerson;
    /** The account it was made with, when that is not the player's. */
    by?: Person;
    at?: number;
  }
): Promise<Outcome<{ sha: string }> & { held?: Held[] }> {
  const repo = github.get().repos[key];
  const account = me();
  if (!repo) return { ok: false, error: 'This repository does not exist.' };
  if (repo.archived) return { ok: false, error: 'This repository was archived. It is read-only.' };
  const author = input.author ?? (account && signature(account, input.at));
  if (!author) return { ok: false, error: 'You need to be signed in.' };
  const { branch } = input;
  const problem = branchProblem(branch);
  if (problem) return { ok: false, error: problem };
  const store = gitStore(repo.volume);
  await ensureHistory(repo);
  const done = await inTurn(
    repo.volume,
    async (): Promise<Outcome<{ sha: string; first: boolean }> & { held?: Held[] }> => {
      const tip = await store.ref(`refs/heads/${branch}`);
      if (input.from && tip) return { ok: false, error: `A branch named ${branch} already exists.` };
      if (input.expected !== undefined && !input.from && tip !== input.expected)
        return {
          ok: false,
          error: `${branch} has moved since you started editing. Copy your changes, reload the file and try again.`
        };
      const parent = tip ?? (input.from ? await store.ref(`refs/heads/${input.from}`) : null);
      const before = await store.filesOf(parent);
      const files = await withChanges(store, before, input.files);
      const sha = await commitTree(store, {
        files,
        parents: parent ? [parent] : [],
        author,
        message: input.message.trim() || 'Update files'
      });
      if (parent && (await store.commit(sha)).tree === (await store.commit(parent)).tree)
        return { ok: false, error: 'There are no changes to commit.' };
      const held = await heldBack(repo, [sha]);
      if (held.length)
        return {
          ok: false,
          error: `Secret scanning found a ${held[0].type} secret on line ${held[0].line} of ${held[0].path}.`,
          held
        };
      await store.setRef(`refs/heads/${branch}`, sha);
      const first = !parent;
      if (first) await vfs.write(repo.volume, '/.git/HEAD', `ref: refs/heads/${branch}\n`);
      if (first || branch === repo.defaultBranch) await publishFiles(repo.volume, sha);
      return { ok: true, sha, first };
    }
  );
  if (!done.ok) return done;
  if (done.first && branch !== repo.defaultBranch) patchRepo(key, (r) => void (r.defaultBranch = branch));
  await arrived(key, branch, [await store.commit(done.sha)], input.at, input.by);
  return { ok: true, sha: done.sha };
}

/** Everything that follows from new commits on a branch, whoever put them there. */
export async function arrived(
  key: RepoKey,
  branch: string,
  commits: Commit[],
  at = clock.now(),
  by = asPerson()
): Promise<void> {
  const repo = github.get().repos[key];
  const tip = commits[0];
  if (!repo || !tip) return;
  const isDefault = branch === repo.defaultBranch;
  patchRepo(key, (r) => {
    r.pushedAt = Math.max(r.pushedAt, at);
    r.pushes[branch] = at;
  });
  for (const pull of threadsOf(key))
    if (pull.pull?.head === branch && !pull.pull.fork && pull.state === 'open' && pull.pull.sha !== tip.sha) {
      const sha = tip.sha;
      for (const commit of [...commits].reverse())
        addEvent(pull.id, { kind: 'pushed', author: by, sha: commit.sha, text: commit.message, at });
      patchThread(pull.id, (t) => void (t.pull && (t.pull.sha = sha)));
    }
  if (isDefault && repo.accountId)
    for (const commit of commits) closeMentioned(key, commit.message, by, commit.sha, at);
  if (!repo.accountId) return;
  if (!repo.private) {
    await scan(repo, commits, at);
    if (isDefault) {
      if (repo.publicSince) bus.emit('github.published', { key, first: false });
      else startPublic(key, true);
    }
  }
  bus.emit('github.pushed', {
    fullName: fullNameOf(repo),
    volume: repo.volume,
    branch,
    isDefault,
    sha: tip.sha,
    commits: commits.map((c) => ({ sha: c.sha, message: c.message.trim(), at: c.committer.at * 1000 }))
  });
}

/** Secret scanning: GitHub revokes its own tokens at once and warns about the others. */
async function scan(repo: RepoRecord, commits: { sha: string }[], at: number): Promise<void> {
  const fullName = fullNameOf(repo);
  const watched = scans(repo);
  for (const find of await secretsIn(
    repo,
    commits.slice(0, 200).map(({ sha }) => sha)
  )) {
    const { secret, issuer, path, sha, type } = find;
    const own = findToken(secret);
    if (own) {
      deleteToken(own.id);
      tell({
        title: `Your personal access token "${own.note}" was found in ${path} and has been revoked`,
        repo: fullName,
        path: `/${fullName}/commit/${sha}`,
        kind: 'alert',
        reason: 'security alert',
        at
      });
      deliverEmail({
        from: { name: 'GitHub', email: 'noreply@github.com' },
        brand: 'github',
        subject: '[GitHub] Your personal access token has been revoked',
        text: `Hi @${repo.owner},\n\nWe noticed that a valid personal access token of yours, "${own.note}", was committed to a public repository:\n\nhttps://github.com/${fullName}/commit/${sha}\n\nWe have revoked it to protect your account. You can make a new one at https://github.com/settings/tokens.\n\nThanks,\nThe GitHub Team`,
        category: 'updates',
        important: true,
        at
      });
      const alert = raise(repo, find, at);
      if (alert) resolveAlert(repo, alert.num, 'revoked');
      continue;
    }
    // Whoever reads every new commit reads this one, whether GitHub knows such keys or not.
    bus.emit('github.secret', { fullName, issuer, path, secret, at });
    const alert = watched && type ? raise(repo, find, at) : null;
    if (alert?.state !== 'open') continue;
    const link = `/${fullName}/security/secret-scanning/${alert.num}`;
    tell({
      title: `${alert.type} exposed in ${path}`,
      repo: fullName,
      path: link,
      kind: 'alert',
      reason: 'security alert',
      at
    });
    deliverEmail({
      from: { name: 'GitHub', email: 'noreply@github.com' },
      brand: 'github',
      subject: `[${fullName}] Possible valid secrets detected`,
      text: `Hi @${repo.owner},\n\nSecret scanning detected a secret in ${fullName}:\n\n${alert.type}\n${path}, line ${alert.line}, commit ${sha.slice(0, 7)}\n\nAnyone with read access can view it. Rotate the secret with its provider: removing the file does not remove it from the history.\n\nReview the alert: https://github.com${link}\n\nThanks,\nThe GitHub Team`,
      category: 'updates',
      important: true,
      at
    });
  }
}

/** A private repository goes public with everything it ever contained. */
export async function scanHistory(key: RepoKey): Promise<void> {
  const repo = github.get().repos[key];
  if (!repo || repo.private || !repo.accountId) return;
  const store = gitStore(repo.volume);
  const shas = new Set<string>();
  for (const { sha } of await store.branches())
    for (const commit of await historyOf(store, sha, { limit: 200 })) shas.add(commit.sha);
  await scan(
    repo,
    [...shas].map((sha) => ({ sha })),
    clock.now()
  );
}

export async function createBranch(key: RepoKey, name: string, from: string): Promise<Outcome> {
  const repo = github.get().repos[key];
  const problem = branchProblem(name);
  if (!repo || problem) return { ok: false, error: problem ?? 'This repository does not exist.' };
  const store = gitStore(repo.volume);
  return inTurn(repo.volume, async () => {
    if (await store.ref(`refs/heads/${name}`))
      return { ok: false, error: `A branch named ${name} already exists.` };
    const sha = await store.resolve(from);
    if (!sha) return { ok: false, error: 'Repository is empty.' };
    await store.setRef(`refs/heads/${name}`, sha);
    return { ok: true };
  });
}

export async function deleteBranch(key: RepoKey, name: string): Promise<Outcome> {
  const repo = github.get().repos[key];
  if (!repo || repo.defaultBranch === name)
    return { ok: false, error: 'The default branch cannot be deleted.' };
  await inTurn(repo.volume, () => gitStore(repo.volume).removeRef(`refs/heads/${name}`));
  patchRepo(key, (r) => void delete r.pushes[name]);
  for (const pull of threadsOf(key))
    if (pull.pull?.head === name && !pull.pull.fork) {
      addEvent(pull.id, { kind: 'branch_deleted', author: asPerson(), text: name });
      if (pull.state === 'open')
        patchThread(pull.id, (t) => {
          t.state = 'closed';
          t.closedAt = clock.now();
        });
    }
  return { ok: true };
}

export async function renameBranch(key: RepoKey, from: string, to: string): Promise<Outcome> {
  const made = await createBranch(key, to, from);
  const repo = github.get().repos[key];
  if (!made.ok || !repo) return made;
  const isDefault = repo.defaultBranch === from;
  await inTurn(repo.volume, async () => {
    await gitStore(repo.volume).removeRef(`refs/heads/${from}`);
    if (isDefault) await vfs.write(repo.volume, '/.git/HEAD', `ref: refs/heads/${to}\n`);
  });
  patchRepo(key, (r) => {
    if (r.pushes[from]) r.pushes[to] = r.pushes[from];
    delete r.pushes[from];
    if (isDefault) r.defaultBranch = to;
  });
  threads.set((s) => {
    for (const { pull, repo: owner, state } of Object.values(s.byId))
      if (pull && owner === key && state === 'open') {
        if (pull.base === from) pull.base = to;
        if (pull.head === from && !pull.fork) pull.head = to;
      }
  });
  return { ok: true };
}

export async function setDefaultBranch(key: RepoKey, name: string): Promise<Outcome> {
  const repo = github.get().repos[key];
  const sha = repo && (await branchTip(repo, name));
  if (!repo || !sha) return { ok: false, error: `There is no branch named ${name}.` };
  await inTurn(repo.volume, async () => {
    await vfs.write(repo.volume, '/.git/HEAD', `ref: refs/heads/${name}\n`);
    await publishFiles(repo.volume, sha);
  });
  patchRepo(key, (r) => void (r.defaultBranch = name));
  return { ok: true };
}

/** The runtime calls this after `git push`. Files and refs are already in place. */
export async function onPushed(push: {
  fullName: string;
  branch: string;
  commits: { sha: string }[];
  /** The account that did it. Left out: the player's. */
  by?: string;
}): Promise<void> {
  const repo = findRepo(push.fullName);
  if (!repo) return;
  const store = gitStore(repo.volume);
  const commits = await Promise.all(push.commits.map(({ sha }) => store.commit(sha)));
  const branches = await store.branches();
  if (branches.length === 1 && branches[0].name !== repo.defaultBranch)
    patchRepo(repo.key, (r) => void (r.defaultBranch = branches[0].name));
  const colleague = repo.collaborators?.find(({ login }) => login === push.by);
  const actor = colleague && getActor(colleague.actorId);
  if (commits.length)
    await arrived(repo.key, push.branch, commits, undefined, actor ? personOf(actor) : undefined);
}

/** Days on which the player committed, as counted on their profile: default branches and commits under their address. */
export async function contributions(
  repos: RepoRecord[],
  since: number
): Promise<{ at: number; repo: string; sha: string }[]> {
  const out: { at: number; repo: string; sha: string }[] = [];
  for (const repo of repos) {
    const store = gitStore(repo.volume);
    const tip = await branchTip(repo);
    if (!tip || (repo.parent && !(await ownWork(store, tip)))) continue;
    for (const { author, sha } of await historyOf(store, tip, { limit: 3000 }))
      if (author.at * 1000 >= since && isMyEmail(author.email))
        out.push({ at: author.at * 1000, repo: fullNameOf(repo), sha });
  }
  return out;
}
const ownWork = async (store: GitStore, tip: string): Promise<boolean> =>
  (await historyOf(store, tip, { limit: 200 })).some(({ author }) => isMyEmail(author.email));

/** How far a branch is from another: commits only here, commits only there. */
export async function aheadBehind(
  store: GitStore,
  base: string,
  head: string
): Promise<{ ahead: number; behind: number }> {
  const [a, b] = await Promise.all([ancestorsOf(store, base), ancestorsOf(store, head)]);
  return {
    ahead: [...b].filter((sha) => !a.has(sha)).length,
    behind: [...a].filter((sha) => !b.has(sha)).length
  };
}
