import { useEffect } from 'react';
import { signOut, useAccount } from '@/world/accounts';
import { useProjects } from '../../engine';
import { RealPage } from '../shared/real-page';
import { readRoute, safeNext } from '../shared/route';
import { Device, Login, Suspended } from './auth';
import { DomainPage, DomainShop, TeamDomains } from './domains/team';
import { ProjectDomains } from './domains/project';
import { SERVICE, useScope } from './engine/state';
import { Button } from './kit/controls';
import { shortId } from './kit/status';
import { Empty, PageTitle, PillTabs } from './kit/surface';
import { Landing } from './landing';
import { NavContext, useNav } from './nav';
import { NewProject } from './new';
import { AnalyticsPage } from './project/analytics';
import { DeploymentPage } from './project/deployment';
import { FirewallPage } from './project/firewall';
import { LogsPage } from './project/logs';
import { ProjectOverview } from './project/overview';
import { ProjectSettings } from './settings/project';
import { TeamSettings } from './settings/team';
import { Shell } from './shell';
import { DeploymentList } from './team/deployments';
import { Overview } from './team/overview';
import { SupportPage } from './team/support';
import { UsagePage } from './team/usage';
import { Search } from 'lucide-react';
import type { SurfaceProps } from '@/contracts/module';
import type { HostingProject } from '@/contracts/web';
import type { Nav } from './nav';
import type { DeploymentTab } from './project/deployment';
import type { Route } from '../shared/route';

const OWN = /^\/(login|signup|new|dashboard|domains|support|oauth|account)(\/|$)/;

/** Addresses of the real site that lead into the simulated product. */
function inside(target: URL): string | null {
  if (!/^(www\.)?vercel\.com$/.test(target.hostname)) return null;
  return target.pathname === '/' ? '/home' : target.pathname + target.search;
}

function ProjectPage({
  project,
  route: { segments, query }
}: {
  project: HostingProject;
  route: Route;
}): React.JSX.Element {
  const { go, project: page } = useNav();
  const [, , section = '', sub] = segments;
  switch (section) {
    case '':
      return (
        <Shell project={project} active='overview' title={project.name}>
          <ProjectOverview key={project.id} project={project} />
        </Shell>
      );
    case 'deployments':
      return (
        <Shell project={project} active='deployments' title={`Deployments – ${project.name}`}>
          <div className='grid gap-6'>
            <PageTitle title='Deployments' />
            <div>
              <DeploymentList project={project} />
            </div>
          </div>
        </Shell>
      );
    case 'logs':
      return (
        <Shell project={project} active='logs' title={`Logs – ${project.name}`} wide>
          <LogsPage key={project.id} project={project} level={query.get('level')} />
        </Shell>
      );
    case 'analytics':
      return (
        <Shell project={project} active='analytics' title={`Analytics – ${project.name}`}>
          <AnalyticsPage key={project.id} project={project} />
        </Shell>
      );
    case 'firewall':
      return (
        <Shell project={project} active='firewall' title={`Firewall – ${project.name}`}>
          <FirewallPage key={project.id} project={project} />
        </Shell>
      );
    case 'domains':
      return (
        <Shell project={project} active='domains' title={`Domains – ${project.name}`}>
          <ProjectDomains project={project} titled />
        </Shell>
      );
    case 'settings':
      return (
        <Shell project={project} active='settings' title={`Settings – ${project.name}`}>
          <ProjectSettings project={project} tab={sub} />
        </Shell>
      );
    default: {
      const tab: DeploymentTab = sub === 'source' || sub === 'resources' ? sub : 'deployment';
      const id = section.startsWith('dpl_') ? shortId(section) : section;
      return (
        <Shell
          project={project}
          active='deployments'
          title={`${project.name} – Deployment`}
          crumbs={
            <span className='flex min-w-0 items-center gap-2 text-(--muted)'>
              <button
                type='button'
                className='hidden hover:text-(--ink) @lg:block'
                onClick={() => go(page(project, 'deployments'))}
              >
                Deployments
              </button>
              <span className='hidden text-(--edge) @lg:block'>/</span>
              <span className='truncate font-[family-name:var(--mono)] text-[13px] text-(--ink)'>{id}</span>
            </span>
          }
          tabs={
            <PillTabs
              label='Deployment'
              value={tab}
              onChange={(next) => go(page(project, next === 'deployment' ? id : `${id}/${next}`))}
              tabs={[
                { id: 'deployment', label: 'Deployment' },
                { id: 'resources', label: 'Resources' },
                { id: 'source', label: 'Source' }
              ]}
            />
          }
        >
          <DeploymentPage project={project} id={id} tab={tab} />
        </Shell>
      );
    }
  }
}

function TeamPage({ route: { segments } }: { route: Route }): React.JSX.Element {
  const [, , section, sub] = segments;
  switch (section) {
    case 'deployments':
      return (
        <Shell active='deployments' title='Deployments'>
          <div className='grid gap-6'>
            <PageTitle title='Deployments' />
            <div>
              <DeploymentList />
            </div>
          </div>
        </Shell>
      );
    case 'domains':
      return (
        <Shell active='domains' title='Domains'>
          {sub ? <DomainPage key={sub} name={sub} /> : <TeamDomains />}
        </Shell>
      );
    case 'usage':
      return (
        <Shell active='usage' title='Usage'>
          <UsagePage />
        </Shell>
      );
    case 'settings':
      return (
        <Shell active='settings' title='Settings'>
          <TeamSettings tab={sub} />
        </Shell>
      );
    default:
      return <Overview />;
  }
}

function Redirect({ to, go }: { to: string; go: Nav['go'] }): null {
  useEffect(() => go(to, { replace: true }));
  return null;
}

export default function Vercel({ path, surface, navigate }: SurfaceProps): React.JSX.Element {
  const account = useAccount(SERVICE);
  const scope = useScope();
  const projects = useProjects();
  const route = readRoute(path);
  const { segments, query } = route;
  const [first = '', second] = segments;
  const go: Nav['go'] = (to, options) => navigate(to, options);
  const home = scope ? `/${scope.slug}` : '/login';
  const next = safeNext(query.get('next'), home);

  if (first === 'home' || (!first && !account && surface === 'web'))
    return <Landing go={go} signedIn={!!account} />;
  if (first === 'login' || first === 'signup')
    return account ? (
      <Redirect to={next === '/login' ? '/' : next} go={go} />
    ) : (
      <Login
        key={first}
        mode={first}
        inApp={surface === 'app'}
        next={next}
        arrived={query.get('with') === 'github'}
        go={(to) =>
          go(
            query.get('next') && /^\/(login|signup)$/.test(to) ? `${to}?next=${encodeURIComponent(next)}` : to
          )
        }
        onDone={() => go(query.get('next') ? next : '/', { replace: true })}
      />
    );

  if (scope && first && first === account?.username && first !== scope.slug)
    return <Redirect to={path.replace(`/${first}`, `/${scope.slug}`)} go={go} />;
  const ours =
    !first || OWN.test(`/${first}/`) || first === 'project' || first === scope?.slug || surface === 'app';
  if (!ours)
    return (
      <RealPage
        url={`https://vercel.com${path}`}
        inside={inside}
        navigate={go}
        otherwise={<Landing go={go} signedIn={!!account} />}
      />
    );
  if (!account || !scope)
    return first ? (
      <Redirect to={`/login?next=${encodeURIComponent(path)}`} go={go} />
    ) : (
      <Login mode='login' inApp={surface === 'app'} go={go} onDone={() => go('/', { replace: true })} />
    );

  const { restriction } = account;
  if (restriction && (restriction.kind === 'suspended' || restriction.kind === 'banned'))
    return (
      <Suspended
        reason={restriction.reason}
        since={restriction.since}
        final={restriction.kind === 'banned'}
        go={go}
        onSignOut={() => {
          signOut(SERVICE);
          go('/login', { replace: true });
        }}
      />
    );

  const nav: Nav = {
    scope,
    inApp: surface === 'app',
    go,
    team: (page) => (page ? `/${scope.slug}/~/${page}` : `/${scope.slug}`),
    project: ({ name }, page) => `/${scope.slug}/${encodeURIComponent(name)}${page ? `/${page}` : ''}`
  };

  const content = (): React.JSX.Element => {
    if (!first) return <Overview />;
    if (first === 'new') return <NewProject route={route} />;
    if (first === 'oauth')
      return <Device code={query.get('user_code') ?? ''} name={account.displayName} go={go} />;
    if (first === 'support')
      return (
        <Shell active='support' title='Support'>
          <SupportPage />
        </Shell>
      );
    if (first === 'domains')
      return (
        <Shell active='domains' title='Find a Domain'>
          <DomainShop query={query.get('q') ?? ''} projectId={query.get('project')} />
        </Shell>
      );
    if (first === 'account') return <Redirect to={nav.team('settings/account')} go={go} />;
    if (first === 'dashboard') return <Redirect to={nav.team(segments.slice(1).join('/'))} go={go} />;
    if (first === 'project') {
      const project = projects.find(({ id, name }) => id === second || name === second);
      return (
        <Redirect to={project ? nav.project(project, segments.slice(2).join('/')) : nav.team()} go={go} />
      );
    }
    if (!second) return <Overview />;
    if (second === '~') return <TeamPage route={route} />;
    const project = projects.find(({ name }) => name === second);
    if (project) return <ProjectPage project={project} route={route} />;
    return (
      <Shell active='' title='404'>
        <Empty
          icon={<Search size={24} />}
          title='404: This page could not be found.'
          action={
            <Button look='secondary' onClick={() => go(nav.team())}>
              Go to Dashboard
            </Button>
          }
        >
          The project may have been renamed or deleted.
        </Empty>
      </Shell>
    );
  };
  return <NavContext value={nav}>{content()}</NavContext>;
}
