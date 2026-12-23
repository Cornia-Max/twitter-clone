import { clock } from '@/kernel/clock';
import { allSites, findSite, os } from '@/os/api';
import { certificateDelay, isParkingTarget, isVercelTarget, stageAt } from './dns';
import { isRegistered, knownRegistration, ownedDomain, route } from './domains';
import { hiddenBehind } from './front';
import { hasHandler } from './handlers';
import { certificateProblem, hostedSite } from './hosted/hook';
import { web } from './state';
import { registrableDomain } from './tlds';
import { previewAt } from './v0/hook';
import { heldUp } from '@/world/levers';
import type { Deployment, DomainConfig, HostingProject, Resolution } from '@/contracts/web';
import type { Ms } from '@/contracts/common';

export function parseUrl(input: string): URL | null {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
}

export const isOffline = (): boolean => !!os.get().quick.airplane;

const isPrivateHost = (host: string): boolean =>
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)$/.test(host);

/** Something that looks like an address but can never be a public website. */
const isHost = (host: string): boolean => /^[a-z0-9_-]+(\.[a-z0-9_-]+)*\.[a-z][a-z0-9-]+$/i.test(host);

/* ------------------------------------------------------ hosting --------------------------------------------------- */

export const productionOf = (project: HostingProject): Deployment | undefined =>
  project.deployments.find(({ id }) => id === project.productionId);

/** The address visitors use: the first custom domain that works, else the *.vercel.app one. */
export const siteHost = (project: HostingProject): string =>
  project.domains.find(({ verified, redirect }) => verified && !redirect)?.name ?? project.defaultHost;

/** The project and deployment answering for a host, by *.vercel.app address or by a domain that points here. */
export function hostingFor(
  host: string,
  at: Ms = clock.now()
): { project: HostingProject; deployment?: Deployment; redirect?: string } | null {
  const wanted = host.toLowerCase();
  const preview = previewAt(wanted);
  if (preview) return preview;
  const projects = Object.values(web.get().projects);
  if (wanted.endsWith('.vercel.app')) {
    for (const project of projects) {
      if (project.defaultHost === wanted) return { project, deployment: productionOf(project) };
      const deployment = project.deployments.find((d) => d.host === wanted);
      if (deployment) return { project, deployment: deployment.status === 'error' ? undefined : deployment };
    }
    return null;
  }
  for (const project of projects) {
    const domain = project.domains.find(({ name }) => name === wanted);
    if (domain && pointsHere(wanted, at))
      return { project, deployment: productionOf(project), redirect: domain.redirect };
  }
  const target = route(wanted, at);
  return target?.addresses.length ? hostedSite(wanted, target.addresses, at) : null;
}

const pointsHere = (host: string, at: Ms): boolean => {
  const target = route(host, at);
  return !!target && isVercelTarget(target);
};

/** Every moment at which resolvers start to answer something else for a domain of the player, in order. */
export function dnsChanges(host: string): Ms[] {
  const owned = ownedDomain(host);
  if (!owned) return [];
  return [
    ...owned.dns.map(({ liveAt }) => liveAt),
    ...(web.get().stale[owned.id] ?? []).map(({ until }) => until),
    owned.nameserversLiveAt ?? 0
  ].sort((a, b) => a - b);
}

/** When the certificate of a custom domain is ready: some seconds after the domain began to point at the host. */
export function certificateReadyAt(project: HostingProject, host: string): Ms {
  const domain = project.domains.find(({ name }) => name === host);
  if (!domain) return 0;
  const now = clock.now();
  const since = dnsChanges(host).findLast(
    (at) => at <= now && pointsHere(host, at) && !pointsHere(host, at - 1)
  );
  return Math.max(domain.addedAt, since ?? 0) + certificateDelay(host);
}

export function domainConfig(project: HostingProject, host: string): DomainConfig {
  const now = clock.now();
  const owned = ownedDomain(host);
  const apex = registrableDomain(host) === host;
  const label = owned && !apex ? host.slice(0, -owned.name.length - 1) : host.split('.')[0];
  const expected: DomainConfig['expected'] = apex
    ? [{ type: 'A', name: '@', value: '76.76.21.21' }]
    : [{ type: 'CNAME', name: label, value: 'cname.vercel-dns.com.' }];
  const target = route(host, now);
  const found = [
    ...(target?.chain ?? []).slice(0, 1).map((value) => ({ type: 'CNAME', value })),
    ...(target?.chain.length ? [] : (target?.addresses ?? [])).map((value) => ({ type: 'A', value }))
  ];
  const redirect = project.domains.find(({ name }) => name === host)?.redirect;
  const base = { name: host, expected, found, redirect };
  if (target && isVercelTarget(target))
    return {
      ...base,
      status: now >= certificateReadyAt(project, host) ? 'valid' : 'issuing_certificate',
      ...(now < certificateReadyAt(project, host) && { liveAt: certificateReadyAt(project, host) })
    };
  const liveAt = dnsChanges(host).find((at) => at > now && pointsHere(host, at));
  return { ...base, status: 'invalid', ...(liveAt && { liveAt }) };
}

/* ------------------------------------------------------ resolve --------------------------------------------------- */

export function resolve(input: string): Resolution {
  const parsed = parseUrl(input);
  if (!parsed) return { kind: 'nxdomain', host: input };
  const url = parsed.href;
  const host = parsed.hostname.toLowerCase();
  if (isOffline()) return { kind: 'offline', host, reason: 'ERR_INTERNET_DISCONNECTED' };

  // Whoever keeps the names can take one off the net.
  if (heldUp('domain', host)) return { kind: 'nxdomain', host };

  const bare = host.replace(/^www\./, '');
  // Whoever bought the address of something that exists puts their own site there.
  const exact = !ownedDomain(host) && allSites().find(({ site }) => site.hosts.includes(bare));
  if (exact) return { kind: 'site', ...exact, url };

  const hosting = hostingFor(host);
  if (hosting && !hosting.project.provider) {
    const { project } = hosting;
    if (
      !host.endsWith('.vercel.app') &&
      clock.now() < certificateReadyAt(project, host) &&
      !hiddenBehind(host)
    )
      return { kind: 'offline', host, reason: 'ERR_SSL_PROTOCOL_ERROR' };
    return { kind: 'deployment', projectId: project.id, url };
  }

  const owned = ownedDomain(host);
  if (owned) {
    if (hasHandler(host) || hiddenBehind(host)) return { kind: 'deployment', projectId: '', url };
    if (stageAt(owned, clock.now()) !== 'active') return { kind: 'parked', domain: owned.name, url };
    const target = route(host)!;
    if (isVercelTarget(target)) return { kind: 'deployment', projectId: '', url };
    if (isParkingTarget(target)) return { kind: 'parked', domain: owned.name, url };
    if (target.canonical && hasHandler(target.canonical)) return { kind: 'deployment', projectId: '', url };
    if (target.addresses.some(hasHandler)) {
      const problem =
        parsed.protocol === 'https:' ? certificateProblem(host, target.addresses, clock.now()) : null;
      if (problem) return { kind: 'offline', host, reason: problem };
      return { kind: 'deployment', projectId: hosting?.project.id ?? '', url };
    }
    if (target.addresses.length) return { kind: 'offline', host, reason: 'ERR_CONNECTION_TIMED_OUT' };
    return { kind: 'nxdomain', host };
  }

  const wildcard = findSite(host);
  if (wildcard && !wildcard.site.hosts.includes('*.vercel.app')) return { kind: 'site', ...wildcard, url };
  // With its port: a program on this phone answers at localhost:8080 and nowhere else.
  if (hasHandler(parsed.host)) return { kind: 'deployment', projectId: '', url };
  if (isPrivateHost(host)) return { kind: 'offline', host, reason: 'ERR_CONNECTION_REFUSED' };
  if (!isHost(host)) return { kind: 'nxdomain', host };

  const known = knownRegistration(registrableDomain(host));
  if (known === false) return { kind: 'nxdomain', host };
  // Ask in the background; whoever shows this address re-renders when the answer is in (see useResolution).
  if (known === undefined) void isRegistered(registrableDomain(host));
  return { kind: 'external', url };
}

export async function lookup(url: string): Promise<Resolution> {
  const first = resolve(url);
  if (first.kind !== 'external') return first;
  await isRegistered(registrableDomain(new URL(first.url).hostname));
  return resolve(url);
}
