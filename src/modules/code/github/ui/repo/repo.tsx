import { useMemo } from 'react';
import cn from 'clsx';
import { MINUTE, useNow } from '@/kernel/clock';
import { SimMark } from '@/ui/sim-mark';
import { levers } from '@/world/levers';
import { compact } from '../count';
import { holdOn } from '../../engine/held';
import { leads } from '../../engine/orgs';
import { isMine } from '../../engine/repos';
import { shielding } from '../../engine/protection';
import { findRepo, github, threads } from '../../engine/state';
import { useMe } from '../../engine/account';
import { loadRepo, viewOwn } from '../../data/source';
import { A, usePage } from '../context';
import { Header } from '../header';
import { Icon } from '../icon';
import { Blank, Button, Counter, Loading, Offline } from '../kit';
import { NotFound } from '../not-found';
import { useAsync, useChosenInView } from '../use';
import { ActionsPage } from './actions';
import { BranchesPage, TagsPage } from './branches';
import { CodePage } from './code';
import { CommitPage } from './commit';
import { CommitsPage } from './commits';
import { ComparePage } from './compare';
import { RepoProvider } from './context';
import { DeletePage, EditPage, UploadPage } from './edit';
import { FilePage } from './file';
import { InsightsPage } from './insights';
import { LabelsPage } from './labels';
import { NewIssuePage } from './new-issue';
import { ForksPage, StargazersPage } from './people';
import { ReleaseEditPage, ReleasesPage } from './releases';
import { openAlerts, SecurityPage } from './security';
import { SettingsPage } from './settings';
import { ThreadPage } from './thread';
import { ThreadsPage } from './threads';
import type { RepoView } from '../../data/source';
import type { IconName } from '../icon';
import type { RepoPage } from './context';

const ACTIVE: Record<string, string> = {
  issues: 'issues',
  labels: 'issues',
  pulls: 'pulls',
  pull: 'pulls',
  compare: 'pulls',
  actions: 'actions',
  security: 'security',
  graphs: 'insights',
  settings: 'settings'
};

function Tabs({ page, view }: { page: RepoPage; view: string }): React.JSX.Element {
  const { repo, base, mine } = page;
  const secrets = shielding.use(() => ({ open: openAlerts(repo.own?.volume) })).open;
  const tabs: { id: string; icon: IconName; label: string; to: string; count?: number }[] = [
    { id: 'code', icon: 'code', label: 'Code', to: base }
  ];
  if (repo.hasIssues)
    tabs.push({
      id: 'issues',
      icon: 'issue-opened',
      label: 'Issues',
      to: `${base}/issues`,
      count: repo.openIssues
    });
  tabs.push({
    id: 'pulls',
    icon: 'git-pull-request',
    label: 'Pull requests',
    to: `${base}/pulls`,
    count: repo.openPulls
  });
  if (repo.own) tabs.push({ id: 'actions', icon: 'play', label: 'Actions', to: `${base}/actions` });
  if (mine && repo.own)
    tabs.push({
      id: 'security',
      icon: 'shield',
      label: 'Security and quality',
      to: `${base}/security`,
      count: secrets
    });
  if (mine && repo.own)
    tabs.push({ id: 'insights', icon: 'graph', label: 'Insights', to: `${base}/graphs/traffic` });
  if (mine) tabs.push({ id: 'settings', icon: 'gear', label: 'Settings', to: `${base}/settings` });
  const active = ACTIVE[view] ?? 'code';
  const row = useChosenInView<HTMLElement>(active);
  return (
    <nav
      ref={row}
      aria-label='Repository'
      className='no-scrollbar relative flex h-12 shrink-0 gap-2 overflow-x-auto border-b border-(--c-line) bg-(--c-header) px-4'
    >
      {tabs.map(({ id, icon, label, to, count }) => (
        <A
          key={id}
          to={to}
          aria-current={id === active ? 'page' : undefined}
          className={cn(
            'relative flex h-12 shrink-0 items-center text-sm',
            id === active &&
              'font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-(--c-tab)'
          )}
        >
          <span className='flex h-8 items-center gap-2 rounded-md px-2 hover:bg-(--c-hover)'>
            <Icon name={icon} className='text-(--c-fg2)' /> {label}
            {!!count && <Counter>{count >= 5000 ? '5k+' : compact(count)}</Counter>}
          </span>
        </A>
      ))}
    </nav>
  );
}

const COUNTER = 'https://github.com/contact/dmca-counter-notice';
const POLICY =
  'https://docs.github.com/en/site-policy/content-removal-policies/guide-to-submitting-a-dmca-counter-notice';

function Removed({ repo }: { repo: RepoView }): React.JSX.Element {
  const removal = repo.own?.removal;
  const link = 'text-(--c-link) underline';
  if (removal?.reason === 'copyright')
    return (
      <div className='mx-auto w-full max-w-3xl p-6'>
        <Blank icon='alert' title='Repository unavailable due to DMCA takedown.'>
          <p>
            This repository is currently disabled due to a DMCA takedown notice. We have disabled public
            access to the repository. The notice has been{' '}
            {removal.noticeUrl ? (
              <A to={removal.noticeUrl} className={link}>
                publicly posted
              </A>
            ) : (
              'publicly posted'
            )}
            .
          </p>
          <p className='mt-4'>
            If you are the repository owner, and you believe that your repository was disabled as a result of
            mistake or misidentification, you have the right to file a{' '}
            <A to={COUNTER} className={link}>
              counter notice
            </A>{' '}
            and have the repository reinstated. Our help articles provide more details on our{' '}
            <A to={POLICY} className={link}>
              DMCA takedown policy and how to file a counter notice
            </A>
            . If you have any questions about the process or the risks in filing a counter notice, we suggest
            that you consult with a lawyer.
          </p>
        </Blank>
      </div>
    );
  return (
    <div className='mx-auto w-full max-w-3xl p-6'>
      <Blank icon='no-entry' title='This repository has been disabled.'>
        <p>
          Access to this repository has been disabled by GitHub Staff
          {removal?.reason === 'court'
            ? ' to comply with a court order'
            : removal?.reason === 'trademark'
              ? ' due to a violation of our trademark policy'
              : removal
                ? " due to a violation of GitHub's terms of service"
                : ''}
          .
          {removal?.noticeUrl && (
            <>
              {' '}
              <A to={removal.noticeUrl} className={link}>
                Read the {removal.reason === 'court' ? 'order' : 'notice'}
              </A>
              .
            </>
          )}
        </p>
        <p className='mt-4'>
          If you are the owner of the repository, you may reach out to{' '}
          <A to='https://support.github.com' className={link}>
            GitHub Support
          </A>{' '}
          for more information.
        </p>
      </Blank>
    </div>
  );
}

/** Real, but not as it is on the real GitHub any more. */
const Original = ({ repo }: { repo: RepoView }): React.JSX.Element => (
  <p className='border-b border-(--c-line-soft) px-4 py-2 text-center text-xs text-(--c-fg2)'>
    A real repository that was changed in this world ·{' '}
    <button
      type='button'
      className='cursor-pointer text-(--c-link) hover:underline'
      onClick={() => window.open(`https://github.com/${repo.change?.full}`, '_blank', 'noopener,noreferrer')}
    >
      View original on GitHub
    </button>
  </p>
);

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

function View({
  view,
  rest,
  query
}: {
  view: string;
  rest: string[];
  query: URLSearchParams;
}): React.JSX.Element {
  switch (view) {
    case '':
    case 'tree':
      return <CodePage rest={rest} />;
    case 'blob':
    case 'blame':
      return <FilePage rest={rest} blame={view === 'blame'} />;
    case 'edit':
      return <EditPage rest={rest} />;
    case 'new':
      return (
        <EditPage
          rest={rest}
          fresh
          suggested={query.get('filename') ?? ''}
          value={query.get('value') ?? undefined}
        />
      );
    case 'upload':
      return <UploadPage rest={rest} />;
    case 'delete':
      return <DeletePage rest={rest} />;
    case 'commits':
      return <CommitsPage rest={rest} page={Number(query.get('page') ?? 1)} />;
    case 'commit':
      return <CommitPage sha={rest[0] ?? ''} />;
    case 'branches':
      return <BranchesPage />;
    case 'tags':
      return <TagsPage />;
    case 'releases':
      return rest[0] === 'new' || rest[0] === 'edit' ? (
        <ReleaseEditPage tag={rest.slice(1).join('/')} suggested={query.get('tag') ?? ''} />
      ) : (
        <ReleasesPage tag={rest[0] === 'tag' ? rest.slice(1).join('/') : undefined} />
      );
    case 'compare':
      return <ComparePage range={rest.join('/')} />;
    case 'issues':
      return rest[0] === 'new' ? (
        <NewIssuePage query={query} />
      ) : rest[0] ? (
        <ThreadPage num={Number(rest[0])} tab='conversation' />
      ) : (
        <ThreadsPage kind='issue' query={query.get('q')} />
      );
    case 'pulls':
      return <ThreadsPage kind='pull' query={query.get('q')} />;
    case 'pull':
      return rest[0] === 'new' ? (
        <ComparePage range={rest.slice(1).join('/')} />
      ) : (
        <ThreadPage
          num={Number(rest[0])}
          tab={rest[1] === 'files' || rest[1] === 'commits' ? rest[1] : 'conversation'}
        />
      );
    case 'labels':
      return <LabelsPage />;
    case 'actions':
      return <ActionsPage rest={rest} />;
    case 'graphs':
      return <InsightsPage />;
    case 'stargazers':
      return <StargazersPage />;
    case 'forks':
    case 'network':
      return <ForksPage />;
    case 'security':
      return <SecurityPage rest={rest} />;
    case 'settings':
      return <SettingsPage section={rest[0] ?? 'general'} />;
    default:
      return <NotFound />;
  }
}

export function RepoScreen({
  owner,
  name,
  view,
  rest,
  query
}: {
  owner: string;
  name: string;
  view: string;
  rest: string[];
  query: URLSearchParams;
}): React.JSX.Element {
  const fullName = `${owner}/${name.replace(/\.git$/, '')}`;
  const account = useMe();
  const { navigate } = usePage();
  // Own repositories are read straight from the state, so every change shows at once.
  const state = github.use((s) => ({ repos: s.repos, stars: s.stars, watching: s.watching }));
  const { byId } = threads.use((s) => ({ byId: s.byId }));
  const now = useNow(MINUTE);
  const loaded = useAsync(
    () => loadRepo(fullName),
    [state.repos[fullName.toLowerCase()]?.key, state.stars, account?.id],
    fullName
  );
  const own = findRepo(fullName);
  const value = loaded.data?.state === 'ok' ? loaded.data.data : null;
  const repo = useMemo(
    () => (own && value ? viewOwn(own) : value),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- counts depend on the clock, stars and threads
    [own, value, now, byId, state]
  );
  const parts = rest.map(decode);
  levers.use((s) => s.holds);
  const locked = holdOn(owner);
  if (locked)
    return (
      <>
        <Header crumb={fullName} />
        <div className='mx-auto w-full max-w-3xl p-6'>
          <Blank icon='no-entry' title='This repository has been disabled.'>
            <p>
              Access to this repository has been disabled by GitHub Staff. If you are the owner of the
              repository, you may reach out to GitHub Support for more information.
            </p>
            <p className='mt-4'>
              GitHub: “{locked.said}” <SimMark provenance='simulated' />
            </p>
          </Blank>
        </div>
      </>
    );

  if (!repo) {
    if (loaded.loading)
      return (
        <>
          <Header crumb={fullName} />
          <Loading />
        </>
      );
    return (
      <>
        <Header />
        {loaded.data?.state === 'offline' ? (
          <div className='mx-auto w-full max-w-3xl p-6'>
            <Offline retry={loaded.reload} what={fullName} />
          </div>
        ) : (
          <NotFound />
        )}
      </>
    );
  }
  const mine = isMine(own, account) || (!!account && !!leads(repo.owner));
  const page: RepoPage = {
    repo,
    base: `/${repo.fullName}`,
    mine,
    writable: mine && !repo.archived && !own?.removal,
    version: own ? `${own.pushedAt}:${Object.values(own.pushes).join()}:${own.defaultBranch}` : '',
    reload: loaded.reload
  };
  const crumb = (
    <>
      <A to={`/${repo.owner}`} className='rounded px-1 font-normal hover:bg-(--c-hover)'>
        {repo.owner}
      </A>
      <span className='px-0.5 font-normal text-(--c-fg2)'>/</span>
      <A to={`/${repo.fullName}`} className='rounded px-1 hover:bg-(--c-hover)'>
        {repo.name}
      </A>
    </>
  );
  return (
    <RepoProvider value={page}>
      <Header crumb={crumb} plain />
      {!account && (
        <p className='shrink-0 truncate bg-(--c-header) px-5 pt-5 pb-1 text-sm font-semibold'>{crumb}</p>
      )}
      <Tabs page={page} view={view} />
      {own?.removal ? (
        <Removed repo={repo} />
      ) : (
        <>
          {repo.archived && (
            <div className='border-b border-(--c-line) bg-(--c-attention-bg) px-4 py-3 text-center text-sm'>
              This repository was archived by the owner. It is now read-only.
              {mine && (
                <Button size='sm' className='ml-3' onClick={() => navigate(`${page.base}/settings`)}>
                  Settings
                </Button>
              )}
            </div>
          )}
          {repo.change && <Original repo={repo} />}
          {view ? null : (
            <span
              hidden
              data-page-title={`GitHub - ${repo.fullName}${repo.description ? `: ${repo.description}` : ''}`}
            />
          )}
          <View view={view} rest={parts} query={query} />
        </>
      )}
    </RepoProvider>
  );
}
