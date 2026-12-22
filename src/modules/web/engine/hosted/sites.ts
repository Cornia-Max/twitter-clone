import { clock } from '@/kernel/clock';
import { normalizePath, vfs } from '@/kernel/vfs';
import { cleanDomain, domainProblem, registrableDomain } from '../tlds';
import { planOf } from './plans';
import { accounts, editAccount } from './state';
import { defaultZone } from './zone';
import type { HostedDomain, HostingAccount, ZoneRecord } from './state';
import type { Id } from '@/contracts/common';

/** Adding and removing domains of a hosting account, as cPanel's "Domains" does. */

/** Adds a domain or subdomain. Returns what is wrong, or null. */
export async function addSite(
  account: HostingAccount,
  input: string,
  folder: string
): Promise<string | null> {
  const name = cleanDomain(input);
  const apex = registrableDomain(name);
  const parent = account.domains.find((d) => name.endsWith(`.${d.name}`));
  const kind: HostedDomain['kind'] = parent ? 'sub' : 'addon';
  const problem = domainProblem(apex);
  if (!name.includes('.') || problem) return problem ?? 'Enter a domain like example.com.';
  if (accounts().some((a) => a.domains.some((d) => d.name === name)))
    return `The domain “${name}” already exists on this server.`;
  const { websites } = planOf(account.plan);
  if (
    kind === 'addon' &&
    websites !== null &&
    account.domains.filter((d) => d.kind !== 'sub').length >= websites
  )
    return `Your plan allows ${websites} websites. Upgrade it to add another one.`;
  const root = normalizePath(`/${folder.trim() || name}`);
  await vfs.mkdir(account.volume, root).catch(() => undefined);
  const now = clock.now();
  editAccount(account.id, (a) => {
    a.domains.push({ name, kind, root, addedAt: now });
    if (parent) {
      const zone = registrableDomain(name);
      const label = name.slice(0, -zone.length - 1);
      const base = defaultZone(zone, a.ip, now + 15_000)[0];
      const rows: ZoneRecord[] = [
        { ...base, name: label },
        { ...base, id: `${base.id}w`, name: `www.${label}` }
      ];
      a.zone.push(...rows);
    } else a.zone.push(...defaultZone(name, a.ip, now + 15_000));
  });
  // The folder may hold a site already.
  void vfs
    .write(account.volume, `${root}/.settled`, '')
    .then(() => vfs.rm(account.volume, `${root}/.settled`));
  return null;
}

/** The files stay where they are. */
export function removeSite(accountId: Id, name: string): void {
  editAccount(accountId, (a) => {
    a.domains = a.domains.filter((d) => d.name !== name);
    const zone = registrableDomain(name);
    if (zone === name) a.zone = a.zone.filter((r) => r.zone !== name);
    else {
      const label = name.slice(0, -zone.length - 1);
      a.zone = a.zone.filter((r) => !(r.zone === zone && (r.name === label || r.name === `www.${label}`)));
    }
  });
}

export function changeSite(
  accountId: Id,
  name: string,
  patch: Partial<Pick<HostedDomain, 'root' | 'forceHttps' | 'redirect'>>
): void {
  editAccount(accountId, (a) => {
    const site = a.domains.find((d) => d.name === name);
    if (site) Object.assign(site, patch);
  });
}
