import { useEffect } from 'react';
import { bus } from '@/kernel/bus';
import { clock, useNow } from '@/kernel/clock';
import { os } from '@/os/api';
import {
  deploy,
  addDomain,
  cancelDeployment,
  createProject,
  promote,
  removeDomain,
  removeProject,
  setEnv,
  updateProject
} from './deploy';
import { stageAt } from './dns';
import {
  acceptsMail,
  checkDomain,
  dig,
  registerDomain,
  removeDns,
  renewDomain,
  setDns,
  setNameservers,
  updateDomain
} from './domains';
import { envFor } from './env';
import { hiddenBehind } from './front';
import { currentScope } from '../ui/vercel/engine/state';
import { hostedProject, hostedProjects, proceedTo, takeDown } from './hosted/hook';
import { mailTrouble, mailTrusted } from './hosted/mailboxes';
import { inspect } from './probe';
import { domainConfig, hostingFor, lookup, resolve } from './resolve';
import { buyAt, tills } from './shopper';
import { registrations, runtimeLogs, traffic as trafficSlice, web } from './state';
import { shownBy } from './trial';
import { sendVisitors, siteTotals, trafficBuckets } from './visitors';
import type {
  DomainConfig,
  DomainRecord,
  HostingProject,
  Resolution,
  RuntimeLog,
  VisitBucket,
  WebService
} from '@/contracts/web';
import type { Id, Ms } from '@/contracts/common';

const fail = (id: Id): never => {
  throw new Error(`Unknown project ${id}`);
};

export const webService: WebService = {
  resolve,
  lookup,
  read: async (url) => {
    const hosting = hostingFor(new URL(url).hostname);
    const facts = hosting && (await inspect(hosting.project))?.facts;
    return facts ? shownBy({ facts, trial: trafficSlice.get().byProject[hosting.project.id]?.trial }) : null;
  },
  checkDomain,
  domains: () => Object.values(web.get().domains),
  domainStage: (domain) => stageAt(domain, clock.now()),
  registerDomain,
  renewDomain,
  updateDomain,
  setDns,
  removeDns,
  setNameservers,
  dig: (host, type) => {
    const hidden = /^(A|AAAA|CNAME)$/.test(type) ? hiddenBehind(host.toLowerCase()) : null;
    if (!hidden) return dig(host, type);
    return type === 'A' ? hidden.map((value) => ({ name: host, type: 'A', value, ttl: 300 })) : [];
  },
  proceedTo,
  vercelTeam: () => currentScope()?.slug ?? null,
  mailTrouble,
  mailTrusted,
  acceptsMail,
  projects: () => [...Object.values(web.get().projects), ...hostedProjects()],
  project: (id) => web.get().projects[id] ?? hostedProject(id),
  createProject,
  updateProject,
  envOf: (id, target) => envFor(web.get().projects[id] ?? fail(id), target),
  setEnv,
  removeProject: async (id) => (takeDown(id) ? undefined : removeProject(id)),
  deploy,
  cancelDeployment,
  promote,
  addDomain,
  removeDomain,
  domainConfig: (id, domain) => domainConfig(web.get().projects[id] ?? fail(id), domain),
  traffic: trafficBuckets,
  runtimeLogs: (id) => runtimeLogs.get().byProject[id] ?? [],
  sendVisitors,
  tills,
  buyAt
};

/* ------------------------------------------------- hooks for the UI ----------------------------------------------- */

/** Newest first. */
export const useProjects = (): HostingProject[] =>
  web.use((s) => Object.values(s.projects).sort((a, b) => b.createdAt - a.createdAt));
export const useProject = (id: Id | undefined): HostingProject | undefined =>
  web.use((s) => ({ project: id ? s.projects[id] : undefined })).project;

/** Domains the player still holds, expired ones included. */
export const useDomains = (): DomainRecord[] => {
  const now = useNow(60_000);
  return web.use((s) =>
    Object.values(s.domains)
      .filter((d) => stageAt(d, now) !== 'released')
      .sort((a, b) => b.registeredAt - a.registeredAt)
  );
};
export const useDomain = (idOrName: string | undefined): DomainRecord | undefined =>
  web.use((s) => ({
    domain: idOrName
      ? (s.domains[idOrName] ?? Object.values(s.domains).find(({ name }) => name === idOrName))
      : undefined
  })).domain;

/** Live state of every domain of a project, refreshed while DNS and certificates are on their way. */
export function useDomainConfigs(projectId: Id): DomainConfig[] {
  useNow(2000);
  const project = useProject(projectId);
  return project?.domains.map(({ name }) => domainConfig(project, name)) ?? [];
}

/** Runtime log, newest first. */
export const useRuntimeLogs = (projectId: Id): RuntimeLog[] =>
  runtimeLogs.use((s) => ({ list: s.byProject[projectId] })).list ?? [];

/** Analytics for a window ending now. */
export function useTraffic(
  projectId: Id,
  windowMs: Ms,
  buckets: number
): { series: VisitBucket[]; totals: VisitBucket } {
  const now = useNow(60_000);
  trafficSlice.use((s) => ({ site: s.byProject[projectId] }));
  const range = { from: now - windowMs, to: now, buckets };
  return { series: trafficBuckets(projectId, range), totals: siteTotals(projectId, range) };
}

/** What to show for an address; changes by itself when DNS propagates or a registration check comes back. */
export function useResolution(url: string): Resolution {
  useNow(5000);
  web.use((s) => ({ domains: s.domains, projects: s.projects }));
  registrations.use((s) => ({ names: s.names }));
  os.use((s) => ({ airplane: s.quick.airplane }));
  return resolve(url);
}

/** Runs `then` when a deployment of this project goes live. */
export function useOnDeployed(projectId: Id, then: () => void): void {
  useEffect(
    () => bus.on('site.deployed', ({ project }) => void (project.id === projectId && then())),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectId]
  );
}

export { DeploymentView } from './view';
export { connectDomain, pointHere } from './point';
export { net } from './net';
export { TLDS, cleanDomain, domainProblem, priceOf, relatedNames } from './tlds';
export { DEFAULT_SECONDS } from './builder/duration';
export { detectFramework } from './builder/frameworks';
export { SourceTree } from './builder/source';
export { web, runtimeLogs, trafficSlice };
