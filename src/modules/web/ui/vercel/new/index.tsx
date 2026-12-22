import { useState } from 'react';
import cn from 'clsx';
import { ArrowRight, FolderUp } from 'lucide-react';
import { openUrl } from '@/os/api';
import { pickFiles } from '@/ui/file-picker';
import {
  importFiles,
  importPublic,
  looksLikeToken,
  publicRepos,
  readRepoUrl,
  readUserName
} from '../engine/sources';
import { TEMPLATES } from '../templates';
import { Button, Input, ring, TextLink } from '../kit/controls';
import { FrameworkIcon, GitHubMark, Triangle } from '../kit/marks';
import { Card, Note } from '../kit/surface';
import { useTheme } from '../kit/theme';
import { useNav } from '../nav';
import { Configure, sourceQuery } from './configure';
import { CloneTemplate } from './clone';
import { GitHubRepos, PublicRepos } from './repos';
import { Success } from './success';
import { AskV0 } from './ask-v0';
import type { ReactNode } from 'react';
import type { PublicRepo, Source } from '../engine/sources';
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
  const [theirs, setTheirs] = useState<{ user: string; repos: PublicRepo[] } | null>(null);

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
          if (looksLikeToken(url)) {
            setUrl('');
            return setError(
              'That looks like a real GitHub key. It was not used and not kept. Never type a real key here: public repositories need none.'
            );
          }
          if (readRepoUrl(url)) return void run('url', () => importPublic(url));
          const user = readUserName(url);
          if (!user)
            return setError(
              'Enter the address of a GitHub repository, like https://github.com/vercel/next.js, or a GitHub user name.'
            );
          void run('url', async () => {
            const repos = await publicRepos(user);
            setTheirs({ user, repos });
            return null;
          });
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
          placeholder='Repo URL or user name'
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
      {theirs && (
        <PublicRepos
          {...theirs}
          busy={!!busy}
          onClose={() => setTheirs(null)}
          onPick={(repo) => void run('url', () => importPublic(`https://github.com/${repo.fullName}`))}
        />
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
          <AskV0 />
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
