import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { service, tryService } from '@/kernel/services';
import { deliverEmail } from '@/world/comms';
import { hostContent } from '@/world/published';
import { currentAccount } from '@/world/accounts';
import { traffic, web as hosting } from '../../../engine/state';
import { errorPage } from '../../../engine/pages';
import { newId } from '@/kernel/ids';
import { reachedLimit } from './plan';
import { SERVICE, vercel } from './state';
import type { HostingProject, SimResponse } from '@/contracts/web';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Published, Removal } from '@/world/published';
import type { Offline } from './state';

/** What visitors get instead of a site, by the reason it is gone. */
const ANSWER: Record<Offline['cause'] | 'account', [status: number, code: string]> = {
  paused: [503, 'DEPLOYMENT_PAUSED'],
  limits: [402, 'DEPLOYMENT_DISABLED'],
  account: [402, 'DEPLOYMENT_DISABLED'],
  rules: [402, 'DEPLOYMENT_DISABLED'],
  copyright: [451, 'UNAVAILABLE_FOR_LEGAL_REASONS'],
  trademark: [451, 'UNAVAILABLE_FOR_LEGAL_REASONS'],
  court: [451, 'UNAVAILABLE_FOR_LEGAL_REASONS']
};

const projects = (): Record<Id, HostingProject> => hosting.get().projects;

const answer = (cause: keyof typeof ANSWER): SimResponse => {
  const [status, code] = ANSWER[cause];
  const id = `iad1::${newId('x').slice(2, 7)}-${clock.now()}`;
  return {
    status,
    headers: {
      server: 'Vercel',
      'x-vercel-id': id,
      'x-vercel-error': code,
      'content-type': 'text/html; charset=utf-8'
    },
    body: errorPage(status, code, id)
  };
};

/* The host itself knows only deployments. A project that is offline gets a handler in front of each of its addresses. */
const guards = new Map<string, { cause: string; stop: Unsubscribe }>();

function hostsOf(project: HostingProject): string[] {
  return [
    project.defaultHost,
    ...project.domains.map(({ name }) => name),
    ...project.deployments.flatMap(({ host }) => (host ? [host] : []))
  ];
}

/** Brings the guards in step with what is offline, and with new addresses of a project that is. */
export function guardHosts(): void {
  const net = tryService('net');
  if (!net) return;
  const account = currentAccount(SERVICE)?.restriction;
  const locked = account && account.kind !== 'limited';
  const wanted = new Map<string, keyof typeof ANSWER>();
  for (const project of Object.values(projects())) {
    const cause = locked ? 'account' : vercel.get().offline[project.id]?.cause;
    if (cause) for (const host of hostsOf(project)) wanted.set(host, cause);
  }
  for (const [host, guard] of guards)
    if (wanted.get(host) !== guard.cause) {
      guard.stop();
      guards.delete(host);
    }
  for (const [host, cause] of wanted)
    if (!guards.has(host))
      guards.set(host, { cause, stop: net.handle(host, () => Promise.resolve(answer(cause))) });
}

export function takeOffline(projectId: Id, why: Omit<Offline, 'at' | 'productionId'>): boolean {
  const project = projects()[projectId];
  if (!project || vercel.get().offline[projectId]) return false;
  vercel.set((s) => {
    s.offline[projectId] = { ...why, at: clock.now(), productionId: project.productionId };
  });
  // Without a production deployment nobody can visit either.
  hosting.set((s) => void (s.projects[projectId].productionId = undefined));
  guardHosts();
  return true;
}

export function bringBack(projectId: Id): boolean {
  const offline = vercel.get().offline[projectId];
  if (!offline) return false;
  vercel.set((s) => void delete s.offline[projectId]);
  const project = projects()[projectId];
  if (!project) return false;
  const back = project.deployments.find(({ id }) => id === offline.productionId);
  if (!project.productionId && back) hosting.set((s) => void (s.projects[projectId].productionId = back.id));
  guardHosts();
  return true;
}

/** Hobby accounts that use up an included amount are switched off until the next month or an upgrade. */
export function enforceLimits(now: number): void {
  const reached = reachedLimit(now);
  const { offline } = vercel.get();
  if (!reached) {
    for (const [id, { cause }] of Object.entries(offline)) if (cause === 'limits') bringBack(id);
    return;
  }
  const running = Object.values(projects()).filter(({ id, productionId }) => productionId && !offline[id]);
  if (!running.length) return;
  for (const { id } of running) takeOffline(id, { cause: 'limits' });
  deliverEmail({
    from: { name: 'Vercel', email: 'notifications@vercel.com' },
    brand: 'vercel',
    subject: 'Your projects have been paused',
    text: `Your Hobby account has used 100% of its included ${reached} this month. Your projects no longer answer visitors.

They come back at the start of next month, or as soon as you upgrade to Pro: https://vercel.com/dashboard/settings/billing`,
    category: 'updates',
    important: true,
    at: now
  });
}

/* ------------------------------------------------- content on Vercel ----------------------------------------------- */

const publish = (project: HostingProject): Published => {
  const facts = traffic.get().byProject[project.id]?.facts;
  const live = project.deployments.find(({ id }) => id === project.productionId);
  const host = project.domains.find((d) => d.verified && !d.redirect)?.name ?? project.defaultHost;
  return {
    ref: project.id,
    kind: 'website',
    title: facts?.title ?? project.name,
    url: `https://${host}`,
    at: live?.readyAt ?? project.createdAt,
    shows: (facts?.digest ?? `Website "${project.name}" built with ${project.framework}`).slice(0, 700)
  };
};

const online = (project: HostingProject | undefined): project is HostingProject =>
  !!project?.productionId && !vercel.get().offline[project.id];

const byUrl = (refOrUrl: string): HostingProject | undefined => {
  if (projects()[refOrUrl]) return projects()[refOrUrl];
  const host = /^(?:https?:\/\/)?([^/?#:]+)/i.exec(refOrUrl.trim())?.[1].toLowerCase();
  return Object.values(projects()).find((project) => !!host && hostsOf(project).includes(host));
};

const host = (): Unsubscribe =>
  hostContent({
    id: 'vercel',
    name: 'Vercel',
    copyrightMail: 'dmca@vercel.com',
    copyrightUrl: 'https://vercel.com/legal/dmca-policy',
    mine: () =>
      Object.values(projects())
        .filter(online)
        .map(publish)
        .sort((a, b) => b.at - a.at),
    find: (refOrUrl) => {
      const project = byUrl(refOrUrl);
      return online(project) ? publish(project) : null;
    },
    takeDown: (ref, { reason, by, noticeUrl }: Removal) => {
      const project = byUrl(ref);
      return !!project && takeOffline(project.id, { cause: reason, by, noticeUrl });
    },
    putBack: (ref) => {
      const project = byUrl(ref);
      const cause = project && vercel.get().offline[project.id]?.cause;
      return !!project && !!cause && cause !== 'paused' && cause !== 'limits' && bringBack(project.id);
    }
  });

export const startOffline = (): Unsubscribe[] => {
  guardHosts();
  return [
    host(),
    bus.on('account.restricted', guardHosts),
    bus.on('account.restored', guardHosts),
    bus.on('site.deployed', ({ project }) => {
      const { offline } = vercel.get();
      if (!offline[project.id]) return;
      // A new deployment does not get around it: it becomes what comes back later.
      vercel.set(
        (s) => void (s.offline[project.id].productionId = service('web').project(project.id)?.productionId)
      );
      hosting.set((s) => void (s.projects[project.id].productionId = undefined));
      guardHosts();
    })
  ];
};
