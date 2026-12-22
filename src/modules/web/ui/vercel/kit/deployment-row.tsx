import { useState } from 'react';
import cn from 'clsx';
import { GitBranch, GitCommitHorizontal, MoreHorizontal, Upload } from 'lucide-react';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { RelativeTime } from '@/ui/format';
import { web } from '../../../engine';
import { launch } from '../engine/git';
import { vercel } from '../engine/state';
import { useNav } from '../nav';
import { Dropdown, IconButton, ring } from './controls';
import { Orb } from './marks';
import { BuildTime, shortId, Status, statusOf } from './status';
import { Modal, Pill } from './surface';
import type { Deployment, HostingProject } from '@/contracts/web';

export type Ask = 'rollback' | 'promote' | 'redeploy' | 'delete' | null;

/** Removes a deployment for good. The one in production stays. */
export function deleteDeployment(projectId: string, id: string): void {
  web.set((s) => {
    const project = s.projects[projectId];
    if (project && project.productionId !== id)
      project.deployments = project.deployments.filter((d) => d.id !== id);
    delete s.deployedEnv[id];
  });
}

const liveHosts = (project: HostingProject): string[] => [
  ...project.domains.filter(({ redirect }) => !redirect).map(({ name }) => name),
  project.defaultHost
];

/** Questions before something changes for visitors, with the domains it changes. */
export function DeploymentDialogs({
  project,
  deployment,
  ask,
  onClose
}: {
  project: HostingProject;
  deployment: Deployment;
  ask: Ask;
  onClose: () => void;
}): React.JSX.Element {
  const { go, project: page } = useNav();
  const current = project.deployments.find(({ id }) => id === project.productionId);
  const domains = (
    <>
      <p className='text-sm text-(--muted)'>
        The following Domains will point to {ask === 'redeploy' ? 'your new' : 'this'} Deployment:
      </p>
      <ul className='mt-2 space-y-1'>
        {liveHosts(project).map((host) => (
          <li key={host} className='font-medium break-all'>
            {host}
          </li>
        ))}
      </ul>
    </>
  );
  const target = deployment.target === 'preview' ? 'Preview' : 'Production';
  return (
    <>
      <Modal
        open={ask === 'redeploy'}
        onClose={onClose}
        title={target === 'Production' ? 'Redeploy to Production' : 'Redeploy'}
        text='You are about to create a new Deployment with the same source code as your current Deployment, but with the newest configuration from your Project Settings.'
        action='Redeploy'
        onAction={() => {
          onClose();
          launch(
            service('web').deploy(project.id, deployment.message, {
              redeployOf: deployment.id,
              target: deployment.target ?? 'production'
            })
          );
          go(page(project, 'deployments'));
        }}
      >
        {target === 'Production' && domains}
      </Modal>
      <Modal
        open={ask === 'rollback' || ask === 'promote'}
        onClose={onClose}
        title={ask === 'rollback' ? 'Instant Rollback' : 'Promote to Production'}
        text={
          ask === 'rollback'
            ? 'Production traffic goes back to this earlier Deployment at once, without a new build. Environment Variables stay as they were when it was built, and new Deployments are not assigned to your Production Domains until you undo it.'
            : 'This Deployment becomes the one your Production Domains serve.'
        }
        action={ask === 'rollback' ? 'Roll Back' : 'Promote to Production'}
        look={ask === 'rollback' ? 'warning' : 'primary'}
        onAction={() => {
          onClose();
          service('web').promote(project.id, deployment.id);
          toast(
            ask === 'rollback' ? 'Rolled back to an earlier deployment' : 'Deployment promoted to production'
          );
        }}
      >
        {current && ask === 'rollback' && (
          <dl className='mb-5 grid gap-3 rounded-lg p-4 shadow-[0_0_0_1px_var(--edge)]'>
            {[
              ['Current', current],
              ['Roll back to', deployment]
            ].map(([label, d]) => (
              <div key={label as string} className='grid grid-cols-[92px_1fr] gap-3'>
                <dt className='text-(--muted)'>{label as string}</dt>
                <dd className='min-w-0'>
                  <span className='block truncate font-medium'>{(d as Deployment).message}</span>
                  <span className='font-[family-name:var(--mono)] text-xs text-(--muted)'>
                    {shortId((d as Deployment).id)}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        )}
        {domains}
      </Modal>
      <Modal
        open={ask === 'delete'}
        onClose={onClose}
        title='Delete Deployment'
        text={`The deployment ${shortId(deployment.id)} and its address will stop working. This cannot be undone.`}
        action='Delete'
        look='danger'
        onAction={() => {
          onClose();
          deleteDeployment(project.id, deployment.id);
          toast('Deployment deleted');
        }}
      />
    </>
  );
}

export function DeploymentMenu({
  project,
  deployment
}: {
  project: HostingProject;
  deployment: Deployment;
}): React.JSX.Element {
  const { go, project: page } = useNav();
  const [ask, setAsk] = useState<Ask>(null);
  const status = statusOf(deployment);
  const isLive = project.productionId === deployment.id;
  const offline = vercel.use((s) => ({ cause: s.offline[project.id]?.cause })).cause;
  const running = status === 'Building' || status === 'Queued';
  const older = deployment.target !== 'preview';
  return (
    <>
      <Dropdown
        label={`Actions for ${shortId(deployment.id)}`}
        trigger={
          <IconButton label='Deployment actions'>
            <MoreHorizontal size={16} />
          </IconButton>
        }
        items={[
          status === 'Ready' &&
            !isLive &&
            !offline && {
              label: older ? 'Instant Rollback' : 'Promote',
              onSelect: () => setAsk(older ? 'rollback' : 'promote')
            },
          !running && { label: 'Redeploy', onSelect: () => setAsk('redeploy') },
          running && {
            label: 'Cancel Deployment',
            danger: true,
            onSelect: () => service('web').cancelDeployment(project.id, deployment.id)
          },
          'divider',
          { label: 'Inspect Deployment', onSelect: () => go(page(project, shortId(deployment.id))) },
          { label: 'View Source', onSelect: () => go(page(project, `${shortId(deployment.id)}/source`)) },
          !!deployment.host && {
            label: 'Copy URL',
            onSelect: () =>
              void copyText(`https://${deployment.host}`).then(() => toast('Copied URL to clipboard'))
          },
          status === 'Ready' &&
            !!deployment.host && {
              label: 'Visit',
              onSelect: () => openUrl(`https://${deployment.host}`, { newTab: true })
            },
          !isLive && !running && 'divider',
          !isLive && !running && { label: 'Delete', danger: true, onSelect: () => setAsk('delete') }
        ]}
      />
      <DeploymentDialogs project={project} deployment={deployment} ask={ask} onClose={() => setAsk(null)} />
    </>
  );
}

export const Origin = ({ deployment }: { deployment: Deployment }): React.JSX.Element =>
  deployment.branch ? (
    <span className='grid min-w-0 gap-1'>
      <span className='flex items-center gap-1.5 text-[13px]'>
        <GitBranch size={14} className='shrink-0 text-(--muted)' />
        <span className='truncate font-[family-name:var(--mono)]'>{deployment.branch}</span>
      </span>
      <span className='flex min-w-0 items-center gap-1.5 text-[13px] text-(--muted)'>
        <GitCommitHorizontal size={14} className='shrink-0' />
        {deployment.commit && (
          <span className='font-[family-name:var(--mono)]'>{deployment.commit.slice(0, 7)}</span>
        )}
        <span className='truncate'>{deployment.message}</span>
      </span>
    </span>
  ) : (
    <span className='flex min-w-0 items-center gap-1.5 text-[13px] text-(--muted)'>
      <Upload size={14} className='shrink-0' />
      <span className='truncate'>{deployment.message}</span>
      {deployment.by && <span className='shrink-0 @3xl:hidden'>by {deployment.by}</span>}
    </span>
  );

/** One line of a deployments list. */
export function DeploymentRow({
  project,
  deployment,
  named
}: {
  project: HostingProject;
  deployment: Deployment;
  /** Shows the project's name, in lists of the whole team. */
  named?: boolean;
}): React.JSX.Element {
  const { go, project: page, scope } = useNav();
  const isLive = project.productionId === deployment.id;
  return (
    <li className='flex items-center gap-3 px-4 py-3 not-first:border-t not-first:border-(--edge) hover:bg-(--hover)'>
      <button
        type='button'
        onClick={() => go(page(project, shortId(deployment.id)))}
        className={cn(
          ring,
          'grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded text-left @3xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.8fr)_minmax(0,1.6fr)_minmax(0,1.2fr)]'
        )}
      >
        <span className='min-w-0'>
          <span className='block truncate font-[family-name:var(--mono)] text-[13px] font-medium'>
            {named ? project.name : shortId(deployment.id)}
          </span>
          <span className='mt-1 flex items-center gap-1.5 text-[13px] text-(--muted)'>
            {deployment.target === 'preview' ? 'Preview' : 'Production'}
            {isLive && <Pill tone='blue'>Current</Pill>}
          </span>
        </span>
        <span className='justify-self-end @3xl:justify-self-start'>
          <Status deployment={deployment} />
          <span className='mt-1 block text-right text-[13px] text-(--muted) @3xl:pl-4.5 @3xl:text-left'>
            <BuildTime deployment={deployment} />
          </span>
        </span>
        <span className='col-span-full min-w-0 @3xl:col-span-1'>
          <Origin deployment={deployment} />
          <span className='mt-1.5 flex items-center gap-1.5 text-[13px] text-(--muted) @3xl:hidden'>
            <Orb seed={scope.account.id} src={scope.account.avatarUrl} size={16} />
            <RelativeTime at={deployment.createdAt} />
          </span>
        </span>
        <span className='hidden min-w-0 items-center justify-end gap-2 text-[13px] whitespace-nowrap text-(--muted) @3xl:flex'>
          <RelativeTime at={deployment.createdAt} /> by{' '}
          {deployment.by ?? scope.account.username ?? scope.account.displayName}
          <Orb
            seed={deployment.by ?? scope.account.id}
            src={deployment.by ? undefined : scope.account.avatarUrl}
          />
        </span>
      </button>
      <DeploymentMenu project={project} deployment={deployment} />
    </li>
  );
}
