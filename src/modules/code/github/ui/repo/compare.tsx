import { useState } from 'react';
import { awaitAnswer } from '../../engine/replies';
import { asPerson, useMe } from '../../engine/account';
import { compare, openPull } from '../../engine/pulls';
import { threadsOf } from '../../engine/state';
import { viewCommit } from '../../data/source';
import { gitStore } from '../../../git/store';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { Blank, Button, Dropdown, Field, Flash, Loading } from '../kit';
import { useAsync } from '../use';
import { BranchMenu } from './branch-menu';
import { CommitDays } from './commits';
import { Composer } from './composer';
import { useRepo } from './context';
import { DiffView } from './diff';
import { useRefs } from './ref';

/** "Comparing changes" and, with something to compare, "Open a pull request". */
export function ComparePage({ range }: { range: string }): React.JSX.Element {
  const { repo, base, version, writable } = useRepo();
  const { navigate } = usePage();
  const account = useMe();
  const refs = useRefs();
  const [left, right] = range.includes('...') ? range.split('...') : [repo.defaultBranch, range];
  const from = left || repo.defaultBranch;
  const to = right || from;
  const [title, setTitle] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const { data, loading } = useAsync(
    async () => {
      const { own } = repo;
      if (!own) return null;
      const store = gitStore(own.volume);
      const [a, b] = await Promise.all([store.resolve(from), store.resolve(to)]);
      if (!a || !b) return null;
      const { mergeTrees } = await import('../../../git/write');
      return { ...(await compare(own.volume, a, b)), clean: (await mergeTrees(store, a, b)).ok };
    },
    [version, from, to],
    `${repo.fullName}:${from}...${to}`
  );
  if (!repo.own)
    return (
      <div className='p-6'>
        <Blank icon='git-pull-request' title='Pull requests to real projects are not sent'>
          Nothing leaves this world. Fork the repository to change it, and merge your branches there.
        </Blank>
      </div>
    );
  if (!refs || (loading && !data)) return <Loading />;
  const go = (a: string, b: string): void =>
    navigate(`${base}/compare/${encodeURIComponent(a)}...${encodeURIComponent(b)}`, { replace: true });
  const existing = threadsOf(repo.own.key).find(
    (t) => t.state === 'open' && t.pull?.head === to && t.pull.base === from
  );
  const first = data?.commits.at(-1);
  const suggested =
    data?.commits.length === 1 && first
      ? viewCommit(first).title
      : to.replace(/[-_/]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  const create = async (draft: boolean): Promise<void> => {
    if (!repo.own || !account) return;
    const done = await openPull(repo.own.key, {
      base: from,
      head: to,
      title: (title ?? suggested).trim() || suggested,
      text,
      author: asPerson(account),
      draft
    });
    if (!done.ok) return setError(done.error);
    awaitAnswer(done.thread.id);
    navigate(`${base}/pull/${done.thread.num}`);
  };
  const same = !data?.commits.length;
  const canOpen =
    writable &&
    refs.branches.some(({ name }) => name === to) &&
    refs.branches.some(({ name }) => name === from);
  return (
    <div className='mx-auto w-full max-w-[1280px] px-4 py-6 @3xl:px-8'>
      <h1 className='text-2xl font-semibold'>
        {same || !canOpen ? 'Comparing changes' : 'Open a pull request'}
      </h1>
      <p className='mt-1 border-b border-(--c-line-soft) pb-4 text-sm text-(--c-fg2)'>
        Choose two branches to see what’s changed or to start a new pull request.
      </p>
      <div className='my-4 flex flex-wrap items-center gap-2 rounded-md border border-(--c-line) bg-(--c-muted) p-3 text-sm'>
        <Icon name='git-compare' className='text-(--c-fg2)' />
        <span className='text-(--c-fg2)'>base:</span>
        <BranchMenu refs={refs} value={from} creating={false} onPick={(name) => go(name, to)} />
        <Icon name='arrow-left' className='text-(--c-fg2)' />
        <span className='text-(--c-fg2)'>compare:</span>
        <BranchMenu refs={refs} value={to} creating={false} onPick={(name) => go(from, name)} />
        {!same && data && (
          <span className={data.clean ? 'text-(--c-open)' : 'text-(--c-danger)'}>
            <Icon name={data.clean ? 'check' : 'x'} className='inline align-[-3px]' />{' '}
            <b className='font-semibold'>{data.clean ? 'Able to merge.' : 'Can’t automatically merge.'}</b>
          </span>
        )}
      </div>
      {same ? (
        <Blank icon='git-compare' title='There isn’t anything to compare.'>
          <b className='font-semibold'>{from}</b>{' '}
          {from === to ? 'and' : 'is up to date with all commits from'} <b className='font-semibold'>{to}</b>
          {from === to ? ' are identical. Choose another branch.' : '.'}
        </Blank>
      ) : (
        <>
          {existing ? (
            <Flash
              icon='git-pull-request'
              className='mb-6'
              action={
                <Button look='primary' size='sm' onClick={() => navigate(`${base}/pull/${existing.num}`)}>
                  View pull request
                </Button>
              }
            >
              <A to={`${base}/pull/${existing.num}`} className='font-semibold hover:underline'>
                {existing.title}
              </A>{' '}
              <span className='text-(--c-fg2)'>#{existing.num}</span>
            </Flash>
          ) : (
            canOpen && (
              <div className='mb-8 grid max-w-4xl gap-4'>
                {error && (
                  <Flash tone='danger' icon='alert'>
                    {error}
                  </Flash>
                )}
                <Field
                  label='Add a title'
                  required
                  value={title ?? suggested}
                  onChange={(e) => setTitle(e.target.value)}
                />
                <div>
                  <p className='mb-1.5 text-sm font-semibold'>Add a description</p>
                  <Composer
                    label='Description'
                    value={text}
                    onChange={setText}
                    rows={8}
                    placeholder='Add your description here…'
                  />
                </div>
                <div className='flex justify-end'>
                  <Button look='primary' className='rounded-r-none!' onClick={() => void create(false)}>
                    Create pull request
                  </Button>
                  <Dropdown
                    label='Kind of pull request'
                    className='w-72'
                    trigger={
                      <Button
                        look='primary'
                        aria-label='Select a type of pull request'
                        className='rounded-l-none! border-l-white/30! px-2!'
                      >
                        <Icon name='triangle-down' />
                      </Button>
                    }
                    items={[
                      {
                        label: 'Create pull request',
                        description: 'Open a pull request that is ready for review',
                        onSelect: () => void create(false)
                      },
                      {
                        label: 'Create draft pull request',
                        description: 'Cannot be merged until marked ready for review',
                        onSelect: () => void create(true)
                      }
                    ]}
                  />
                </div>
              </div>
            )
          )}
          {data && (
            <>
              <CommitDays commits={data.commits.map(viewCommit).reverse()} />
              <DiffView files={data.files} />
            </>
          )}
        </>
      )}
    </div>
  );
}
