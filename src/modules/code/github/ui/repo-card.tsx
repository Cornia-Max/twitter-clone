import { compact } from './count';
import { languageColor, languageShares } from '../data/languages';
import { loadRepo, loadTree, viewApi, viewOwn, withSizes } from '../data/source';
import { getApi } from '../data/client';
import { findRepo } from '../engine/state';
import { A } from './context';
import { Icon } from './icon';
import { Pill, When } from './kit';
import { StarButton } from './repo/title';
import { useAsync } from './use';
import type { ApiRepo } from '../data/api';
import type { RepoView } from '../data/source';
import type { RepoRecord } from '../engine/types';

export interface RepoRow {
  view: RepoView;
  language?: string | null;
}
export const rowOfApiRepo = (repo: ApiRepo): RepoRow => ({ view: viewApi(repo), language: repo.language });
export const rowOfOwn = (repo: RepoRecord): RepoRow => ({ view: viewOwn(repo) });

/** Repositories by name, whether they are of this world or real. Unknown ones are left out. */
export async function rowsByName(names: string[]): Promise<RepoRow[]> {
  const rows = await Promise.all(
    names.map(async (name) => {
      const own = findRepo(name);
      if (own) return rowOfOwn(own);
      const { data } = await getApi<ApiRepo>(`/repos/${name}`);
      if (data) return rowOfApiRepo(data);
      // The hourly allowance is used up: what is known about it without asking GitHub.
      const known = await loadRepo(name);
      return known.state === 'ok' ? { view: known.data } : null;
    })
  );
  return rows.filter((row) => row !== null);
}

/** Own repositories have no stored language: it comes from their files. */
function useLanguage({ view, language }: RepoRow): string | undefined {
  const { own } = view;
  const { data } = useAsync(
    async () => {
      if (!own) return undefined;
      const tree = await loadTree(view, own.defaultBranch);
      return tree.state === 'ok'
        ? languageShares(
            (await withSizes(view, tree.data.files)).map(({ path, size = 0 }) => ({ path, size }))
          )[0]?.name
        : undefined;
    },
    [own?.pushedAt],
    view.fullName
  );
  return own ? data : (language ?? undefined);
}

export function Facts({ row, updated }: { row: RepoRow; updated?: boolean }): React.JSX.Element {
  const { view } = row;
  const language = useLanguage(row);
  return (
    <p className='flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-(--c-fg2)'>
      {language && (
        <span className='flex items-center gap-1'>
          <span className='size-3 rounded-full' style={{ background: languageColor(language) }} /> {language}
        </span>
      )}
      {view.stars > 0 && (
        <A to={`/${view.fullName}/stargazers`} className='flex items-center gap-1 hover:text-(--c-link)'>
          <Icon name='star' /> {compact(view.stars)}
        </A>
      )}
      {view.forks > 0 && (
        <A to={`/${view.fullName}/forks`} className='flex items-center gap-1 hover:text-(--c-link)'>
          <Icon name='repo-forked' /> {compact(view.forks)}
        </A>
      )}
      {updated && view.pushedAt > 0 && (
        <span>
          Updated <When at={view.pushedAt} />
        </span>
      )}
    </p>
  );
}

/** The boxes on a profile. */
export function PinnedCard({ row, owner }: { row: RepoRow; owner?: string }): React.JSX.Element {
  const { view } = row;
  return (
    <li className='flex min-w-0 flex-col gap-2 rounded-md border border-(--c-line) p-4'>
      <div className='flex items-center gap-2'>
        <Icon name='repo' className='text-(--c-fg2)' />
        <A
          to={`/${view.fullName}`}
          className='truncate text-sm font-semibold text-(--c-link) hover:underline'
        >
          {owner && view.owner.toLowerCase() !== owner.toLowerCase() ? view.fullName : view.name}
        </A>
        <Pill>{view.private ? 'Private' : 'Public'}</Pill>
      </div>
      {view.parent && <p className='text-xs text-(--c-fg2)'>Forked from {view.parent}</p>}
      <p className='flex-1 text-xs text-(--c-fg2)'>{view.description}</p>
      <Facts row={row} />
    </li>
  );
}

/** The rows of "Repositories", "Stars" and search. */
export function RepoItem({ row, full }: { row: RepoRow; full?: boolean }): React.JSX.Element {
  const { view } = row;
  return (
    <li className='flex items-start gap-4 border-b border-(--c-line-soft) py-6'>
      <div className='min-w-0 flex-1'>
        <h3 className='flex flex-wrap items-center gap-2'>
          <A
            to={`/${view.fullName}`}
            className='text-xl font-semibold break-all text-(--c-link) hover:underline'
          >
            {full ? view.fullName : view.name}
          </A>
          <Pill>
            {view.private ? 'Private' : 'Public'}
            {view.archived && ' archive'}
          </Pill>
        </h3>
        {view.parent && (
          <p className='mt-1 text-xs text-(--c-fg2)'>
            Forked from{' '}
            <A to={`/${view.parent}`} className='hover:text-(--c-link)'>
              {view.parent}
            </A>
          </p>
        )}
        {view.description && <p className='mt-2 text-sm text-(--c-fg2)'>{view.description}</p>}
        {view.topics.length > 0 && (
          <p className='mt-2 flex flex-wrap gap-1'>
            {view.topics.slice(0, 6).map((topic) => (
              <A
                key={topic}
                to={`/search?q=${encodeURIComponent(`topic:${topic}`)}`}
                className='rounded-full bg-(--c-chip) px-2.5 py-0.5 text-xs font-medium text-(--c-link)'
              >
                {topic}
              </A>
            ))}
          </p>
        )}
        <div className='mt-3'>
          <Facts row={row} updated />
        </div>
      </div>
      <StarButton fullName={view.fullName} />
    </li>
  );
}
export const ownRows = (repos: RepoRecord[]): RepoRow[] => repos.map(rowOfOwn);
