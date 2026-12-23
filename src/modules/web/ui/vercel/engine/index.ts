import { clock } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { schedule, onTask } from '@/kernel/scheduler';
import { notify } from '@/world/comms';
import { startAccess } from './access';
import { startFirewall } from './firewall';
import { watchBranches, watchRepos } from './git';
import { startWebHands } from './hands';
import { enforceLimits, startOffline } from './offline';
import { countInvocations, startPlan, warnOfUsage } from './plan';
import { startReview } from './review';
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
    watchBranches(),
    startPlan(),
    startFirewall(),
    ...startOffline(),
    ...startReview(),
    ...startSupportDesk(),
    ...startAccess(),
    ...startWebHands(),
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
  warnOfUsage(now);
  enforceLimits(now);
}
