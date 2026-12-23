import { useState } from 'react';
import cn from 'clsx';
import { ArrowRight, ExternalLink, FolderUp, GitBranch, GitCommitHorizontal, RotateCcw } from 'lucide-react';
import { DAY } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { openUrl, toast } from '@/os/api';
import { pickFiles } from '@/ui/file-picker';
import { compact, RelativeTime } from '@/ui/format';
import { useRuntimeLogs, useTraffic } from '../../../engine';
import { deployNow, launch } from '../engine/git';
import { bringBack } from '../engine/offline';
import { isOwnCopy, replaceFiles } from '../engine/sources';
import { vercel } from '../engine/state';
import { Button, ring, TextLink } from '../kit/controls';
import { DeploymentDialogs, DeploymentRow } from '../kit/deployment-row';
import { GitHubMark, Orb } from '../kit/marks';
import { SitePreview } from '../kit/preview';
import { shortId, Status, statusOf } from '../kit/status';
import { Card, Empty, Note, PageTitle, Pill } from '../kit/surface';
import { publicHost, useNav } from '../nav';
import { ProjectConnect } from '../new/connect';
import { useChatOf } from '../../v0/use';
import type { ReactNode } from 'react';
import type { Ask } from '../kit/deployment-row';
import type { HostingProject } from '@/contracts/web';
import type { Offline } from '../engine/state';

export const OFFLINE_TEXT: Record<Offline['cause'], string> = {
  paused: 'You paused this project. Visitors see “503: DEPLOYMENT_PAUSED”.',
  limits: 'This project is paused because your Hobby account has used up an included amount this month.',
  rules: 'This project was disabled because it breaks our Terms of Service.',
  copyright: 'This project was disabled after a copyright notice (DMCA).',
  trademark: 'This project was disabled after a trademark complaint.',
  court: 'This project was disabled because of a court order.'
};

export function OfflineNote({ project }: { project: HostingProject }): React.JSX.Element | null {
  const { go, team } = useNav();
  const { offline } = vercel.use((s) => ({ offline: s.offline[project.id] }));
  if (!offline) return null;
  const { cause, by, noticeUrl } = offline;
  return (
    <Note
      kind={cause === 'paused' ? 'warning' : 'error'}
      className='mb-6'
      action={
        cause === 'paused' ? (
          <Button size='small' look='secondary' onClick={() => bringBack(project.id)}>
            Resume Project
          </Button>
        ) : cause === 'limits' ? (
          <Button size='small' onClick={() => go(team('settings/billing'))}>
            Upgrade to Pro
          </Button>
        ) : (
          <Button size='small' look='secondary' onClick={() => go('/support')}>
            Contact Support
          </Button>
        )
      }
    >
      {OFFLINE_TEXT[cause]} {by && `Requested by ${by}. `}
      {noticeUrl && <TextLink onClick={() => openUrl(noticeUrl)}>Read the notice</TextLink>}
    </Note>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <div className='min-w-0'>
    <dt className='text-[13px] text-(--muted)'>{label}</dt>
    <dd className='mt-1 min-w-0'>{children}</dd>
  </div>
);

export function ProjectOverview({ project }: { project: HostingProject }): React.JSX.Element {
  const { go, project: page, scope } = useNav();
  const [ask, setAsk] = useState<Ask>(null);
  const [busy, setBusy] = useState(false);
  const { repo, offline } = vercel.use((s) => ({
    repo: s.repos[project.id],
    offline: s.offline[project.id]
  }));
  const { totals } = useTraffic(project.id, 7 * DAY, 7);
  const errors = useRuntimeLogs(project.id).filter(({ level }) => level === 'error');
  const live = project.deployments.find(({ id }) => id === (project.productionId ?? offline?.productionId));
  const latest = project.deployments[0];
  const host = publicHost(project);
  const newest = project.deployments.find((d) => d.target !== 'preview' && d.readyAt);
  const previous = project.deployments.find(
    (d) => d.id !== live?.id && d.target !== 'preview' && statusOf(d) === 'Ready'
  );

  const chat = useChatOf(project.id);

  const upload = async (): Promise<void> => {
    const files = await pickFiles({ directory: true, title: 'Choose the new version' });
    if (!files.length) return;
    setBusy(true);
    try {
      await replaceFiles(project.volume, files);
      launch(deployNow(project.id, 'Uploaded from phone'));
    } catch (error) {
      toast(error instanceof Error ? error.message : 'The files could not be read');
    }
    setBusy(false);
  };

  return (
    <>
      <OfflineNote project={project} />
      <PageTitle title={project.name}>
        {repo ? (
          <Button
            look='secondary'
            icon={<GitHubMark />}
            onClick={() => openUrl(`https://github.com/${repo.fullName}`, { preferApp: true })}
          >
            Repository
          </Button>
        ) : (
          isOwnCopy(project.volume) && (
            <Button look='secondary' busy={busy} icon={<FolderUp size={16} />} onClick={() => void upload()}>
              Upload New Version
            </Button>
          )
        )}
        <Button look='secondary' onClick={() => go(page(project, 'domains'))}>
          Domains
        </Button>
        <Button
          disabled={!project.productionId}
          icon={<ExternalLink size={16} />}
          onClick={() => openUrl(`https://${host}`, { newTab: true })}
        >
          Visit
        </Button>
      </PageTitle>
      <div className='mt-6 empty:hidden'>
        <ProjectConnect project={project} missingOnly />
      </div>

      {project.rolledBack && newest && (
        <div className='mt-6 flex flex-wrap items-center gap-3 rounded-lg bg-(--amber-soft) px-4 py-3 text-(--amber-ink)'>
          <p className='min-w-0 flex-[1_1_16rem] leading-6'>
            Production was rolled back. New Deployments are not assigned to your Production Domains.
          </p>
          <Button
            size='small'
            look='secondary'
            onClick={() => {
              service('web').promote(project.id, newest.id);
              toast('The newest deployment is live again');
            }}
          >
            Undo Rollback
          </Button>
        </div>
      )}
      <Card className='mt-6 overflow-hidden'>
        <header className='flex flex-wrap items-center gap-2 border-b border-(--edge) px-4 py-3 @3xl:px-5'>
          <h2 className='mr-auto font-medium'>Production Deployment</h2>
          {live && (
            <>
              <Button size='small' look='secondary' onClick={() => go(page(project, shortId(live.id)))}>
                Build Logs
              </Button>
              <Button size='small' look='secondary' onClick={() => go(page(project, 'logs'))}>
                Runtime Logs
              </Button>
              <Button
                size='small'
                look='secondary'
                icon={<RotateCcw size={14} />}
                disabled={!previous || !!offline}
                title={previous ? undefined : 'There is no earlier production deployment'}
                onClick={() => setAsk('rollback')}
              >
                Instant Rollback
              </Button>
            </>
          )}
        </header>
        {live ? (
          <div className='grid gap-6 p-4 @3xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @3xl:p-5'>
            <SitePreview
              projectId={project.id}
              host={project.defaultHost}
              onOpen={() => openUrl(`https://${host}`, { newTab: true })}
            />
            <dl className='grid content-start gap-5'>
              <Fact label='Deployment'>
                <button
                  type='button'
                  onClick={() => openUrl(`https://${live.host ?? host}`, { newTab: true })}
                  className={cn(ring, 'block max-w-full truncate rounded-sm font-medium hover:underline')}
                >
                  {live.host ?? host}
                </button>
              </Fact>
              <Fact label='Domains'>
                <ul className='space-y-1'>
                  {[
                    ...project.domains.map(({ name, verified }) => ({ name, verified })),
                    { name: project.defaultHost, verified: true }
                  ].map(({ name, verified }) => (
                    <li key={name} className='flex min-w-0 items-center gap-2'>
                      <button
                        type='button'
                        onClick={() =>
                          verified
                            ? openUrl(`https://${name}`, { newTab: true })
                            : go(page(project, 'domains'))
                        }
                        className={cn(ring, 'truncate rounded-sm font-medium hover:underline')}
                      >
                        {name}
                      </button>
                      {!verified && <Pill tone='red'>Invalid Configuration</Pill>}
                    </li>
                  ))}
                </ul>
              </Fact>
              <div className='flex flex-wrap gap-x-10 gap-y-5'>
                <Fact label='Status'>
                  {offline ? <Pill tone='red'>Not serving</Pill> : <Status deployment={live} />}
                </Fact>
                <Fact label='Created'>
                  <span className='flex items-center gap-2'>
                    <RelativeTime at={live.createdAt} style='long' /> by{' '}
                    {scope.account.username ?? scope.account.displayName}
                    <Orb seed={scope.account.id} src={scope.account.avatarUrl} />
                  </span>
                </Fact>
              </div>
              <Fact label='Source'>
                {live.branch && (
                  <span className='flex items-center gap-1.5 font-[family-name:var(--mono)] text-[13px]'>
                    <GitBranch size={14} /> {live.branch}
                  </span>
                )}
                <span className='mt-1 flex min-w-0 items-center gap-1.5'>
                  <GitCommitHorizontal size={14} className='shrink-0' />
                  {live.commit && (
                    <span className='font-[family-name:var(--mono)] text-[13px]'>
                      {live.commit.slice(0, 7)}
                    </span>
                  )}
                  <span className='truncate'>{live.message}</span>
                </span>
              </Fact>
            </dl>
          </div>
        ) : (
          <div className='px-5 py-14 text-center'>
            <h3 className='font-medium'>No Production Deployment</h3>
            <p className='mt-1.5 text-(--muted)'>
              {latest
                ? statusOf(latest) === 'Building' || statusOf(latest) === 'Queued'
                  ? 'The first build is running.'
                  : 'Your last build did not succeed.'
                : 'Your project has not been deployed yet.'}
            </p>
            <Button
              className='mt-5'
              onClick={() => (latest ? go(page(project, shortId(latest.id))) : launch(deployNow(project.id)))}
            >
              {latest ? 'View Build Logs' : 'Deploy'}
            </Button>
          </div>
        )}
        <footer className='border-t border-(--edge) bg-(--page) px-4 py-3 text-(--muted) @3xl:px-5'>
          {repo
            ? `To update your Production Deployment, push to the ${repo.branch} branch.`
            : isOwnCopy(project.volume)
              ? 'To update your Production Deployment, upload a new version or connect a Git repository.'
              : chat?.versions.length
                ? 'To update your Production Deployment, tell v0 what should change.'
                : 'To update your Production Deployment, run “vercel --prod” in your project’s folder.'}
        </footer>
      </Card>

      <div className='mt-6 grid gap-6 @3xl:grid-cols-2'>
        {[
          {
            title: 'Analytics',
            to: 'analytics',
            value: compact(totals.visitors),
            text: 'visitors in the last 7 days'
          },
          {
            title: 'Errors',
            to: 'logs?level=error',
            value: compact(errors.length),
            text: 'errors in the runtime logs'
          }
        ].map((box) => (
          <button
            key={box.title}
            type='button'
            onClick={() => go(page(project, box.to))}
            className={cn(
              ring,
              'rounded-xl bg-(--card) p-5 text-left shadow-[0_0_0_1px_var(--edge)] hover:shadow-[0_0_0_1px_var(--faint)]'
            )}
          >
            <span className='flex items-center justify-between font-medium'>
              {box.title} <ArrowRight size={16} className='text-(--faint)' />
            </span>
            <span className='mt-4 block text-[32px] leading-10 font-semibold tracking-[-0.04em] tabular-nums'>
              {box.value}
            </span>
            <span className='text-(--muted)'>{box.text}</span>
          </button>
        ))}
      </div>

      <div className='mt-8 mb-3 flex items-center justify-between'>
        <h2 className='text-xl font-semibold tracking-[-0.02em]'>Recent Deployments</h2>
        <TextLink onClick={() => go(page(project, 'deployments'))}>View All</TextLink>
      </div>
      {project.deployments.length ? (
        <Card className='overflow-hidden'>
          <ul>
            {project.deployments.slice(0, 5).map((deployment) => (
              <DeploymentRow key={deployment.id} project={project} deployment={deployment} />
            ))}
          </ul>
        </Card>
      ) : (
        <Empty icon={<GitBranch size={24} />} title='No deployments yet'>
          Push a commit or press Deploy to see the first one here.
        </Empty>
      )}
      {previous && (
        <DeploymentDialogs project={project} deployment={previous} ask={ask} onClose={() => setAsk(null)} />
      )}
    </>
  );
}
