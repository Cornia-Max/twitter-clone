import { useEffect, useState } from 'react';
import cn from 'clsx';
import { ArrowRight, FolderUp, Lock, Search } from 'lucide-react';
import { openUrl } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { pickFiles } from '@/ui/file-picker';
import { timeAgo } from '@/ui/format';
import { importFiles, importPublic, ownRepos, readRepoUrl } from '../engine/sources';
import { TEMPLATES } from '../templates';
import { Button, Input, ring, TextLink } from '../kit/controls';
import { FrameworkIcon, GitHubMark, Triangle } from '../kit/marks';
import { Card, Note, Skeleton } from '../kit/surface';
import { useTheme } from '../kit/theme';
import { useNav } from '../nav';
import { Configure, sourceQuery } from './configure';
import { CloneTemplate } from './clone';
import { Success } from './success';
import type { ReactNode } from 'react';
import type { OwnRepo, Source } from '../engine/sources';
import type { Template } from '../templates';
import type { Route } from '../../shared/route';

/** The page around everything that creates a project. */
export function NewFrame({
  children,
  onBack
}: {
  children: ReactNode;
  onBack?: () => void;
}): React.JSX.Element {
  const theme = useTheme();
  const { go, team } = useNav();
  return (
    <div
      data-page-title='New Project – Vercel'
      className={cn(theme, '@container flex h-full flex-col bg-(--page) text-sm')}
    >
      <header className='flex h-16 shrink-0 items-center gap-4 border-b border-(--edge) px-4 @3xl:px-6'>
        <button
          type='button'
          aria-label='Overview'
          className={cn(ring, 'rounded-sm')}
          onClick={() => go(team())}
        >
          <Triangle size={20} />
        </button>
        <span className='text-xl font-light text-(--edge)'>/</span>
        <span className='font-medium'>New Project</span>
        <Button look='secondary' size='small' className='ml-auto' onClick={onBack ?? (() => go(team()))}>
          {onBack ? 'Back' : 'Cancel'}
        </Button>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <main className='mx-auto w-full max-w-[1100px] px-4 py-8 @3xl:px-6 @3xl:py-12'>{children}</main>
      </div>
    </div>
  );
}

function GitHubRepos({
  onPick,
  busy
}: {
  onPick: (repo: OwnRepo) => void;
  busy: boolean;
}): React.JSX.Element {
  const account = useAccount('github');
  const [repos, setRepos] = useState<OwnRepo[]>();
  const [query, setQuery] = useState('');
  useEffect(() => {
    let alive = true;
    void ownRepos().then((list) => alive && setRepos(list));
    return () => {
      alive = false;
    };
  }, [account?.id]);
  if (!account)
    return (
      <div className='grid justify-items-center gap-5 rounded-lg px-4 py-10 text-center shadow-[0_0_0_1px_var(--edge)]'>
        <p className='max-w-64 leading-6 text-(--muted)'>
          Sign in to GitHub in this browser to import one of your repositories.
        </p>
        <Button
          icon={<GitHubMark size={18} />}
          onClick={() => openUrl('https://github.com/login', { preferApp: true })}
        >
          Continue with GitHub
        </Button>
      </div>
    );
  const found = repos?.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <div className='grid gap-2 @md:grid-cols-2'>
        <span className='flex h-9 items-center gap-2 rounded-md px-3 shadow-[0_0_0_1px_var(--edge)]'>
          <GitHubMark /> <span className='truncate'>{account.username}</span>
        </span>
        <Input
          type='search'
          value={query}
          before={<Search size={15} />}
          placeholder='Search…'
          aria-label='Search repositories'
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <ul className='mt-4 rounded-lg shadow-[0_0_0_1px_var(--edge)]'>
        {!found &&
          [0, 1, 2].map((i) => (
            <li key={i} className='p-4 not-first:border-t not-first:border-(--edge)'>
              <Skeleton className='h-5 w-40' />
            </li>
          ))}
        {found?.slice(0, 8).map((repo) => (
          <li
            key={repo.fullName}
            className='flex h-14 items-center gap-3 px-4 not-first:border-t not-first:border-(--edge)'
          >
            <GitHubMark size={18} />
            <span className='min-w-0 truncate font-medium'>{repo.name}</span>
            {repo.private && <Lock size={13} className='shrink-0 text-(--faint)' />}
            {repo.changedAt > 0 && (
              <span className='shrink-0 text-(--muted)'>· {timeAgo(repo.changedAt)}</span>
            )}
            <Button size='small' className='ml-auto' disabled={busy} onClick={() => onPick(repo)}>
              Import
            </Button>
          </li>
        ))}
        {found && !found.length && (
          <li className='px-4 py-8 text-center leading-6 text-(--muted)'>
            {repos?.length
              ? `No repository matches “${query}”.`
              : 'There are no repositories on this account yet.'}
          </li>
        )}
      </ul>
    </>
  );
}

export function TemplateCard({
  template,
  onOpen
}: {
  template: Template;
  onOpen: () => void;
}): React.JSX.Element {
  const [paper, ink] = template.tint;
  return (
    <button
      type='button'
      onClick={onOpen}
      className={cn(
        ring,
        'flex flex-col overflow-hidden rounded-xl bg-(--card) text-left shadow-[0_0_0_1px_var(--edge)] hover:shadow-[0_0_0_1px_var(--faint)]'
      )}
    >
      <span className='block w-full border-b border-(--edge) px-5 pt-5' style={{ background: paper }}>
        <span className='block h-24 overflow-hidden rounded-t-md px-4 pt-4 shadow-[0_0_0_1px_rgb(128_128_128/0.35)]'>
          <span className='block h-2 w-10 rounded-full' style={{ background: ink }} />
          <span className='mt-4 block h-3.5 w-4/5 rounded-sm opacity-85' style={{ background: ink }} />
          <span className='mt-2 block h-3.5 w-3/5 rounded-sm opacity-85' style={{ background: ink }} />
          <span className='mt-4 block h-4 w-14 rounded-sm opacity-40' style={{ background: ink }} />
        </span>
      </span>
      <span className='block w-full p-4'>
        <span className='flex items-center gap-2 font-medium'>
          <span className='min-w-0 flex-1 truncate'>{template.name}</span>
          <FrameworkIcon name={template.framework} size={18} />
        </span>
        <span className='mt-1.5 block leading-5 text-(--muted)'>{template.description}</span>
      </span>
    </button>
  );
}

function Start(): React.JSX.Element {
  const { go } = useNav();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<'url' | 'files' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = (source: Source): void => go(`/new?${sourceQuery(source)}`);
  const run = async (kind: 'url' | 'files', work: () => Promise<Source | null>): Promise<void> => {
    setError(null);
    setBusy(kind);
    try {
      const source = await work();
      if (source) open(source);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That did not work. Try again.');
    }
    setBusy(null);
  };

  return (
    <NewFrame>
      <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.04em] @3xl:text-[40px] @3xl:leading-12'>
        Let’s build something new
      </h1>
      <form
        className='mt-6 flex gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          if (!readRepoUrl(url))
            return setError('Enter the URL of a GitHub repository, like https://github.com/vercel/next.js.');
          void run('url', () => importPublic(url));
        }}
      >
        <Input
          size='large'
          value={url}
          type='text'
          inputMode='url'
          autoCapitalize='off'
          spellCheck={false}
          before={<GitHubMark />}
          aria-label='Git repository URL'
          placeholder='Enter a Git repository URL to deploy…'
          className='flex-1'
          onChange={(event) => {
            setError(null);
            setUrl(event.target.value);
          }}
        />
        <Button type='submit' size='large' busy={busy === 'url'} disabled={!url.trim() || !!busy}>
          Continue
        </Button>
      </form>
      {error && (
        <Note kind='error' className='mt-4'>
          {error}
        </Note>
      )}
      <div className='mt-8 grid gap-6 @3xl:grid-cols-2'>
        <div className='grid content-start gap-6'>
          <Card className='p-5 @3xl:p-6'>
            <h2 className='mb-4 text-xl font-semibold tracking-[-0.02em]'>Import Git Repository</h2>
            <GitHubRepos
              busy={!!busy}
              onPick={(repo) =>
                open({
                  volume: repo.volume,
                  root: '/',
                  name: repo.name,
                  repo: { fullName: repo.fullName, branch: repo.branch }
                })
              }
            />
          </Card>
          <Card className='flex flex-wrap items-center gap-4 p-5 @3xl:p-6'>
            <div className='min-w-0 flex-1 basis-52'>
              <h2 className='font-medium'>Upload a folder or .zip</h2>
              <p className='mt-1 leading-6 text-(--muted)'>
                For a site without Git. You can upload a new version later.
              </p>
            </div>
            <Button
              look='secondary'
              busy={busy === 'files'}
              disabled={!!busy}
              icon={<FolderUp size={16} />}
              onClick={() =>
                void run('files', async () => {
                  const files = await pickFiles({ directory: true, title: 'Choose a folder or .zip' });
                  return files.length ? importFiles(files) : null;
                })
              }
            >
              Upload
            </Button>
          </Card>
        </div>
        <section>
          <div className='mb-4 flex items-center justify-between'>
            <h2 className='text-xl font-semibold tracking-[-0.02em]'>Clone Template</h2>
            <TextLink
              className='inline-flex items-center gap-1 text-(--soft)'
              onClick={() => openUrl('https://vercel.com/templates')}
            >
              Browse All <ArrowRight size={14} />
            </TextLink>
          </div>
          <div className='grid gap-4 @lg:grid-cols-2'>
            {TEMPLATES.map((template) => (
              <TemplateCard
                key={template.id}
                template={template}
                onOpen={() => go(`/new/clone?template=${template.id}`)}
              />
            ))}
          </div>
        </section>
      </div>
    </NewFrame>
  );
}

/** `/new`, `/new?volume=…`, `/new/clone?template=…`, `/new/success?project=…` */
export function NewProject({ route }: { route: Route }): React.JSX.Element {
  const [, page] = route.segments;
  const { query } = route;
  if (page === 'success') return <Success id={query.get('project') ?? ''} />;
  if (query.get('template') || query.get('repository-url')) return <CloneTemplate query={query} />;
  const volume = query.get('volume');
  if (volume)
    return (
      <Configure
        key={query.toString()}
        source={{
          volume,
          root: query.get('root') || '/',
          name: query.get('name') || 'my-project',
          ...(query.get('repo') && {
            repo: { fullName: query.get('repo')!, branch: query.get('branch') || 'main' }
          }),
          from: query.get('from') ?? undefined
        }}
        ask={query.get('ask')}
      />
    );
  return <Start />;
}
