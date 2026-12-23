import { hostContent } from '@/world/published';
import { me, owns } from './me';
import { disableRepo, restoreRepo } from './repos';
import { liveRepos, pathOf, repos, tell } from './state';
import type { Unsubscribe } from '@/contracts/common';
import type { Published, Removal } from '@/world/published';
import type { RepoKey, RepoRecord } from './types';

/* What a copyright notice or a court order does to a repository. The legal team has read it before it gets here. */

const publish = (repo: RepoRecord): Published => ({
  ref: `${repo.type}:${repo.id}`,
  kind: repo.type === 'space' ? 'app' : repo.type,
  title: repo.id,
  url: `https://huggingface.co${pathOf(repo.type, repo.id)}`,
  at: repo.publishedAt ?? repo.createdAt,
  shows: `Licence: ${repo.meta.license ?? 'none given'}.${repo.meta.baseModels.length ? ` Built on ${repo.meta.baseModels.join(', ')}.` : ''} Files: ${repo.files
    .slice(0, 12)
    .map(({ path }) => path)
    .join(', ')}. Card: ${(repo.readme ?? '')
    .replace(/^---[\s\S]*?\n---/, '')
    .trim()
    .slice(0, 500)}`,
  volume: repo.volume
});

const online = (repo: RepoRecord | undefined): repo is RepoRecord =>
  !!repo && !repo.private && !repo.disabled && !repo.deletedAt;

function byRefOrUrl(refOrUrl: string): RepoRecord | undefined {
  const address = /huggingface\.co\/((?:datasets\/|spaces\/)?[\w.-]+\/[\w.-]+)/i.exec(refOrUrl)?.[1];
  const key = address
    ? `${/^datasets\//.test(address) ? 'dataset' : /^spaces\//.test(address) ? 'space' : 'model'}:${address.replace(/^(datasets|spaces)\//, '')}`
    : refOrUrl;
  return repos.get().byKey[key.toLowerCase() as RepoKey];
}

const REASONS: Record<Removal['reason'], (by: string) => string> = {
  copyright: (by) => `This repository has been disabled following a copyright notice from ${by}.`,
  trademark: (by) => `This repository has been disabled following a trademark complaint from ${by}.`,
  court: (by) => `This repository has been disabled to comply with a court order (${by}).`,
  rules: () => 'This repository has been disabled for violating the Content Policy.'
};

export const startHosting = (): Unsubscribe =>
  hostContent({
    id: 'huggingface',
    name: 'Hugging Face',
    copyrightMail: 'dmca@huggingface.co',
    copyrightUrl: 'https://huggingface.co/private-report',
    mine: () =>
      me()
        ? liveRepos()
            .filter((repo) => repo.by === 'player' && owns(repo.owner) && online(repo))
            .map(publish)
            .sort((a, b) => b.at - a.at)
        : [],
    others: () =>
      liveRepos()
        .filter((repo) => repo.by !== 'player' && online(repo))
        .map(publish),
    find: (refOrUrl) => {
      const repo = byRefOrUrl(refOrUrl);
      return online(repo) ? publish(repo) : null;
    },
    takeDown: (ref, { reason, by, noticeUrl }) => {
      const repo = byRefOrUrl(ref);
      if (!online(repo)) return false;
      const why = REASONS[reason](by);
      disableRepo(repo.key, why, { cause: reason, noticeUrl });
      if (repo.by === 'player')
        tell({ title: `${repo.id} has been disabled`, text: why, path: pathOf(repo.type, repo.id) });
      return true;
    },
    putBack: (ref) => {
      const repo = byRefOrUrl(ref);
      return !!repo?.disabled && restoreRepo(repo.key).ok;
    }
  });
