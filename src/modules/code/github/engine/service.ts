import { findRepo, fullNameOf } from './state';
import { onPushed } from './commits';
import { verifyToken } from './tokens';
import type { GitHubService } from '@/contracts/runtime';

/** What `git`, `gh` and `pip install git+https://…` on the simulated machines ask GitHub. */
export const githubService: GitHubService = {
  verifyToken,
  repo: (fullName) => {
    const repo = findRepo(fullName);
    return repo && !repo.removal
      ? {
          fullName: fullNameOf(repo),
          volume: repo.volume,
          defaultBranch: repo.defaultBranch,
          private: repo.private
        }
      : null;
  },
  pushed: (push) => void onPushed(push)
};
