import { clock, DAY } from '@/kernel/clock';
import { historyOf } from '../../git/history';
import { gitStore, isBinary, textOf } from '../../git/store';
import { licenseOf } from '../data/templates';
import { codeLanguageOf } from '../data/languages';
import { bytes, compact } from '@/ui/format';
import { branchTip } from './commits';
import { gained, totalAt } from './growth';
import { fullNameOf, threadsOf } from './state';
import type { RepoRecord } from './types';

const README = /^readme(\.(md|markdown|rst|txt))?$/i;
export const readmeIn = (paths: Iterable<string>, dir = ''): string | undefined => {
  const prefix = dir ? `${dir}/` : '';
  const found = [...paths].filter((p) => p.startsWith(prefix) && README.test(p.slice(prefix.length)));
  return found.find((path) => /\.md$/i.test(path)) ?? found[0];
};

/** What somebody would open first: entry points, then larger sources; no lock files and no generated code. */
function interesting(path: string): number {
  if (/(^|\/)(node_modules|dist|build|vendor)\/|lock(file)?\b|\.min\.|\.(svg|csv|map)$/.test(path)) return -1;
  const depth = path.split('/').length;
  const entry =
    /(^|\/)(main|index|app|train|model|server|cli|setup|pyproject|package|Cargo|Dockerfile)\b/i.test(path);
  return (
    (codeLanguageOf(path) ? 4 : 1) + (entry ? 3 : 0) + (/test|\.github\//.test(path) ? -1 : 0) - depth * 0.5
  );
}

/** Everything a visitor can see of a repository, as data for Claude, with real excerpts of its code. */
export async function dossier(repo: RepoRecord, budget = 14_000): Promise<string> {
  const store = gitStore(repo.volume);
  const tip = await branchTip(repo);
  const files = await store.filesOf(tip);
  const now = clock.now();
  const read = async (path: string): Promise<string | null> => {
    const data = await store.blob(files.get(path)?.sha ?? '');
    return isBinary(data) ? null : textOf(data);
  };
  const readme = readmeIn(files.keys());
  const license = [...files.keys()].find((path) => /^(licen[cs]e|copying)(\.\w+)?$/i.test(path));
  const licensed = license ? licenseOf((await read(license)) ?? '')?.name : undefined;
  const commits = tip ? await historyOf(store, tip, { limit: 12 }) : [];
  const parts: string[] = [
    `<repository>`,
    `${fullNameOf(repo)}, ${repo.private ? 'private' : 'public'}${repo.parent ? `, forked from ${repo.parent}` : ''}, created ${Math.max(0, Math.round((now - repo.createdAt) / DAY))} days ago`,
    `About: ${repo.description || '(empty)'}${repo.topics.length ? `; topics: ${repo.topics.join(', ')}` : ''}`,
    `${compact(totalAt(repo.growth, 'stars', now))} stars, ${compact(totalAt(repo.growth, 'forks', now))} forks, ${gained(repo.growth, 'views', now - 14 * DAY, now)} visits in two weeks`,
    `Licence: ${licensed ?? (license ? 'custom' : 'none, so nobody may legally reuse it')}`,
    `Releases: ${
      repo.releases
        .filter((r) => !r.draft)
        .map((r) => r.tag)
        .join(', ') || 'none'
    }`,
    `</repository>`,
    `<commits newest="first">\n${commits.map((c) => `${c.sha.slice(0, 7)} ${c.message.split('\n')[0].slice(0, 100)} (${c.author.name})`).join('\n')}\n</commits>`
  ];
  const listed = [...files.keys()];
  parts.push(
    `<files count="${files.size}">\n${listed.slice(0, 160).join('\n')}${listed.length > 160 ? '\n…' : ''}\n</files>`
  );
  const open = threadsOf(repo.key).slice(0, 25);
  if (open.length)
    parts.push(
      `<issues_and_pull_requests>\n${open.map((t) => `#${t.num} ${t.kind === 'pull' ? 'PR' : 'issue'} (${t.state}) ${t.title}`).join('\n')}\n</issues_and_pull_requests>`
    );
  let left = budget;
  const show = async (path: string, most: number): Promise<void> => {
    const text = await read(path);
    if (text === null || left < 200) return;
    const cut = text.slice(0, Math.min(most, left));
    left -= cut.length;
    parts.push(
      `<file path="${path}" size="${bytes(text.length)}">\n${cut}${cut.length < text.length ? '\n[cut here]' : ''}\n</file>`
    );
  };
  if (readme) await show(readme, 5000);
  const ranked = listed
    .filter((path) => path !== readme && path !== license && interesting(path) > 0)
    .sort((a, b) => interesting(b) - interesting(a));
  for (const path of ranked.slice(0, 10)) await show(path, 3500);
  return parts.join('\n');
}
