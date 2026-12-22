import { findRepo, fullNameOf } from './state';
import { commitFiles, onPushed } from './commits';
import { myRepos } from './repos';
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
  commit: async ({ fullName, ...input }) => {
    const repo = findRepo(fullName);
    return repo && !repo.removal
      ? commitFiles(repo.key, input)
      : { ok: false, error: `${fullName} is not one of your repositories.` };
  },
  pushed: (push) => void onPushed(push)
};
