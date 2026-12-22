import { houseOf, noticePath, NOTICES } from './houses';
import { allCases } from './state';
import type { Ms } from '@/contracts/common';
import type { TakedownCase } from '@/contracts/takedowns';

/* What everybody can read: github.com/github/dmca and lumendatabase.org. */

export interface PublicFile {
  /** '/2026/12/2026-12-22-clearmark.md' */
  path: string;
  at: Ms;
  which: 'notice' | 'counter';
  item: TakedownCase;
}

/** Notices and counter-notices GitHub has published, newest first. Two of a day and a name get a number, as there. */
export function publicFiles(cases: TakedownCase[] = allCases()): PublicFile[] {
  const files = cases.flatMap((item): PublicFile[] => {
    if (!item.publicUrl || !item.removedAt) return [];
    const { counter, counteredAt, id } = item;
    return [
      { path: item.publicUrl.slice(NOTICES.length), at: item.removedAt, which: 'notice', item },
      ...(counter && counteredAt
        ? [
            {
              path: noticePath(counteredAt, counter.name, true, id),
              at: counteredAt,
              which: 'counter' as const,
              item
            }
          ]
        : [])
    ];
  });
  return files.sort((a, b) => b.at - a.at);
}

/** A path nobody has used yet. */
export function freePath(path: string, taken: string[]): string {
  let free = path;
  for (let n = 2; taken.some((url) => url.endsWith(free)); n++) free = path.replace(/\.md$/, `-${n}.md`);
  return free;
}

/** Whether a path of github.com/github/dmca holds something of this world: '/tree/master/2026/12'. */
export function isOurs(path: string): boolean {
  const inside = path.replace(/^\/github\/dmca(?:\/(?:tree|blob)\/(?:master|HEAD)(?=\/|$))?/, '');
  if (inside === '' || inside === '/') return true;
  return publicFiles().some((file) => file.path === inside || file.path.startsWith(`${inside}/`));
}

/** What Lumen has a copy of, newest first. */
export const onLumen = (cases: TakedownCase[] = allCases()): TakedownCase[] =>
  cases.filter(({ lumenId }) => lumenId).sort((a, b) => (b.removedAt ?? 0) - (a.removedAt ?? 0));

/** 'DMCA (Copyright) Complaint to GitHub, Inc.' the way Lumen names them. */
export const lumenTitle = (item: TakedownCase): string =>
  `${item.kind === 'trademark' ? 'Trademark Complaint' : 'DMCA (Copyright) Complaint'} to ${houseOf(item.platform)?.name ?? 'an Online Service'}`;

/** Lumen shows how many addresses there are and only the host of each, unless somebody asks for the full notice. */
export const lumenCount = (urls: string[]): [host: string, count: number][] => {
  const counts = new Map<string, number>();
  for (const url of urls) {
    const host = /^https?:\/\/([^/]+)/i.exec(url)?.[1].replace(/^www\./, '') ?? url;
    counts.set(host, (counts.get(host) ?? 0) + 1);
  }
  return [...counts];
};
