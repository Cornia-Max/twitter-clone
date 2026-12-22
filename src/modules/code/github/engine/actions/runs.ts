import { createSlice } from '@/kernel/slice';
import type { Ms } from '@/contracts/common';
import type { RepoKey } from '../types';

export type Conclusion = 'success' | 'failure' | 'cancelled' | 'skipped';
export interface RunStep {
  name: string;
  status: 'queued' | 'running' | Conclusion;
  startedAt?: Ms;
  endedAt?: Ms;
  log: string;
}
export interface RunJob {
  id: string;
  name: string;
  status: 'queued' | 'running' | Conclusion;
  startedAt?: Ms;
  endedAt?: Ms;
  steps: RunStep[];
}
export interface Run {
  id: string;
  repo: RepoKey;
  /** Number of the run within its workflow. */
  number: number;
  workflow: string;
  path: string;
  title: string;
  event: 'push' | 'pull_request' | 'workflow_dispatch';
  branch: string;
  sha: string;
  at: Ms;
  endedAt?: Ms;
  status: 'queued' | 'running' | Conclusion;
  /** Why the file could not be run at all. */
  error?: string;
  jobs: RunJob[];
}

const LOG = 40_000;
export const runs = createSlice('github_runs', () => ({ list: [] as Run[] }), {
  // A run only lives as long as the page: what was still going when it was closed did not finish.
  compact: (s) => ({
    list: s.list.slice(0, 60).map((run, i) =>
      i < 25
        ? run
        : {
            ...run,
            jobs: run.jobs.map((job) => ({
              ...job,
              steps: job.steps.map((step) => ({ ...step, log: step.log.slice(-2000) }))
            }))
          }
    )
  })
});
export const isDone = ({ status }: Pick<Run, 'status'>): boolean =>
  status !== 'queued' && status !== 'running';
export const runsOf = (repo: RepoKey, list = runs.get().list): Run[] =>
  list.filter((run) => run.repo === repo);
/** The newest run of each workflow on a commit: what a pull request calls its checks. */
export const checksOf = (repo: RepoKey, sha: string, list = runs.get().list): Run[] => {
  const seen = new Set<string>();
  return runsOf(repo, list).filter((run) => run.sha === sha && !seen.has(run.path) && seen.add(run.path));
};

export const patchRun = (id: string, change: (run: Run) => void): void =>
  runs.set((s) => {
    const run = s.list.find((one) => one.id === id);
    if (run) change(run);
  });
export const appendLog = (id: string, job: number, step: number, text: string): void =>
  patchRun(id, (run) => {
    const target = run.jobs[job]?.steps[step];
    if (target) target.log = (target.log + text).slice(-LOG);
  });
