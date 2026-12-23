import { useMemo } from 'react';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import {
  Blank,
  Button,
  Copy,
  Face,
  IconButton,
  Loading,
  Offline,
  OlderUnread,
  PersonLink,
  When
} from '../kit';
import { useAsync } from '../use';
import { loadCommits } from '../../data/source';
import { BranchMenu } from './branch-menu';
import { WithRefs } from './commit-line';
import { at, useRepo } from './context';
import { useGitRef } from './ref';
import type { CommitView } from '../../data/source';

const DAY_NAME = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function CommitRow({ commit, browse }: { commit: CommitView; browse?: boolean }): React.JSX.Element {
  const { base } = useRepo();
  const { navigate } = usePage();
  return (
    <li className='flex min-h-[69px] items-center gap-3 border-t border-(--c-line-soft) px-4 py-2.5 first:border-t-0'>
      <div className='min-w-0 flex-1'>
        <A
          to={`${base}/commit/${commit.sha}`}
          className='line-clamp-2 text-base font-medium hover:text-(--c-link) hover:underline'
        >
          <WithRefs text={commit.title} base={base} />
        </A>
        <p className='mt-1 flex flex-wrap items-center gap-1.5 text-xs text-(--c-fg2)'>
          <Face person={commit.author} size={16} />
          <PersonLink person={commit.author} /> committed <When at={commit.at} />
        </p>
      </div>
      <A
        to={`${base}/commit/${commit.sha}`}
        className='hidden shrink-0 rounded-md px-2 py-1 font-mono text-xs text-(--c-fg2) hover:bg-(--c-hover) @lg:block'
      >
        {commit.sha.slice(0, 7)}
      </A>
      <Copy text={commit.sha} label='Copy full SHA' />
      {browse && (
        <IconButton
          icon='code'
          label='Browse repository at this point'
          className='hidden! @lg:grid!'
          onClick={() => navigate(at(base, 'tree', commit.sha))}
        />
      )}
    </li>
  );
}

/** Commits under the day they were made on. */
export function CommitDays({
  commits,
  browse
}: {
  commits: CommitView[];
  browse?: boolean;
}): React.JSX.Element {
  const days = useMemo(() => {
    const out = new Map<string, CommitView[]>();
    for (const commit of commits) {
      const day = DAY_NAME.format(commit.at);
      out.set(day, [...(out.get(day) ?? []), commit]);
    }
    return [...out];
  }, [commits]);
  return (
    <div className='border-l-2 border-(--c-line-soft) pl-4 @lg:ml-2 @lg:pl-6'>
      {days.map(([day, list]) => (
        <section key={day} className='relative pb-6'>
          <Icon
            name='git-commit'
            className='absolute top-0.5 -left-[25px] bg-(--c-bg) text-(--c-fg2) @lg:-left-[33px]'
          />
          <h2 className='mb-2 text-sm text-(--c-fg2)'>Commits on {day}</h2>
          <ul className='rounded-md border border-(--c-line)'>
            {list.map((commit) => (
              <CommitRow key={commit.sha} commit={commit} browse={browse} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function CommitsPage({ rest, page }: { rest: string[]; page: number }): React.JSX.Element {
  const { repo, base, version } = useRepo();
  const { navigate } = usePage();
  const git = useGitRef(rest);
  const { data, loading, reload } = useAsync(
    () => (git ? loadCommits(repo, git.ref, { path: git.path || undefined, page }) : null),
    [version, git?.ref, git?.path, page],
    `${repo.fullName}:${rest.join('/')}:${page}`
  );
  const go = (to: number): void =>
    navigate(`${at(base, 'commits', git?.ref ?? repo.defaultBranch, git?.path)}?page=${to}`);
  return (
    <div className='mx-auto w-full max-w-[1280px] px-4 py-6 @3xl:px-8'>
      <h1 className='border-b border-(--c-line-soft) pb-3 text-[32px] leading-tight'>Commits</h1>
      <div className='my-4 flex flex-wrap items-center gap-3'>
        {git && (
          <BranchMenu
            refs={git.refs}
            value={git.ref}
            creating={false}
            onPick={(name) => navigate(at(base, 'commits', name, git.path))}
          />
        )}
        {git?.path && (
          <p className='min-w-0 text-sm break-all'>
            <span className='text-(--c-fg2)'>History for</span>{' '}
            <A to={at(base, 'blob', git.ref, git.path)} className='font-mono text-(--c-link) hover:underline'>
              {git.path}
            </A>
          </p>
        )}
      </div>
      {!data ? (
        loading || !git ? (
          <Loading />
        ) : (
          <Offline retry={reload} what='The history' />
        )
      ) : data.state === 'offline' ? (
        <Offline retry={reload} what='The history' />
      ) : data.state === 'missing' || !data.data.commits.length ? (
        <Blank icon='git-commit' title='No commits here yet'>
          Commits appear as soon as something is pushed or saved on this branch.
        </Blank>
      ) : (
        <>
          <CommitDays commits={data.data.commits} browse />
          {data.data.partial && <OlderUnread />}
          {(page > 1 || data.data.more) && (
            <div className='mt-2 flex justify-center gap-2'>
              <Button disabled={page <= 1} onClick={() => go(page - 1)}>
                <Icon name='chevron-left' /> Previous
              </Button>
              <Button disabled={!data.data.more} onClick={() => go(page + 1)}>
                Next <Icon name='chevron-right' />
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
