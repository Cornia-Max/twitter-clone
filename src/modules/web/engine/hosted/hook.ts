import type { Id, Ms } from '@/contracts/common';
import type { Deployment, HostingProject } from '@/contracts/web';
import type { Answer } from '../dns';

/**
 * Where another host than Vercel (a cPanel server, for example) tells the rest of the web engine what it runs. Only
 * types are imported here, so that resolving a name never pulls a whole hosting company in.
 */
export interface HostingProvider {
  /** Every site as a project, so that visitors, search and people see it like any other site of the player's. */
  projects(): HostingProject[];
  /** The site that answers for a host whose name leads to these addresses. */
  siteFor(
    host: string,
    addresses: string[],
    at: Ms
  ): { project: HostingProject; deployment?: Deployment } | null;
  /** What the provider's own nameservers answer for a domain. */
  records(domain: string, nameservers: string[], at: Ms): Answer[];
  /** Chrome's name of what is wrong with the certificate behind a host, if anything is. */
  certificateProblem(host: string, addresses: string[], at: Ms): string | null;
  /** Somebody with the power to do so takes a site away, a court for example. False: not one of these sites. */
  takeDown(id: Id): boolean;
}

const providers: HostingProvider[] = [];

export const addProvider = (provider: HostingProvider): (() => void) => {
  providers.push(provider);
  return () => void providers.splice(providers.indexOf(provider), 1);
};

export const hostedProjects = (): HostingProject[] => providers.flatMap((p) => p.projects());
export const hostedProject = (id: Id): HostingProject | undefined =>
  hostedProjects().find((p) => p.id === id);

export function hostedSite(
  host: string,
  addresses: string[],
  at: Ms
): { project: HostingProject; deployment?: Deployment } | null {
  for (const provider of providers) {
    const found = provider.siteFor(host, addresses, at);
    if (found) return found;
  }
  return null;
}

export const hostedRecords = (domain: string, nameservers: string[], at: Ms): Answer[] =>
  providers.flatMap((p) => p.records(domain, nameservers, at));

export const takeDown = (id: Id): boolean => providers.some((p) => p.takeDown(id));

/** Hosts the player chose to open in spite of the warning, for as long as this page lives, as Chrome does. */
const accepted = new Set<string>();
export const proceedTo = (host: string): void => void accepted.add(host.toLowerCase());

export function certificateProblem(host: string, addresses: string[], at: Ms): string | null {
  if (accepted.has(host)) return null;
  for (const provider of providers) {
    const problem = provider.certificateProblem(host, addresses, at);
    if (problem) return problem;
  }
  return null;
}
