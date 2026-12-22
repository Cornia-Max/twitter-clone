import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { handle } from '../handlers';
import { route } from '../domains';
import { addProvider } from './hook';
import { startHosting, suspend } from './open';
import { answerAt } from './serve';
import { accountAt, accounts, certificateOf, editAccount, hosted, siteOf, stageOf } from './state';
import { zoneRecords } from './zone';
import type { HostedDomain, HostingAccount } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Deployment, HostingProject } from '@/contracts/web';

/** Connects the servers to the simulated internet: their addresses answer, and their sites count as sites. */

const INDEX = /^\/(index\.(php|html?)|default\.html?)$/;

const projectId = (account: HostingAccount, site: HostedDomain): string => `${account.id}:${site.name}`;

function projectOf(account: HostingAccount, site: HostedDomain, at: Ms): HostingProject {
  const state = account.sites[site.root];
  const online = stageOf(account, at) === 'active' && !!state?.liveAt && !site.redirect;
  const deployment: Deployment | undefined = online
    ? {
        id: `${account.id}:${site.name}:${state.version}`,
        createdAt: state.changedAt,
        readyAt: state.liveAt,
        status: 'ready',
        message: 'Files changed',
        log: [],
        volume: account.volume,
        target: 'production'
      }
    : undefined;
  const reached = (name: string): boolean => !!route(name, at)?.addresses.includes(account.ip);
  return {
    id: projectId(account, site),
    provider: 'namecheap',
    name: site.name,
    volume: account.volume,
    root: site.root,
    defaultHost: site.name,
    domains: [site.name, `www.${site.name}`].map((name) => ({
      name,
      verified: reached(name) && certificateOf(account, name, at).kind === 'valid',
      addedAt: site.addedAt
    })),
    deployments: deployment ? [deployment] : [],
    productionId: deployment?.id,
    env: {},
    createdAt: site.addedAt,
    framework: 'Other'
  };
}

export const projectsOf = (account: HostingAccount, at = clock.now()): HostingProject[] =>
  account.domains.filter(({ kind }) => kind !== 'alias').map((site) => projectOf(account, site, at));

const guarded = new Map<string, Unsubscribe>();
const watched = new Map<string, Unsubscribe>();
const waiting = new Map<string, ReturnType<typeof setTimeout>>();

/** Looks whether a folder has a first page now and tells the world that the site changed. */
async function settle(accountId: string, root: string): Promise<void> {
  const account = accounts().find(({ id }) => id === accountId);
  if (!account) return;
  const files = await vfs.list(account.volume, root).catch(() => []);
  const online = files.some(({ name, type }) => type === 'file' && INDEX.test(`/${name}`));
  const now = clock.now();
  editAccount(accountId, (a) => {
    const before = a.sites[root];
    a.sites[root] = {
      version: (before?.version ?? 0) + 1,
      changedAt: now,
      liveAt: online ? (before?.liveAt ?? now) : undefined
    };
  });
  const current = accounts().find(({ id }) => id === accountId);
  if (!current || !online) return;
  for (const project of projectsOf(current).filter((p) => p.root === root)) {
    const [deployment] = project.deployments;
    // Nobody can visit it before the name leads here; that moment is noticed by the tick below.
    if (deployment && project.domains.some(({ verified }) => verified))
      bus.emit('site.deployed', { project, deployment });
  }
}

function changed(accountId: string, paths: string[]): void {
  const account = accounts().find(({ id }) => id === accountId);
  if (!account) return;
  for (const root of new Set(account.domains.map((d) => d.root))) {
    if (!paths.some((path) => path === root || path.startsWith(`${root}/`))) continue;
    const key = `${accountId}:${root}`;
    clearTimeout(waiting.get(key));
    // A zip with a thousand files is one change.
    waiting.set(
      key,
      setTimeout(() => void settle(accountId, root), 1500)
    );
  }
}

function guard(): void {
  const list = accounts();
  for (const account of list) {
    if (!guarded.has(account.ip))
      guarded.set(
        account.ip,
        handle(account.ip, (request) => answerAt(account.ip, request))
      );
    if (!watched.has(account.id))
      watched.set(
        account.id,
        vfs.watch(account.volume, (paths) => changed(account.id, paths))
      );
  }
  for (const [ip, stop] of guarded)
    if (!list.some((a) => a.ip === ip)) {
      stop();
      guarded.delete(ip);
    }
  for (const [id, stop] of watched)
    if (!list.some((a) => a.id === id)) {
      stop();
      watched.delete(id);
    }
}

/** Sites that visitors have been told about, so that a name that starts to work is announced once. */
const announced = new Set<string>();

/** Names begin to lead here and certificates arrive without anybody pressing a button. */
export function tickHosting(): void {
  for (const account of accounts())
    for (const project of projectsOf(account)) {
      const [deployment] = project.deployments;
      const ready = !!deployment && project.domains.some(({ verified }) => verified);
      if (!ready) announced.delete(project.id);
      else if (!announced.has(project.id)) {
        announced.add(project.id);
        if (clock.now() - (deployment.readyAt ?? 0) < 3_600_000)
          bus.emit('site.deployed', { project, deployment });
      }
    }
}

export function startHosted(): Unsubscribe[] {
  guard();
  return [
    addProvider({
      projects: () => accounts().flatMap((account) => projectsOf(account)),
      siteFor(host, addresses, at) {
        const account = accountAt(host, addresses);
        const site = account && siteOf(account, host);
        if (!account || !site) return null;
        const project = projectOf(account, site, at);
        return { project, deployment: project.deployments[0] };
      },
      records: zoneRecords,
      certificateProblem(host, addresses, at) {
        const account = accountAt(host, addresses);
        if (!account)
          return accounts().some((a) => addresses.includes(a.ip))
            ? 'NET::ERR_CERT_COMMON_NAME_INVALID'
            : null;
        const { kind } = certificateOf(account, host, at);
        if (kind === 'valid') return null;
        return kind === 'expired' ? 'NET::ERR_CERT_DATE_INVALID' : 'NET::ERR_CERT_AUTHORITY_INVALID';
      },
      takeDown(id) {
        const account = accounts().find((a) => a.domains.some((site) => projectId(a, site) === id));
        if (account) suspend(account.id, 'Taken offline on legal order.');
        return !!account;
      }
    }),
    ...startHosting(),
    hosted.subscribe(guard),
    () => {
      for (const stop of [...guarded.values(), ...watched.values()]) stop();
      guarded.clear();
      watched.clear();
    }
  ];
}
