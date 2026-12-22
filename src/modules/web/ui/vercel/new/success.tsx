import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowRight, Gauge, Globe, GitBranch } from 'lucide-react';
import { openUrl } from '@/os/api';
import { useProject } from '../../../engine';
import { letAgent } from '../agent';
import { vercel } from '../engine/state';
import { Button, ring } from '../kit/controls';
import { BuildLog } from '../kit/build-log';
import { DeploymentDialogs } from '../kit/deployment-row';
import { SitePreview } from '../kit/preview';
import { shortId, Status, statusOf } from '../kit/status';
import { Card, Note, Skeleton } from '../kit/surface';
import { publicHost, useNav } from '../nav';
import { NewFrame } from './index';
import type { Ask } from '../kit/deployment-row';

const COLOURS = ['#0072f5', '#f5a623', '#28b3a2', '#e5484d', '#8e4ec6'];

/** A few seconds of paper in the air, once. */
function Confetti(): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const pen = el?.getContext('2d');
    if (!el || !pen || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { width, height } = el.getBoundingClientRect();
    el.width = width;
    el.height = height;
    const papers = Array.from({ length: 130 }, (_, i) => ({
      x: width * (0.3 + 0.4 * Math.random()),
      y: height * 0.35,
      vx: (Math.random() - 0.5) * 13,
      vy: -4 - Math.random() * 11,
      turn: Math.random() * 6,
      colour: COLOURS[i % COLOURS.length]
    }));
    let frame = 0;
    const began = performance.now();
    const draw = (now: number): void => {
      pen.clearRect(0, 0, width, height);
      pen.globalAlpha = Math.max(0, 1 - (now - began) / 3200);
      for (const p of papers) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.32;
        p.vx *= 0.985;
        p.turn += 0.12;
        pen.save();
        pen.translate(p.x, p.y);
        pen.rotate(p.turn);
        pen.fillStyle = p.colour;
        pen.fillRect(-4, -2.5, 8, 5 * Math.abs(Math.cos(p.turn)));
        pen.restore();
      }
      if (now - began < 3200) frame = requestAnimationFrame(draw);
      else pen.clearRect(0, 0, width, height);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={canvas} aria-hidden className='pointer-events-none absolute inset-0 z-10 size-full' />;
}

/** From "Deploy" to "Congratulations!" on one page. */
export function Success({ id }: { id: string }): React.JSX.Element {
  const { go, project: page, team, scope } = useNav();
  const project = useProject(id);
  const { repo } = vercel.use((s) => ({ repo: s.repos[id] }));
  const deployment = project?.deployments[0];
  const [ask, setAsk] = useState<Ask>(null);
  const [wasRunning, setWasRunning] = useState(false);
  const status = deployment && statusOf(deployment);
  const running = !status || status === 'Building' || status === 'Queued';
  if (project && running && !wasRunning) setWasRunning(true);

  if (!project)
    return (
      <NewFrame>
        <Note
          kind='error'
          action={
            <Button size='small' look='secondary' onClick={() => go(team())}>
              Go to Dashboard
            </Button>
          }
        >
          This project does not exist any more.
        </Note>
      </NewFrame>
    );

  if (status === 'Ready')
    return (
      <NewFrame>
        <div className='relative mx-auto max-w-[720px]'>
          {wasRunning && <Confetti />}
          <h1 className='text-[40px] leading-12 font-semibold tracking-[-0.05em]'>Congratulations!</h1>
          <p className='mt-2 text-base leading-7 text-(--soft)'>
            You just deployed a new project to <b className='font-medium text-(--ink)'>{scope.name}</b>.
          </p>
          <SitePreview
            projectId={project.id}
            host={publicHost(project)}
            className='mt-8'
            onOpen={() => openUrl(`https://${publicHost(project)}`, { newTab: true })}
          />
          <h2 className='mt-8 mb-3 text-xl font-semibold tracking-[-0.02em]'>Next Steps</h2>
          <Card className='overflow-hidden'>
            {[
              {
                icon: <GitBranch size={18} />,
                title: repo ? 'Instant Previews' : 'Connect a Git Repository',
                text: repo
                  ? `Every push to ${repo.branch} of ${repo.fullName} is deployed.`
                  : 'Deploy with every push instead of uploading.',
                to: page(project, repo ? 'deployments' : 'settings/git')
              },
              {
                icon: <Globe size={18} />,
                title: 'Add Domain',
                text: 'Use a domain you own, or buy a new one.',
                to: page(project, 'settings/domains')
              },
              {
                icon: <Gauge size={18} />,
                title: 'Web Analytics',
                text: 'See who visits your site and where they come from.',
                to: page(project, 'analytics')
              }
            ].map((step) => (
              <button
                key={step.title}
                type='button'
                onClick={() => go(step.to)}
                className={cn(
                  ring,
                  'flex w-full items-center gap-4 px-4 py-3.5 text-left not-first:border-t not-first:border-(--edge) hover:bg-(--hover)'
                )}
              >
                <span className='text-(--muted)'>{step.icon}</span>
                <span className='min-w-0 flex-1'>
                  <span className='block font-medium'>{step.title}</span>
                  <span className='text-(--muted)'>{step.text}</span>
                </span>
                <ArrowRight size={16} className='text-(--faint)' />
              </button>
            ))}
          </Card>
          <Button size='large' className='mt-6 w-full' onClick={() => go(page(project), { replace: true })}>
            Continue to Dashboard
          </Button>
        </div>
      </NewFrame>
    );

  return (
    <NewFrame>
      <div className='mx-auto max-w-[720px]'>
        <div className='flex flex-wrap items-center gap-3'>
          <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.04em]'>Deployment</h1>
          {deployment && <Status deployment={deployment} />}
        </div>
        <p className='mt-2 text-base text-(--soft)'>
          {running
            ? `Vercel is building ${project.name}. You can leave this page, the build goes on.`
            : status === 'Canceled'
              ? 'The deployment was canceled.'
              : 'Your deployment had errors. The log shows what stopped the build.'}
        </p>
        {status === 'Error' && (
          <Button
            size='large'
            className='mt-5 w-full @md:w-auto'
            onClick={() => {
              letAgent(project.id, 'The build fails. Fix it and put it online.');
              go(page(project), { replace: true });
            }}
          >
            Fix with v0
          </Button>
        )}
        <div className='mt-6'>
          {deployment ? <BuildLog deployment={deployment} /> : <Skeleton className='h-64 rounded-xl' />}
        </div>
        {deployment?.error && status === 'Error' && (
          <Note kind='error' className='mt-4'>
            {deployment.error}
          </Note>
        )}
        <div className='mt-6 flex flex-wrap gap-3'>
          {running && deployment ? (
            <Button look='secondary' onClick={() => go(page(project, shortId(deployment.id)))}>
              Inspect Deployment
            </Button>
          ) : (
            deployment && (
              <>
                <Button look='secondary' onClick={() => setAsk('redeploy')}>
                  Redeploy
                </Button>
                <Button look='secondary' onClick={() => go(page(project))}>
                  Go to Project
                </Button>
              </>
            )
          )}
        </div>
      </div>
      {deployment && (
        <DeploymentDialogs project={project} deployment={deployment} ask={ask} onClose={() => setAsk(null)} />
      )}
    </NewFrame>
  );
}
