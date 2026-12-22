import { compact } from '../count';
import { github } from '../../engine/state';
import { getApi } from '../../data/client';
import { personOfApi } from '../../data/source';
import { A } from '../context';
import { Blank, Face, Loading, Offline, PersonLink, When } from '../kit';
import { useAsync } from '../use';
import { useRepo } from './context';
import type { ApiRepo, ApiUser } from '../../data/api';
import type { Person } from '../../engine/types';

export function StargazersPage(): React.JSX.Element {
  const { repo } = useRepo();
  const { own } = repo;
  const { data, loading, reload } = useAsync(
    () => (own ? null : getApi<ApiUser[]>(`/repos/${repo.fullName}/stargazers?per_page=60`)),
    [own],
    repo.fullName
  );
  if (!own && loading) return <Loading />;
  if (!own && !data?.data)
    return (
      <div className='p-6'>
        <Offline retry={reload} what='The list of stargazers' />
      </div>
    );
  const people: { person: Person; at?: number }[] = own
    ? own.stargazers
    : (data?.data ?? []).map((user) => ({ person: personOfApi(user) }));
  const hidden = repo.stars - people.length;
  return (
    <div className='mx-auto w-full max-w-[980px] px-4 py-6'>
      <h1 className='mb-4 text-2xl font-semibold'>Stargazers</h1>
      {!people.length ? (
        <Blank
          icon='star'
          title={
            repo.stars ? `${compact(repo.stars)} people starred this` : 'Nobody starred this repository yet'
          }
        >
          {repo.stars
            ? 'None of them has a public profile here.'
            : 'Stars arrive when somebody finds the project and likes it.'}
        </Blank>
      ) : (
        <>
          <ul className='grid gap-px overflow-hidden rounded-md border border-(--c-line) bg-(--c-line-soft) @lg:grid-cols-2 @3xl:grid-cols-3'>
            {people.map(({ person, at }) => (
              <li key={person.login} className='flex items-center gap-3 bg-(--c-bg) p-4 text-sm'>
                <Face person={person} size={48} />
                <span className='min-w-0'>
                  <PersonLink person={person} />
                  <span className='block truncate text-xs text-(--c-fg2)'>
                    {person.name && person.name !== person.login
                      ? person.name
                      : at && (
                          <>
                            Starred <When at={at} />
                          </>
                        )}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {hidden > 0 && <p className='mt-3 text-sm text-(--c-fg2)'>and {compact(hidden)} more</p>}
        </>
      )}
    </div>
  );
}

export function ForksPage(): React.JSX.Element {
  const { repo } = useRepo();
  const { own } = repo;
  const { data, loading, reload } = useAsync(
    () => (own ? null : getApi<ApiRepo[]>(`/repos/${repo.fullName}/forks?per_page=40&sort=stargazers`)),
    [own],
    repo.fullName
  );
  const mine = Object.values(github.use((s) => ({ repos: s.repos })).repos).filter(
    ({ parent }) => parent?.toLowerCase() === repo.fullName.toLowerCase()
  );
  if (!own && loading) return <Loading />;
  if (!own && !data?.data && !mine.length)
    return (
      <div className='p-6'>
        <Offline retry={reload} what='The list of forks' />
      </div>
    );
  const rows: { person: Person; name?: string; at?: number }[] = [
    ...mine.map((r) => ({
      person: { login: r.owner, provenance: 'player' as const },
      name: r.name,
      at: r.createdAt
    })),
    ...(own
      ? own.forkedBy
      : (data?.data ?? []).map((r) => ({
          person: personOfApi(r.owner),
          name: r.name,
          at: Date.parse(r.pushed_at)
        })))
  ];
  return (
    <div className='mx-auto w-full max-w-[980px] px-4 py-6'>
      <h1 className='mb-4 text-2xl font-semibold'>Forks</h1>
      {!rows.length ? (
        <Blank
          icon='repo-forked'
          title={repo.forks ? `Forked ${compact(repo.forks)} times` : 'No one has forked this repository yet'}
        >
          {!repo.forks && 'Forks are a great way to contribute to a repository.'}
        </Blank>
      ) : (
        <ul className='rounded-md border border-(--c-line) text-sm'>
          {rows.map(({ person, name, at }) => (
            <li
              key={person.login + name}
              className='flex items-center gap-2 border-t border-(--c-line-soft) px-4 py-3 first:border-t-0'
            >
              <Face person={person} />
              <PersonLink person={person} />
              {name && (
                <>
                  <span className='text-(--c-fg2)'>/</span>
                  <A
                    to={`/${person.login}/${name}`}
                    className='truncate font-semibold text-(--c-link) hover:underline'
                  >
                    {name}
                  </A>
                </>
              )}
              {at && (
                <span className='ml-auto text-xs text-(--c-fg2)'>
                  <When at={at} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
