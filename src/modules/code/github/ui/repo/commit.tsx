import { A, usePage } from '../context';
import { Button, Copy, Face, Loading, Offline, PersonLink, When } from '../kit';
import { NotFound } from '../not-found';
import { useAsync } from '../use';
import { loadCommit } from '../../data/source';
import { WithRefs } from './commit-line';
import { at, useRepo } from './context';
import { DiffView } from './diff';

export function CommitPage({ sha }: { sha: string }): React.JSX.Element {
  const { repo, base } = useRepo();
  const { navigate } = usePage();
  const { data, reload } = useAsync(() => loadCommit(repo, sha), [sha], `${repo.fullName}@${sha}`);
  if (!data) return <Loading />;
  if (data.state === 'missing') return <NotFound />;
  if (data.state === 'offline')
    return (
      <div className='p-6'>
        <Offline retry={reload} what='This commit' />
      </div>
    );
  const { commit, files } = data.data;
  return (
    <div className='mx-auto w-full max-w-[1280px] px-4 py-6 @3xl:px-8'>
      <div className='mb-5 rounded-md border border-(--c-line)'>
        <div className='flex flex-wrap items-start gap-3 rounded-t-md bg-(--c-muted) p-4'>
          <div className='min-w-0 flex-1 basis-60'>
            <h1 className='text-xl font-semibold break-words'>
              <WithRefs text={commit.title} base={base} />
            </h1>
            {commit.body && (
              <pre className='mt-3 font-mono text-xs leading-5 whitespace-pre-wrap text-(--c-fg2)'>
                <WithRefs text={commit.body} base={base} />
              </pre>
            )}
          </div>
          <Button size='sm' onClick={() => navigate(at(base, 'tree', commit.sha))}>
            Browse files
          </Button>
        </div>
        <div className='flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-(--c-line) px-4 py-2.5 text-xs'>
          <span className='flex items-center gap-1.5 text-(--c-fg2)'>
            <Face person={commit.author} /> <PersonLink person={commit.author} className='text-(--c-fg)' />{' '}
            committed <When at={commit.at} />
          </span>
          <span className='ml-auto flex items-center gap-1 font-mono text-(--c-fg2)'>
            {commit.parents.length > 0 && (
              <span className='mr-3'>
                {commit.parents.length} parent{commit.parents.length > 1 && 's'}{' '}
                {commit.parents.map((parent) => (
                  <A
                    key={parent}
                    to={`${base}/commit/${parent}`}
                    className='ml-1 text-(--c-fg) hover:text-(--c-link) hover:underline'
                  >
                    {parent.slice(0, 7)}
                  </A>
                ))}
              </span>
            )}
            commit <b className='text-(--c-fg)'>{commit.sha.slice(0, 7)}</b>
            <Copy text={commit.sha} label='Copy full SHA' />
          </span>
        </div>
      </div>
      <DiffView files={files} href={(path) => at(base, 'blob', commit.sha, path)} />
    </div>
  );
}
