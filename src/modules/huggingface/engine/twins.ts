import { pendingTasks } from '@/kernel/scheduler';
import { vfs } from '@/kernel/vfs';
import { bytes } from '@/ui/format';
import { liveRepos, repos } from './state';
import type { RepoFile, RepoKey, RepoRecord } from './types';

/** What the site finds when it compares the big files of a contested repo with the owner's others. Worked out again after a start. */
const found = new Map<RepoKey, string>();

async function same(a: RepoRecord, one: RepoFile, b: RepoRecord, other: RepoFile): Promise<boolean> {
  const [left, right] = await Promise.all([
    vfs.read(a.volume, `/${one.path}`),
    vfs.read(b.volume, `/${other.path}`)
  ]);
  return left.length === right.length && left.every((byte, i) => byte === right[i]);
}

export async function compareFiles(key: RepoKey): Promise<void> {
  const repo = repos.get().byKey[key];
  if (!repo) return;
  const others = liveRepos().filter((other) => other.by === 'player' && other.key !== key);
  const lines: string[] = [];
  for (const file of repo.files.filter(({ lfs, nominal }) => lfs && !nominal).slice(0, 5)) {
    const twins = others.flatMap((other) =>
      other.files
        .filter(({ size, nominal }) => size === file.size && !nominal)
        .map((copy) => ({ other, copy }))
    );
    const checks = await Promise.all(
      twins.map(async ({ other, copy }) => ((await same(repo, file, other, copy)) ? other.id : ''))
    ).catch(() => []);
    const equal = [...new Set(checks.filter(Boolean))];
    lines.push(
      `${file.path} (${bytes(file.size)}): ${equal.length ? `same sha256 as in ${equal.join(', ')}` : 'in none of them'}`
    );
  }
  found.set(key, lines.join('; ') || 'no weights or other big files in it');
}
/** The comparisons for everything that is off the Hub or under a report. */
export const compareContested = (): void => {
  const contested = new Set([
    ...Object.values(repos.get().byKey).flatMap(({ key, by, disabled }) =>
      by === 'player' && disabled ? key : []
    ),
    ...pendingTasks('huggingface.review').map(({ payload }) => payload.key)
  ]);
  for (const key of contested) void compareFiles(key);
};
export const comparisonOf = (key: RepoKey): string | undefined => found.get(key);
