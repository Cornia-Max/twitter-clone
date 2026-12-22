import { bus } from '@/kernel/bus';
import { service, tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { vercel } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type {} from '@/contracts/events';
import type { Deployment } from '@/contracts/web';

const text = new TextDecoder();

async function inflate(data: Uint8Array): Promise<string> {
  const stream = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream('deflate'));
  return text.decode(await new Response(stream).arrayBuffer());
}

export interface Head {
  sha: string;
  /** First line of the commit message. Missing when the commit lies in a pack. */
  message?: string;
}

/** The newest commit of a branch, read from the repository's own .git folder. */
export async function headOf(volume: string, branch: string): Promise<Head | null> {
  const loose = await vfs.readText(volume, `/.git/refs/heads/${branch}`).catch(() => '');
  const packed = loose
    ? ''
    : await vfs.readText(volume, '/.git/packed-refs').then(
        (refs) =>
          refs
            .split('\n')
            .find((line) => line.endsWith(` refs/heads/${branch}`))
            ?.split(' ')[0] ?? '',
        () => ''
      );
  const sha = (loose || packed).trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) return null;
  const message = await vfs
    .read(volume, `/.git/objects/${sha.slice(0, 2)}/${sha.slice(2)}`)
    .then(inflate)
    .then(
      (commit) => commit.slice(commit.indexOf('\n\n') + 2).split('\n')[0],
      () => undefined
    );
  return { sha, message };
}

const watched = new Map<Id, Unsubscribe>();
const timers = new Map<Id, ReturnType<typeof setTimeout>>();

/** Deploys what was pushed, once. */
async function check(projectId: Id): Promise<void> {
  const link = vercel.get().repos[projectId];
  if (!link || !service('web').project(projectId)) return;
  const head = await headOf(link.volume, link.branch);
  if (!head || head.sha === link.head) return;
  vercel.set((s) => void (s.repos[projectId].head = head.sha));
  await service('web').deploy(projectId, head.message ?? `Update ${link.branch}`, {
    commit: head.sha,
    branch: link.branch
  });
}

/** A push to any other branch becomes a preview with an address of its own. */
export const watchBranches = (): Unsubscribe =>
  bus.on('github.pushed', ({ fullName, branch, isDefault, sha, commits }) => {
    if (isDefault) return;
    for (const [projectId, link] of Object.entries(vercel.get().repos)) {
      if (link.fullName !== fullName || branch === link.branch) continue;
      launch(
        (async () => {
          const files = await service('github').filesAt(fullName, sha);
          await service('web').deploy(projectId, commits[0]?.message.split('\n')[0] ?? `Update ${branch}`, {
            target: 'preview',
            commit: sha,
            branch,
            files
          });
        })()
      );
    }
  });

/** Listens to the repositories of all linked projects. A push writes many files, so it waits for the last one. */
export function watchRepos(): void {
  const { repos } = vercel.get();
  for (const [id, stop] of watched)
    if (!repos[id]) {
      stop();
      watched.delete(id);
    }
  for (const [id, { volume }] of Object.entries(repos))
    if (!watched.has(id)) {
      watched.set(
        id,
        vfs.watch(volume, () => {
          clearTimeout(timers.get(id));
          timers.set(
            id,
            setTimeout(() => void check(id).catch(() => undefined), 1500)
          );
        })
      );
      void check(id).catch(() => undefined);
    }
}

export async function linkRepo(projectId: Id, fullName: string): Promise<string | null> {
  const repo = tryService('github')?.repo(fullName);
  if (!repo) return `${fullName} was not found on your GitHub account.`;
  const head = await headOf(repo.volume, repo.defaultBranch);
  vercel.set((s) => {
    s.repos[projectId] = {
      fullName: repo.fullName,
      branch: repo.defaultBranch,
      volume: repo.volume,
      head: head?.sha
    };
  });
  watchRepos();
  return null;
}

export function unlinkRepo(projectId: Id): void {
  vercel.set((s) => void delete s.repos[projectId]);
  watchRepos();
}

/** Production deployment of what the project's code looks like now, with the commit when there is one. */
export async function deployNow(projectId: Id, message = 'Initial commit'): Promise<Deployment> {
  const link = vercel.get().repos[projectId];
  const head = link && (await headOf(link.volume, link.branch));
  if (link && head) vercel.set((s) => void (s.repos[projectId].head = head.sha));
  return service('web').deploy(projectId, head?.message ?? message, {
    ...(link && { branch: link.branch }),
    ...(head && { commit: head.sha })
  });
}

/** Runs a deployment in the background and says so when it could not even start. */
export const launch = (work: Promise<unknown>): void =>
  void work.catch((error: unknown) => toast(error instanceof Error ? error.message : 'Deployment failed'));
