import { witnessed } from '@/world/hands';
import { historyOf } from '../../git/history';
import { gitStore } from '../../git/store';
import { allRepos, findRepo, fullNameOf } from './state';
import { commitFiles, onPushed } from './commits';
import { heldBack, refusal } from './protection';
import { lockedFor } from './held';
import { createRepo, myRepos, rightsIn } from './repos';
import { verifyToken } from './tokens';
import type { GitHubService } from '@/contracts/runtime';
import type { RepoRecord } from './types';

const facts = (repo: RepoRecord): NonNullable<ReturnType<GitHubService['repo']>> => ({
  fullName: fullNameOf(repo),
  volume: repo.volume,
  defaultBranch: repo.defaultBranch,
  private: repo.private
});

/** What `git`, `gh` and `pip install git+https://…` on the simulated machines ask GitHub. */
export const githubService: GitHubService = {
  verifyToken,
  repo: (fullName) => {
    const repo = findRepo(fullName);
    return repo && !repo.removal ? facts(repo) : null;
  },
  mine: () =>
    myRepos()
      .filter(({ removal }) => !removal)
      .map((repo) => ({ ...facts(repo), pushedAt: repo.pushedAt })),
  filesAt: async (fullName, sha) => {
    const repo = findRepo(fullName);
    if (!repo || repo.removal) return new Map();
    const store = gitStore(repo.volume);
    const files = [...(await store.filesOf(sha))];
    return new Map(
      await Promise.all(files.map(async ([path, entry]) => [path, await store.blob(entry.sha)] as const))
    );
  },
  commit: async ({ fullName, ...input }) => {
    const repo = findRepo(fullName);
    return repo && !repo.removal
      ? commitFiles(repo.key, input)
      : { ok: false, error: `${fullName} is not one of your repositories.` };
  },
  create: async (input) => {
    const made = await createRepo(input);
    return made.ok ? { ok: true, fullName: fullNameOf(made.repo) } : made;
  },
  locked: lockedFor,
  mayUse: (login, fullName) => {
    const repo = findRepo(fullName);
    const role = repo && rightsIn(repo, login);
    return role === 'admin' ? 'write' : (role ?? null);
  },
  refusesPush: async ({ fullName, branch, commits }) => {
    const repo = findRepo(fullName);
    const held = repo
      ? await heldBack(
          repo,
          commits.map(({ sha }) => sha)
        )
      : [];
    return repo && held.length ? refusal(fullNameOf(repo), branch, held) : null;
  },
  opens: (token) => {
    const login = verifyToken(token)?.login.toLowerCase();
    return login
      ? allRepos()
          .filter(({ owner, removal }) => owner.toLowerCase() === login && !removal)
          .map(facts)
      : [];
  },
  showsMail: async (email) => {
    const wanted = email.toLowerCase();
    for (const repo of myRepos().filter(({ private: closed, removal }) => !closed && !removal)) {
      const store = gitStore(repo.volume);
      const tip = await store.ref(`refs/heads/${repo.defaultBranch}`);
      const commits = tip ? await historyOf(store, tip, { limit: 200 }) : [];
      if (
        commits.some(({ author, committer }) =>
          [author, committer].some((p) => p.email.toLowerCase() === wanted)
        )
      )
        return fullNameOf(repo);
    }
    return null;
  },
  pushed: ({ from, ...push }) => {
    const { fullName, branch, commits } = push;
    if (from)
      witnessed(
        from,
        `pushed ${commits.length === 1 ? 'a commit' : `${commits.length} commits`} to the branch ${branch} of ${fullName} on GitHub: ${commits.map(({ sha, message }) => `"${message.split('\n')[0]}" (${sha.slice(0, 7)})`).join(', ')}`
      );
    void onPushed(push);
  }
};
