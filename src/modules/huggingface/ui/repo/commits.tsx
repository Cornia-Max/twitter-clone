import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { historyOf, resolveRevision } from '../../engine/branches';
import { asRecord, changeAt } from '../../engine/changes';
import { commits } from '../../engine/state';
import { A, btn, Copy, Empty, Face, Icon, line, link, mono, Offline, Time, Waiting, wrap } from '../kit';
import { dateOf } from '../format';
import { NotFound } from '../frame';
import { useChanges } from './changes';
import { Diffs } from './diff';
import { PathBar } from './files';
import { linkTo } from './revision';
import { useVersions } from './tree';
import type { RepoView } from './view';
import type { Version } from './tree';

export const Sha = ({ repo, sha }: { repo: RepoView; sha: string }): React.JSX.Element => (
  <span className={cn('inline-flex shrink-0 items-center overflow-hidden rounded-md border text-sm', line)}>
    <A
      to={`${repo.path}/commit/${sha}`}
      className={cn('border-r px-1.5 text-gray-500 hover:underline', mono, line)}
    >
      {sha.slice(0, 7)}
    </A>
    <Copy text={sha} label='Copy commit hash' className='px-1.5' />
  </span>
);

export function CommitsPage({ repo, path }: { repo: RepoView; path?: string }): React.JSX.Element {
  const { versions, loading, failed, reload } = useVersions(repo, path);
  const days = new Map<string, Version[]>();
  for (const version of versions)
    days.set(dateOf(version.at), [...(days.get(dateOf(version.at)) ?? []), version]);
  return (
    <section className={cn(wrap, 'flex-1 pt-6 pb-16')}>
      <PathBar repo={repo} path={path} />
      <h2 className='mb-4 flex items-center font-semibold'>
        <Icon name='history' className='mr-2' />
        Commit History
        <span className='ml-5 flex-1 border-t border-gray-100 dark:border-gray-800' />
      </h2>
      {path && !repo.record && (
        <p className='mb-4 text-sm text-gray-500'>
          The mirror lists the history of the whole repository, not of one file.
        </p>
      )}
      {loading ? (
        <Waiting rows={6} />
      ) : failed && !versions.length ? (
        <Offline reload={reload} what='this history' />
      ) : !versions.length ? (
        <Empty>No commits</Empty>
      ) : (
        <div className={cn('overflow-hidden rounded-lg border', line)}>
          {[...days].map(([day, list]) => (
            <div key={day}>
              <p
                className={cn(
                  'flex h-8 items-center gap-3 border-b bg-gray-50 px-3 text-sm text-gray-500 dark:bg-gray-900',
                  line
                )}
              >
                <span className='size-2 rounded-xs bg-gray-300 dark:bg-gray-600' />
                {day}
              </p>
              {list.map((version) => (
                <div
                  key={version.sha}
                  className={cn('flex items-center gap-3 border-b px-3 py-2.5 last:border-b-0', line)}
                >
                  <span className='size-2 shrink-0 rounded-full border-2 border-gray-300 dark:border-gray-600' />
                  <div className='min-w-0 flex-1'>
                    <A
                      to={`${repo.path}/commit/${version.sha}`}
                      className='block truncate text-[.95rem] hover:underline'
                    >
                      {version.title}
                    </A>
                    {version.authors.map((author) => (
                      <span key={author.name} className='mr-3 inline-flex items-center text-sm text-gray-500'>
                        <Face src={author.avatarUrl} name={author.name} className='mr-1.5' />
                        <A to={`/${author.name}`} className='hover:underline'>
                          {author.name}
                        </A>
                        <SimMark provenance={author.provenance} className='ml-1' />
                      </span>
                    ))}
                  </div>
                  {version.signed && <Icon name='verified' className='text-green-600' />}
                  <Sha repo={repo} sha={version.sha} />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {failed && !!versions.length && (
        <p className='mt-4 text-sm text-gray-500'>
          The older history cannot be loaded right now.{' '}
          <button type='button' onClick={reload} className={link}>
            Try again
          </button>
        </p>
      )}
    </section>
  );
}

export function CommitPage({ repo, sha }: { repo: RepoView; sha: string }): React.JSX.Element {
  const change = changeAt(repo.key);
  const record = repo.record ?? (change && asRecord(change));
  commits.use();
  const branch = repo.record && resolveRevision(repo.record, sha)?.branch;
  const { versions, loading, failed, reload } = useVersions(branch ? { ...repo, rev: branch } : repo);
  const own = record && historyOf(record.key, branch).find((entry) => entry.sha.startsWith(sha));
  const changes = useChanges(
    record && own
      ? { record, commit: own }
      : sha && !repo.record
        ? { url: `${repo.path}/commit/${sha}.diff` }
        : null
  );
  const at = versions.findIndex((version) => version.sha.startsWith(sha));
  const version = versions[at];
  const parent = versions[at + 1];
  if (loading) return <Waiting rows={6} className={cn(wrap, 'flex-1 pt-10')} />;
  if (failed && !version) return <Offline reload={reload} what='this commit' />;
  if (repo.record && !version) return <NotFound text='404: no commit with this hash' />;
  return (
    <section className={cn(wrap, 'flex-1 pt-6 pb-16')}>
      <div className={cn('mb-6 overflow-hidden rounded-lg border', line)}>
        <div
          className={cn(
            'flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-linear-to-t from-gray-50 to-white px-3 py-2 text-sm dark:from-gray-900 dark:to-[#101623]',
            line
          )}
        >
          {version && (
            <span className='mr-auto flex items-center text-gray-500'>
              <Face
                src={version.authors[0]?.avatarUrl}
                name={version.authors[0]?.name ?? repo.owner}
                className='mr-1.5'
              />
              <A
                to={`/${version.authors[0]?.name ?? repo.owner}`}
                className='mr-1 font-semibold text-gray-800 hover:underline dark:text-gray-200'
              >
                {version.authors[0]?.name}
              </A>
              committed <Time at={version.at} style='list' className='ml-1' />
            </span>
          )}
          <span className='flex items-center gap-1.5 text-gray-500'>
            Commit <Sha repo={repo} sha={version?.sha ?? sha} />
          </span>
          {parent && (
            <span className='flex items-center gap-1.5 text-gray-500'>
              1 Parent(s):
              <A to={`${repo.path}/commit/${parent.sha}`} className={cn(link, mono)}>
                {parent.sha.slice(0, 7)}
              </A>
            </span>
          )}
        </div>
        <div className='flex flex-wrap items-center justify-between gap-2 px-3 py-3'>
          <div className='min-w-0'>
            <h1 className={cn('font-semibold break-words', mono)}>{version?.title ?? 'Commit'}</h1>
            {version?.body && (
              <p className='mt-1 max-w-3xl text-sm whitespace-pre-wrap text-gray-500'>{version.body}</p>
            )}
            {version?.pr && (
              <A to={`${repo.path}/discussions/${version.pr}`} className={cn(link, 'text-sm')}>
                Pull request #{version.pr}
              </A>
            )}
          </div>
          <A to={linkTo({ ...repo, rev: version?.sha ?? sha }, 'tree')} className={cn(btn, 'text-sm')}>
            Browse files
          </A>
        </div>
      </div>
      {changes.failed ? (
        <Offline reload={reload} what='this diff' />
      ) : changes.files ? (
        <Diffs repo={repo} files={changes.files} />
      ) : (
        <Waiting rows={4} />
      )}
    </section>
  );
}
