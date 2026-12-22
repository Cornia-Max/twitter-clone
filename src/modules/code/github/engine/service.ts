import { witnessed } from '@/world/hands';
import { gitStore } from '../../git/store';
import { findRepo, fullNameOf } from './state';
import { commitFiles, onPushed } from './commits';
import { myRepos, rightsIn } from './repos';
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
  mayUse: (login, fullName) => {
    const repo = findRepo(fullName);
    const role = repo && rightsIn(repo, login);
    return role === 'admin' ? 'write' : (role ?? null);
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
