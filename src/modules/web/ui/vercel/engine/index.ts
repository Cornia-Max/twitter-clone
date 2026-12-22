import { clock } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { schedule, onTask } from '@/kernel/scheduler';
import { notify } from '@/world/comms';
import { watchRepos } from './git';
import { enforceLimits, startOffline } from './offline';
import { countInvocations, startPlan } from './plan';
import { startSupportDesk } from './support';
import type {} from '@/contracts/events';
import type { Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'vercel.repos': null;
  }
}

export function startVercel(): Unsubscribe[] {
  // The GitHub module may start after this one.
  schedule('vercel.repos', null, { in: 1000, key: 'vercel.repos' });
  return [
    onTask('vercel.repos', () => watchRepos()),
    startPlan(),
    ...startOffline(),
    ...startSupportDesk(),
    bus.on('site.deployed', ({ project, deployment }) => {
      if (
        !project.provider &&
        deployment.target === 'production' &&
        clock.now() - (deployment.readyAt ?? 0) < 60_000
      )
        notify({
          appId: 'vercel',
          title: project.name,
          body: `Production deployment ready: ${deployment.message}`,
          path: `/project/${project.id}`,
          group: `vercel:${project.id}`
        });
    })
  ];
}

export function tickVercel(now: number): void {
  countInvocations();
  enforceLimits(now);
}
