import { clock } from '@/kernel/clock';
import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { compact } from '../count';
import { licenseOf } from '../../data/templates';
import { loadCommits, loadFile, loadTouched, loadTree } from '../../data/source';
import { aheadBehind } from '../../engine/commits';
import { github, threadsOf } from '../../engine/state';
import { useAsync } from '../use';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { Button, Dropdown, Flash, Loading, Offline, When } from '../kit';
import { NotFound } from '../not-found';
import { About, AboutMore } from './about';
import { BranchMenu } from './branch-menu';
import { CodeButton } from './code-button';
import { CommitLine, WithRefs } from './commit-line';
import { at, useRepo } from './context';
import { entriesIn } from './files';
import { GoToFile } from './go-to-file';
import { ReadmeBox } from './readme';
import { QuickSetup } from './quick-setup';
import { RepoTitle } from './title';
import { useGitRef } from './ref';
import { readmeIn } from '../../engine/dossier';
import { gitStore } from '../../../git/store';
import type { CommitView, Tree } from '../../data/source';
import type { Refs } from './ref';

const HOUR = 3_600_000;

/** "feature had recent pushes 5 minutes ago — Compare & pull request" */
function RecentPushes({ refs }: { refs: Refs }): React.JSX.Element | null {
  const { repo, base, writable } = useRepo();
  const { navigate } = usePage();
  const { own } = repo;
  if (!own || !writable) return null;
  const now = clock.now();
  const taken = new Set(threadsOf(own.key).map(({ pull }) => pull?.head));
  const fresh = Object.entries(own.pushes).filter(
    ([name, when]) =>
      name !== own.defaultBranch &&
      now - when < 3 * HOUR &&
      !taken.has(name) &&
      refs.branches.some((branch) => branch.name === name)
  );
  return (
    <>
      {fresh.map(([name, when]) => (
        <Flash
          key={name}
          tone='warning'
          icon='git-branch'
          className='mb-4'
          action={
            <Button
              look='primary'
              size='sm'
              onClick={() =>
                navigate(
                  `${base}/compare/${encodeURIComponent(own.defaultBranch)}...${encodeURIComponent(name)}`
                )
              }
            >
              Compare & pull request
            </Button>
          }
        >
          <b className='font-semibold'>{name}</b> had recent pushes <When at={when} />
        </Flash>
      ))}
    </>
  );
}

function AheadBehind({ ref_ }: { ref_: string }): React.JSX.Element | null {
  const { repo, base, version } = useRepo();
  const { navigate } = usePage();
  const { own } = repo;
  const { data } = useAsync(
    async () => {
      if (!own || ref_ === own.defaultBranch) return null;
      const store = gitStore(own.volume);
      const [a, b] = await Promise.all([store.resolve(own.defaultBranch), store.resolve(ref_)]);
      return a && b ? aheadBehind(store, a, b) : null;
    },
    [version],
    `${repo.fullName}:${ref_}`
  );
  if (!data || !own) return null;
  const parts = [
    data.ahead > 0 && `${data.ahead} commit${data.ahead > 1 ? 's' : ''} ahead of`,
    data.behind > 0 && `${data.behind} commit${data.behind > 1 ? 's' : ''} behind`
  ].filter(Boolean);
  return (
    <div className='mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-(--c-line) px-4 py-3 text-sm'>
      <span>
        {parts.length ? (
          <>
            This branch is <b className='font-semibold'>{parts.join(', ')}</b>{' '}
            <code className='rounded-md bg-(--c-chip) px-1.5 py-0.5 font-mono text-xs text-(--c-link)'>
              {own.defaultBranch}
            </code>
            .
          </>
        ) : (
          `This branch is up to date with ${own.defaultBranch}.`
        )}
      </span>
      {data.ahead > 0 && (
        <Button
          size='sm'
          icon='git-pull-request'
          onClick={() =>
            navigate(`${base}/compare/${encodeURIComponent(own.defaultBranch)}...${encodeURIComponent(ref_)}`)
          }
        >
          Contribute
        </Button>
      )}
    </div>
  );
}

function FileTable({
  tree,
  dir,
  ref_,
  latest,
  total
}: {
  tree: Tree;
  dir: string;
  ref_: string;
  latest?: CommitView;
  total?: number;
}): React.JSX.Element {
  const { repo, base } = useRepo();
  const { data: touched } = useAsync(
    () => loadTouched(repo, tree.tip, dir),
    [tree],
    `${repo.fullName}:${ref_}:${dir}`
  );
  const entries = entriesIn(tree.files, dir);
  const parent = dir.split('/').slice(0, -1).join('/');
  const row =
    'flex h-[41px] items-center gap-3 border-t border-(--c-line-soft) px-4 text-sm hover:bg-(--c-muted)';
  return (
    <section className='mt-4 overflow-hidden rounded-md border border-(--c-line)'>
      <div className='bg-(--c-muted)'>
        {latest ? (
          <CommitLine commit={latest}>
            <A
              to={`${base}/commits/${encodeURIComponent(ref_)}${dir ? `/${dir}` : ''}`}
              className='flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-semibold hover:bg-(--c-hover)'
            >
              <Icon name='history' className='text-(--c-fg2)' />
              {dir
                ? 'History'
                : total !== undefined
                  ? `${compact(total)} ${total === 1 ? 'Commit' : 'Commits'}`
                  : 'Commits'}
            </A>
          </CommitLine>
        ) : (
          <p className='flex h-[53px] items-center px-4 text-sm text-(--c-fg2)'>
            {repo.own ? '…' : 'The history cannot be read right now.'}
          </p>
        )}
      </div>
      {dir && (
        <A
          to={
            parent
              ? at(base, 'tree', ref_, parent)
              : ref_ === repo.defaultBranch
                ? base
                : at(base, 'tree', ref_)
          }
          className={row}
          aria-label='Parent directory'
        >
          <Icon name='file-directory-fill' className='text-(--c-folder)' /> ..
        </A>
      )}
      {entries.map((entry) => {
        const commit = touched?.get(entry.name.split('/')[0]);
        return (
          <div key={entry.path} className={row}>
            <Icon
              name={entry.dir ? 'file-directory-fill' : 'file'}
              className={entry.dir ? 'text-(--c-folder)' : 'text-(--c-fg2)'}
            />
            <A
              to={at(base, entry.dir ? 'tree' : 'blob', ref_, entry.path)}
              className='min-w-0 flex-1 truncate hover:text-(--c-link) hover:underline @3xl:flex-none @3xl:basis-[38%]'
            >
              {entry.name.includes('/') ? (
                <>
                  <span className='text-(--c-fg2)'>
                    {entry.name.slice(0, entry.name.lastIndexOf('/') + 1)}
                  </span>
                  {entry.name.slice(entry.name.lastIndexOf('/') + 1)}
                </>
              ) : (
                entry.name
              )}
            </A>
            {commit && (
              <>
                <span className='hidden min-w-0 flex-1 truncate text-(--c-fg2) @3xl:block'>
                  <A to={`${base}/commit/${commit.sha}`} className='hover:text-(--c-link) hover:underline'>
                    <WithRefs text={commit.title} base={base} />
                  </A>
                </span>
                <span className='shrink-0 text-(--c-fg2)'>
                  <When at={commit.at} bare />
                </span>
              </>
            )}
          </div>
        );
      })}
      {tree.truncated && (
        <p className='border-t border-(--c-line-soft) px-4 py-2 text-xs text-(--c-fg2)'>
          This repository is very large: only a part of its files is listed.
        </p>
      )}
    </section>
  );
}

/** GitHub does not say which files there are. What the repository is about, and its README, can still be read. */
function Unlisted({ ref_, retry }: { ref_: string; retry: () => void }): React.JSX.Element {
  const { repo, version } = useRepo();
  const ref = ref_ || repo.defaultBranch;
  const readme = useAsync(
    () => loadFile(repo, ref, 'README.md'),
    [version, ref, repo.fullName],
    `${repo.fullName}:${ref}`
  ).data;
  return (
    <div className='mt-6 space-y-6'>
      <About />
      <Offline retry={retry} what='The list of files' />
      {readme?.state === 'ok' && readme.data.text && (
        <ReadmeBox path='README.md' text={readme.data.text} ref_={ref} />
      )}
    </div>
  );
}

export function CodePage({ rest }: { rest: string[] }): React.JSX.Element {
  const { repo, base, writable, version } = useRepo();
  const { navigate } = usePage();
  const readmeRef = useRef<HTMLDivElement>(null);
  const git = useGitRef(rest);
  const ref = git?.ref ?? '';
  const dir = git?.path ?? '';
  const place = `${repo.fullName}:${ref}`;
  const tree = useAsync(() => (ref ? loadTree(repo, ref) : null), [version, ref], place);
  const files = tree.data?.state === 'ok' ? tree.data.data : null;
  const log = useAsync(
    () => (ref ? loadCommits(repo, ref, { path: dir || undefined }) : null),
    [version, ref, dir],
    `${place}:${dir}`
  ).data;
  const readmePath = files
    ? readmeIn(
        files.files.map(({ path }) => path),
        dir
      )
    : undefined;
  const readme = useAsync(
    () => (readmePath ? loadFile(repo, ref, readmePath) : null),
    [version, readmePath],
    `${place}:${readmePath}`
  ).data;
  const licensePath = files?.files.find(({ path }) => /^(licen[cs]e|copying)(\.\w+)?$/i.test(path))?.path;
  const license = useAsync(
    async () => {
      if (!licensePath) return repo.license ?? null;
      const file = await loadFile(repo, ref, licensePath);
      return (
        (file.state === 'ok' && file.data.text && licenseOf(file.data.text)?.name) ||
        (repo.license ?? 'View license')
      );
    },
    [version, licensePath],
    place
  ).data;

  useEffect(() => {
    github.set(
      (s) => void (s.recent = [repo.fullName, ...s.recent.filter((n) => n !== repo.fullName)].slice(0, 12))
    );
  }, [repo.fullName]);

  const wrap = 'mx-auto w-full max-w-[1280px] px-4 py-5 @3xl:px-8';
  if (!git || (!tree.data && tree.loading)) return <Loading />;
  if (tree.data?.state === 'missing') return <NotFound />;
  if (!files)
    return (
      <div className={wrap}>
        <RepoTitle />
        <Unlisted ref_={ref} retry={tree.reload} />
      </div>
    );
  if (!files.files.length && repo.own && !files.tip)
    return (
      <div className={wrap}>
        <RepoTitle />
        <QuickSetup />
      </div>
    );
  if (dir && !files.files.some(({ path }) => path.startsWith(`${dir}/`))) return <NotFound />;
  const commits = log?.state === 'ok' ? log.data : undefined;
  const root = !dir;
  const readmeText = readme?.state === 'ok' ? readme.data.text : null;
  const openLicense = licensePath ? (): void => navigate(at(base, 'blob', ref, licensePath)) : undefined;
  return (
    <div className={wrap}>
      {root && <RepoTitle />}
      <div
        className={cn(
          'grid gap-6',
          root &&
            'mt-6 @5xl:grid-cols-[minmax(0,1fr)_272px] @5xl:grid-rows-[auto_1fr] @5xl:gap-x-10 @5xl:gap-y-0'
        )}
      >
        <div className='min-w-0 @5xl:row-span-2'>
          {root && <RecentPushes refs={git.refs} />}
          <div className='flex flex-wrap items-center gap-2'>
            <BranchMenu
              refs={git.refs}
              value={ref}
              onPick={(name) =>
                navigate(name === repo.defaultBranch && !dir ? base : at(base, 'tree', name, dir))
              }
            />
            {root ? (
              <>
                <A
                  to={`${base}/branches`}
                  className='hidden items-center gap-1.5 rounded-md px-2 py-1 text-sm text-(--c-fg2) hover:bg-(--c-hover) @2xl:flex'
                >
                  <Icon name='git-branch' />{' '}
                  <b className='font-semibold text-(--c-fg)'>{git.refs.branches.length}</b>{' '}
                  {git.refs.branches.length === 1 ? 'Branch' : 'Branches'}
                </A>
                <A
                  to={`${base}/tags`}
                  className='hidden items-center gap-1.5 rounded-md px-2 py-1 text-sm text-(--c-fg2) hover:bg-(--c-hover) @2xl:flex'
                >
                  <Icon name='tag' /> <b className='font-semibold text-(--c-fg)'>{git.refs.tags.length}</b>{' '}
                  {git.refs.tags.length === 1 ? 'Tag' : 'Tags'}
                </A>
              </>
            ) : (
              <Crumbs dir={dir} ref_={ref} />
            )}
            <span className='ml-auto flex min-w-0 items-center gap-2'>
              <GoToFile files={files.files} ref_={ref} className='hidden w-52 @3xl:flex' />
              {writable && git.isBranch && (
                <Dropdown
                  label='Add file'
                  trigger={
                    <Button caret aria-label='Add file'>
                      <span className='hidden @lg:inline'>Add file</span>
                      <Icon name='plus' className='@lg:hidden' />
                    </Button>
                  }
                  items={[
                    {
                      icon: <Icon name='plus' className='text-(--c-fg2)' />,
                      label: 'Create new file',
                      onSelect: () => navigate(at(base, 'new', ref, dir))
                    },
                    {
                      icon: <Icon name='upload' className='text-(--c-fg2)' />,
                      label: 'Upload files',
                      onSelect: () => navigate(at(base, 'upload', ref, dir))
                    }
                  ]}
                />
              )}
              {root && <CodeButton ref_={ref} files={files.files} />}
            </span>
          </div>
          {root && <AheadBehind ref_={ref} />}
          <FileTable tree={files} dir={dir} ref_={ref} latest={commits?.commits[0]} total={commits?.total} />
          {!repo.own && files.tip === null && (
            <p className='pt-2 text-xs text-(--c-fg2)'>
              There may be more files than these: GitHub does not give the whole list right now.
            </p>
          )}
          {readmePath && readmeText !== null && (
            <div ref={readmeRef}>
              <ReadmeBox
                path={readmePath}
                text={readmeText}
                ref_={ref}
                onEdit={
                  writable && git.isBranch ? () => navigate(at(base, 'edit', ref, readmePath)) : undefined
                }
                license={root && license && openLicense ? { name: license, open: openLicense } : undefined}
              />
            </div>
          )}
          {root && !readmePath && writable && (
            <div className='mt-4 rounded-md border border-(--c-line) px-6 py-10 text-center'>
              <Icon name='book' size={24} className='mx-auto text-(--c-fg2)' />
              <h3 className='mt-3 text-xl font-semibold'>Add a README</h3>
              <p className='mt-1 text-sm text-(--c-fg2)'>
                Help people interested in this repository understand your project.
              </p>
              <Button
                look='primary'
                className='mt-4'
                onClick={() => navigate(`${at(base, 'new', ref)}?filename=README.md`)}
              >
                Add a README
              </Button>
            </div>
          )}
        </div>
        {root && (
          <aside className='-order-1 border-b border-(--c-line-soft) pb-6 @5xl:order-none @5xl:border-0 @5xl:pb-0'>
            <About
              license={license ?? undefined}
              onReadme={
                readmePath ? () => readmeRef.current?.scrollIntoView({ behavior: 'smooth' }) : undefined
              }
              onLicense={openLicense}
            />
          </aside>
        )}
        {root && <AboutMore files={files.files} />}
      </div>
    </div>
  );
}

/** "repo / src / lib" */
export function Crumbs({ dir, ref_, file }: { dir: string; ref_: string; file?: string }): React.JSX.Element {
  const { repo, base } = useRepo();
  const parts = dir.split('/').filter(Boolean);
  return (
    <nav aria-label='Breadcrumbs' className='flex min-w-0 flex-wrap items-center gap-1 text-base'>
      <A
        to={ref_ === repo.defaultBranch ? base : at(base, 'tree', ref_)}
        className='font-semibold text-(--c-link) hover:underline'
      >
        {repo.name}
      </A>
      {parts.map((part, i) => (
        <span key={i} className='flex items-center gap-1'>
          <span className='text-(--c-fg2)'>/</span>
          {!file && i === parts.length - 1 ? (
            <b className='font-semibold'>{part}</b>
          ) : (
            <A
              to={at(base, 'tree', ref_, parts.slice(0, i + 1).join('/'))}
              className='text-(--c-link) hover:underline'
            >
              {part}
            </A>
          )}
        </span>
      ))}
      {file && (
        <span className='flex items-center gap-1'>
          <span className='text-(--c-fg2)'>/</span> <b className='font-semibold'>{file}</b>
        </span>
      )}
    </nav>
  );
}
