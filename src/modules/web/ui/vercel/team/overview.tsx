import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, GitBranch, Globe, LayoutGrid, List, MoreHorizontal, Plus, Search } from 'lucide-react';
import { openUrl } from '@/os/api';
import { bytes, compact, RelativeTime } from '@/ui/format';
import { useProjects } from '../../../engine';
import { usePeriodUsage, usePlan } from '../engine/plan';
import { METERS } from '../engine/usage';
import { vercel } from '../engine/state';
import { Button, Dropdown, IconButton, Input, ring, TextLink } from '../kit/controls';
import { GitHubMark, ProjectIcon } from '../kit/marks';
import { shortId, Status } from '../kit/status';
import { Card, Empty, Note } from '../kit/surface';
import { AgentStart, openAgent } from '../agent';
import { publicHost, useNav } from '../nav';
import { Shell } from '../shell';
import type { HostingProject } from '@/contracts/web';

const amount = (unit: 'bytes' | 'count', n: number): string => (unit === 'bytes' ? bytes(n) : compact(n));

function UsageCard(): React.JSX.Element {
  const { go, team } = useNav();
  const { plan } = usePlan();
  const { used } = usePeriodUsage();
  return (
    <section>
      <h2 className='mb-3 font-medium'>Usage</h2>
      <Card className='p-1.5'>
        <div className='flex items-center justify-between px-2.5 py-2'>
          <span className='text-(--muted)'>{plan === 'pro' ? 'This billing period' : 'This month'}</span>
          <Button
            size='small'
            look={plan === 'pro' ? 'secondary' : 'primary'}
            onClick={() => go(team(plan === 'pro' ? 'usage' : 'settings/billing'))}
          >
            {plan === 'pro' ? 'View Usage' : 'Upgrade'}
          </Button>
        </div>
        {METERS.map(({ id, name, unit, included }) => {
          const share = Math.min(1, used[id] / included[plan]);
          return (
            <button
              key={id}
              type='button'
              onClick={() => go(team('usage'))}
              className={cn(
                ring,
                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left hover:bg-(--hover)'
              )}
            >
              <svg viewBox='0 0 20 20' className='size-4 -rotate-90' aria-hidden>
                <circle cx='10' cy='10' r='8' fill='none' strokeWidth='3' stroke='var(--fill)' />
                <circle
                  cx='10'
                  cy='10'
                  r='8'
                  fill='none'
                  strokeWidth='3'
                  strokeDasharray={`${share * 50.27} 50.27`}
                  stroke={share > 0.9 ? 'var(--red)' : share > 0.75 ? 'var(--amber)' : 'var(--blue)'}
                />
              </svg>
              <span className='min-w-0 flex-1 truncate'>{name}</span>
              <span className='text-[13px] text-(--muted) tabular-nums'>
                {amount(unit, used[id])} / {amount(unit, included[plan])}
              </span>
            </button>
          );
        })}
      </Card>
    </section>
  );
}

function RecentCard({ projects }: { projects: HostingProject[] }): React.JSX.Element {
  const { go, project: page } = useNav();
  const recent = projects
    .flatMap((project) => project.deployments.map((deployment) => ({ project, deployment })))
    .sort((a, b) => b.deployment.createdAt - a.deployment.createdAt)
    .slice(0, 4);
  return (
    <section>
      <h2 className='mb-3 font-medium'>Recent Deployments</h2>
      <Card className='p-1.5'>
        {!recent.length && (
          <p className='px-3 py-6 text-center leading-6 text-(--muted)'>
            Deployments of all your projects appear here.
          </p>
        )}
        {recent.map(({ project, deployment }) => (
          <button
            key={deployment.id}
            type='button'
            onClick={() => go(page(project, shortId(deployment.id)))}
            className={cn(ring, 'block w-full rounded-md px-2.5 py-2 text-left hover:bg-(--hover)')}
          >
            <span className='flex items-center justify-between gap-3'>
              <span className='truncate font-medium'>{deployment.message}</span>
              <span className='shrink-0 text-[13px] text-(--muted)'>
                <RelativeTime at={deployment.createdAt} />
              </span>
            </span>
            <span className='mt-1 flex items-center justify-between gap-3 text-[13px] text-(--muted)'>
              <span className='truncate'>{project.name}</span>
              <Status deployment={deployment} />
            </span>
          </button>
        ))}
      </Card>
    </section>
  );
}

function ProjectCard({ project, list }: { project: HostingProject; list: boolean }): React.JSX.Element {
  const { go, project: page } = useNav();
  const { repo, offline } = vercel.use((s) => ({
    repo: s.repos[project.id],
    offline: s.offline[project.id]?.cause
  }));
  const last = project.deployments[0];
  const host = publicHost(project);
  return (
    <div
      className={cn(
        'relative min-w-0 bg-(--card)',
        list
          ? 'flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 not-first:border-t not-first:border-(--edge)'
          : 'rounded-xl p-4 shadow-[0_0_0_1px_var(--edge)] transition-shadow hover:shadow-[0_0_0_1px_var(--faint)]'
      )}
    >
      <div className={cn('flex items-center gap-3', list ? 'min-w-0 flex-1 basis-56' : 'pr-8')}>
        <ProjectIcon project={project} />
        <div className='min-w-0'>
          <button
            type='button'
            onClick={() => go(page(project))}
            className={cn(
              ring,
              'block max-w-full truncate rounded-sm text-left font-medium after:absolute after:inset-0'
            )}
          >
            {project.name}
          </button>
          <button
            type='button'
            disabled={!project.productionId}
            onClick={() => openUrl(`https://${host}`, { newTab: true })}
            className={cn(
              ring,
              'relative z-1 block max-w-full truncate rounded-sm text-[13px] text-(--muted) enabled:hover:underline'
            )}
          >
            {offline ? 'Offline' : host}
          </button>
        </div>
      </div>
      {!list &&
        (repo ? (
          <span className='mt-4 inline-flex h-6 max-w-full items-center gap-1.5 rounded-full bg-(--hover) px-2.5 text-[13px]'>
            <GitHubMark size={14} />
            <span className='truncate'>{repo.fullName}</span>
          </span>
        ) : (
          <button
            type='button'
            onClick={() => go(page(project, 'settings/git'))}
            className={cn(
              ring,
              'relative z-1 mt-4 inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[13px] text-(--muted) shadow-[0_0_0_1px_var(--edge)] hover:text-(--ink)'
            )}
          >
            <GitHubMark size={14} />
            Connect Git Repository
          </button>
        ))}
      <div className={cn('min-w-0', list ? 'flex-1 basis-56' : 'mt-4')}>
        <p className='truncate'>{last?.message ?? 'No deployments yet'}</p>
        <p className='mt-0.5 flex items-center gap-1.5 text-[13px] text-(--muted)'>
          <RelativeTime at={last?.createdAt ?? project.createdAt} style='long' />
          {last?.branch && (
            <>
              on <GitBranch size={13} /> {last.branch}
            </>
          )}
        </p>
      </div>
      <div className={cn('z-1', list ? 'relative' : 'absolute top-3 right-3')}>
        <Dropdown
          label={`Actions for ${project.name}`}
          trigger={
            <IconButton label={`Actions for ${project.name}`}>
              <MoreHorizontal size={16} />
            </IconButton>
          }
          items={[
            {
              label: 'Visit with Browser',
              disabled: !project.productionId,
              onSelect: () => openUrl(`https://${host}`, { newTab: true })
            },
            { label: 'View Logs', onSelect: () => go(page(project, 'logs')) },
            { label: 'Manage Domains', onSelect: () => go(page(project, 'domains')) },
            { label: 'Settings', onSelect: () => go(page(project, 'settings')) }
          ]}
        />
      </div>
    </div>
  );
}

export function Overview(): React.JSX.Element {
  const { go, team } = useNav();
  const projects = useProjects();
  const { subscription } = usePlan();
  const { limited } = vercel.use((s) => ({
    limited: Object.values(s.offline).some(({ cause }) => cause === 'limits')
  }));
  const [query, setQuery] = useState('');
  const [list, setList] = useState(false);
  const found = projects
    .filter(({ name, domains }) =>
      [name, ...domains.map((d) => d.name)].some((text) => text.includes(query.trim().toLowerCase()))
    )
    .sort(
      (a, b) => (b.deployments[0]?.createdAt ?? b.createdAt) - (a.deployments[0]?.createdAt ?? a.createdAt)
    );
  // Nothing is here yet: the page is the question what it should become.
  if (!projects.length)
    return (
      <Shell active='overview' title='Overview' asking>
        <div className='text-sm @3xl:pt-12'>
          <AgentStart where='Overview, no project yet' onBegin={() => openAgent()} />
          <p className='mt-2 text-center text-(--muted)'>
            You have the code already?{' '}
            <TextLink onClick={() => go('/new')}>Import a repository or a folder</TextLink>
          </p>
        </div>
      </Shell>
    );
  return (
    <Shell active='overview' title='Overview'>
      <div className='flex items-center gap-2'>
        <Input
          type='search'
          value={query}
          size='large'
          before={<Search size={16} />}
          placeholder='Search Projects…'
          aria-label='Search projects'
          className='min-w-0 flex-1 text-sm!'
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className='flex h-10 items-center gap-1 rounded-md bg-(--card) p-1 shadow-[0_0_0_1px_var(--edge)]'>
          <IconButton
            label='Grid'
            aria-pressed={!list}
            className={cn(!list && 'bg-(--fill) text-(--ink)')}
            onClick={() => setList(false)}
          >
            <LayoutGrid size={16} />
          </IconButton>
          <IconButton
            label='List'
            aria-pressed={list}
            className={cn(list && 'bg-(--fill) text-(--ink)')}
            onClick={() => setList(true)}
          >
            <List size={16} />
          </IconButton>
        </div>
        <Dropdown
          label='Add new'
          trigger={
            <Button size='large' aria-label='Add new' className='text-sm!'>
              <span className='hidden @lg:inline'>Add New…</span>
              <Plus size={18} className='@lg:hidden' /> <ChevronDown size={16} className='hidden @lg:block' />
            </Button>
          }
          items={[
            { label: 'Project', icon: <Plus size={16} />, onSelect: () => go('/new') },
            { label: 'Domain', icon: <Globe size={16} />, onSelect: () => go('/domains') }
          ]}
        />
      </div>
      {subscription?.status === 'past_due' && (
        <Note
          kind='error'
          className='mt-5'
          action={
            <Button size='small' look='secondary' onClick={() => go(team('settings/billing'))}>
              Update Payment Method
            </Button>
          }
        >
          We could not charge your payment method for Vercel Pro. We try again in the next days.
        </Note>
      )}
      {limited && (
        <Note
          kind='warning'
          className='mt-5'
          action={
            <Button size='small' onClick={() => go(team('settings/billing'))}>
              Upgrade to Pro
            </Button>
          }
        >
          Your Hobby account has used up an included amount this month. Your projects are paused until the
          next month or until you upgrade.
        </Note>
      )}
      <div className='mt-6 grid grid-cols-[minmax(0,1fr)] gap-8 @4xl:grid-cols-[320px_minmax(0,1fr)]'>
        <div className='order-2 grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-8 @4xl:order-1'>
          <UsageCard />
          <RecentCard projects={projects} />
        </div>
        <section className='order-1 min-w-0 @4xl:order-2'>
          <h2 className='mb-3 font-medium'>Projects</h2>
          {!found.length ? (
            <Empty
              icon={<Search size={24} />}
              title='No Results Found'
              action={
                <Button look='secondary' onClick={() => setQuery('')}>
                  Clear Search
                </Button>
              }
            >
              Your search for “{query}” did not return any projects.
            </Empty>
          ) : list ? (
            <Card className='overflow-hidden'>
              {found.map((project) => (
                <ProjectCard key={project.id} project={project} list />
              ))}
            </Card>
          ) : (
            <div className='grid grid-cols-[minmax(0,1fr)] gap-4 @2xl:grid-cols-2'>
              {found.map((project) => (
                <ProjectCard key={project.id} project={project} list={false} />
              ))}
            </div>
          )}
        </section>
      </div>
    </Shell>
  );
}
