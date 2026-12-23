import { useEffect } from 'react';
import cn from 'clsx';
import { OverlayHost } from '@/os/surface';
import { restrictionOf } from '@/world/accounts';
import { useProjects, useRuns } from './engine/runs';
import { entityOf, SERVICE, useMe } from './engine/state';
import { Authorize, Entry, nextOf, SettingsPage } from './ui/account';
import { Home, Landing } from './ui/home';
import { Button, Empty } from './ui/kit';
import { ProjectOverview } from './ui/overview';
import { isRunTab, RunPage } from './ui/run';
import { Header, ProjectFrame } from './ui/shell';
import { RunsTable } from './ui/table';
import { STYLES, useWandbTheme } from './ui/theme';
import { Workspace } from './ui/workspace';
import type { SurfaceProps } from '@/contracts/module';
import type { SimAccount } from '@/contracts/identity';
import type { Crumb, Go } from './ui/shell';

function Redirect({ to, go }: { to: string; go: Go }): null {
  useEffect(() => go(to, { replace: true }), [to, go]);
  return null;
}

function NotFound({ go, what }: { go: Go; what: string }): React.JSX.Element {
  return (
    <div className='min-h-0 flex-1'>
      <Empty title={`${what} not found`}>
        <p>It does not exist, was deleted, or belongs to somebody else.</p>
        <Button className='mt-5' onClick={() => go('/')}>
          Go to your home page
        </Button>
      </Empty>
    </div>
  );
}

function Inside({ me, parts, go }: { me: SimAccount; parts: string[]; go: Go }): React.JSX.Element {
  const runs = useRuns();
  const projects = useProjects();
  const entity = entityOf(me);
  const [first, project, page, runId, tab] = parts;
  const crumb = (crumbs: Crumb[]) => (
    <Header go={go} crumbs={[{ label: 'Weights & Biases', to: '/' }, ...crumbs]} />
  );
  if (!first || first === 'home')
    return (
      <>
        {crumb([{ label: 'Home' }])}
        <Home me={me} go={go} />
      </>
    );
  if (first === 'settings')
    return (
      <>
        {crumb([{ label: 'Settings' }])}
        <SettingsPage me={me} go={go} />
      </>
    );
  if (first === 'authorize')
    return (
      <>
        {crumb([{ label: 'Authorize' }])}
        <Authorize go={go} />
      </>
    );
  if (first === 'runs') {
    // The address other apps know: only the id of the run, or of the job that made it.
    const run = runs.find(({ id }) => id === project);
    if (run)
      return <Redirect go={go} to={`/${entity}/${run.project}/runs/${run.id}${page ? `/${page}` : ''}`} />;
    return (
      <>
        {crumb([{ label: 'Run' }])}
        <NotFound go={go} what='Run' />
      </>
    );
  }
  if (first.toLowerCase() !== entity.toLowerCase())
    return (
      <>
        {crumb([{ label: first }])}
        <NotFound go={go} what='Page' />
      </>
    );
  if (!project || project === 'projects')
    return (
      <>
        {crumb([{ label: entity }, { label: 'Projects' }])}
        <Home me={me} go={go} all />
      </>
    );
  const base = `/${entity}/${project}`;
  const mine = runs.filter((run) => run.project === project);
  const known = projects.some(({ name }) => name === project);
  const run = page === 'runs' && runId ? mine.find(({ id }) => id === runId) : undefined;
  const trail: Crumb[] = [
    { label: entity, to: `/${entity}` },
    { label: 'Projects', to: `/${entity}` },
    { label: project, to: base },
    ...(run ? [{ label: 'Runs', to: `${base}/table` }, { label: run.name }] : [])
  ];
  if (!known)
    return (
      <>
        {crumb(trail)}
        <NotFound go={go} what='Project' />
      </>
    );
  return (
    <>
      {crumb(trail)}
      <ProjectFrame
        base={base}
        go={go}
        tab={
          page === 'overview'
            ? 'overview'
            : page === 'table' || (page === 'runs' && !runId)
              ? 'table'
              : runId
                ? null
                : 'workspace'
        }
      >
        {runId ? (
          run ? (
            <RunPage run={run} base={base} entity={entity} tab={isRunTab(tab) ? tab : 'charts'} go={go} />
          ) : (
            <NotFound go={go} what='Run' />
          )
        ) : page === 'overview' ? (
          <ProjectOverview
            key={project}
            project={project}
            entity={entity}
            runs={mine}
            onDeleted={() => go('/')}
          />
        ) : page === 'table' || page === 'runs' ? (
          <RunsTable project={project} base={base} runs={mine} go={go} />
        ) : (
          <Workspace project={project} base={base} runs={mine} go={go} />
        )}
      </ProjectFrame>
    </>
  );
}

export default function Wandb({ path, navigate }: SurfaceProps): React.JSX.Element {
  const theme = useWandbTheme();
  const me = useMe();
  const restriction = me && restrictionOf(SERVICE);
  const parts = path
    .split(/[?#]/)[0]
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
  const entry = parts[0] === 'login' || parts[0] === 'signup' ? parts[0] : null;
  return (
    <div
      className={cn(
        theme,
        'relative h-full overflow-hidden bg-(--w-page) font-source text-base tracking-[0.1px] text-(--w-text)'
      )}
      style={STYLES[theme]}
    >
      <OverlayHost>
        <div className='flex h-full flex-col'>
          {restriction && restriction.kind !== 'limited' ? (
            <>
              <Header go={navigate} crumbs={[{ label: 'Weights & Biases' }]} />
              <Empty title='This account is not available'>
                {restriction.reason} Write to support@wandb.com if you think this is a mistake.
              </Empty>
            </>
          ) : entry ? (
            me ? (
              <Redirect go={navigate} to={nextOf(path)} />
            ) : (
              <Entry mode={entry} go={navigate} next={nextOf(path)} />
            )
          ) : me ? (
            <Inside me={me} parts={parts} go={navigate} />
          ) : parts.length && parts[0] !== 'home' ? (
            <Redirect go={navigate} to={`/login?redirect=${encodeURIComponent(path)}`} />
          ) : (
            <>
              <Header go={navigate} crumbs={[]} />
              <Landing go={navigate} />
            </>
          )}
        </div>
      </OverlayHost>
    </div>
  );
}
