import { clock } from '@/kernel/clock';
import { addDomain, removeDomain } from './deploy';
import {
  isParkingTarget,
  isVercelNameserver,
  isVercelTarget,
  nameserversAt,
  stageAt,
  VERCEL_CNAME,
  VERCEL_IP
} from './dns';
import { ownedDomain, removeDns, route, setDns, setNameservers } from './domains';
import { accounts } from './hosted/state';
import { deleteRecord, isHostingNs, saveRecord } from './hosted/zone';
import { stopRedirect } from './names/redirects';
import { names, onHold } from './names/state';
import { web } from './state';
import { cleanDomain, registrableDomain } from './tlds';
import type { DnsRecord, DomainRecord, HostingProject } from '@/contracts/web';
import type { Id } from '@/contracts/common';

/**
 * Leads a domain of the player to their site without a single record typed by hand: finds out who answers for the domain
 * today, writes there what is missing, takes away what stands in the way, and leaves mail and everything else alone.
 */

export interface Pointed {
  ok: boolean;
  host: string;
  /** What was changed, one plain sentence each. Empty: it was right already. */
  did: string[];
  /** Why it could not be done. */
  problem?: 'not_yours' | 'expired' | 'on_hold';
  text?: string;
}

/** Another provider keeps the records: its own list has to be changed, not only what resolvers hear. */
export interface ZoneKeeper {
  /** Does it answer for this domain right now? */
  keeps(domain: DomainRecord): boolean;
  name: string;
  rows(domain: DomainRecord): Row[];
  remove(domain: DomainRecord, ids: Id[]): void;
  add(domain: DomainRecord, row: Omit<Row, 'id'>): void;
}
export type Row = Pick<DnsRecord, 'id' | 'type' | 'name' | 'value'>;

const keepers: ZoneKeeper[] = [];
/** Cloudflare for example says here how its zones are changed. */
export const addZoneKeeper = (keeper: ZoneKeeper): (() => void) => {
  keepers.push(keeper);
  return () => void keepers.splice(keepers.indexOf(keeper), 1);
};

/** The records at the registrar itself, and those of Vercel's nameservers, which live in the same list. */
const atRegistrar: Omit<ZoneKeeper, 'keeps' | 'name'> = {
  rows: (domain) => web.get().domains[domain.id]?.dns ?? [],
  remove: (domain, ids) => ids.forEach((id) => removeDns(domain.id, id)),
  add: (domain, row) => setDns(domain.id, { ...row, ttl: 300 })
};

const cPanel: ZoneKeeper = {
  name: 'cPanel',
  keeps: (domain) =>
    nameserversAt(domain, clock.now()).some(isHostingNs) &&
    accounts().some(({ zone }) => zone.some((r) => r.zone === domain.name)),
  rows: (domain) =>
    accounts()
      .flatMap(({ zone }) => zone)
      .filter((r) => r.zone === domain.name)
      .map(({ id, type, name, value }) => ({ id, type, name, value })),
  remove(domain, ids) {
    const account = accounts().find(({ zone }) => zone.some((r) => r.zone === domain.name));
    if (account) for (const id of ids) deleteRecord(account.id, id);
  },
  add(domain, { type, name, value }) {
    const account = accounts().find(({ zone }) => zone.some((r) => r.zone === domain.name));
    if (account) saveRecord(account.id, { zone: domain.name, type, name, value, ttl: 300 });
  }
};

/** '@' for the domain itself, otherwise the part before it. */
const labelOf = (name: string, zone: string): string => {
  const clean = name.trim().toLowerCase().replace(/\.$/, '');
  if (!clean || clean === '@' || clean === zone) return '@';
  return clean.endsWith(`.${zone}`) ? clean.slice(0, -zone.length - 1) : clean;
};
const bare = (value: string): string => value.trim().toLowerCase().replace(/\.$/, '');
const list = (words: string[]): string =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

const failed = (host: string, problem: Pointed['problem'], text: string): Pointed => ({
  ok: false,
  host,
  did: [],
  problem,
  text
});

/** Makes a host on one of the player's domains lead to Vercel. */
export function pointHere(input: string): Pointed {
  const host = input.trim().toLowerCase().replace(/\.$/, '');
  const domain = ownedDomain(host);
  if (!domain) return failed(host, 'not_yours', `${registrableDomain(host)} is not one of your domains.`);
  const now = clock.now();
  if (stageAt(domain, now) !== 'active')
    return failed(host, 'expired', `${domain.name} has expired. Renew it, then it works again.`);
  if (onHold(domain.registrar, now))
    return failed(
      host,
      'on_hold',
      `${domain.registrar} has put your domains on hold until you confirm your contact address. The link is in your mail.`
    );
  const did: string[] = [];
  if (names.get().redirects?.[host]) {
    stopRedirect(host);
    did.push(`Stopped the redirect of ${host}`);
  }

  // Nameservers that nobody runs, or only half of Vercel's: nothing that is written anywhere else would be heard.
  const wanted = domain.nameservers;
  const vercel = wanted.some((ns) => /vercel/i.test(ns));
  const answers = keepers.some((k) => k.keeps(domain)) || cPanel.keeps(domain);
  if (vercel ? !wanted.every(isVercelNameserver) : !answers && !heard(domain)) {
    const next = vercel
      ? ['ns1.vercel-dns.com', 'ns2.vercel-dns.com']
      : ['dns1.registrar-servers.com', 'dns2.registrar-servers.com'];
    setNameservers(domain.id, next);
    did.push(`Nameservers of ${domain.name} set to ${list(next)}`);
  }

  const keeper = keepers.find((k) => k.keeps(domain)) ?? (cPanel.keeps(domain) ? cPanel : undefined);
  const zone = keeper ?? atRegistrar;
  const label = labelOf(host, domain.name);
  const own = (web.get().domains[domain.id]?.nameservers ?? wanted).every(isVercelNameserver);
  const right = (row: Row): boolean =>
    row.type === 'A'
      ? isVercelTarget({ addresses: [row.value], canonical: '' })
      : bare(row.value) === VERCEL_CNAME;
  const rows = zone.rows(domain);
  const mine = rows.filter((row) => labelOf(row.name, domain.name) === label);
  const wrong = [
    ...mine
      .filter(({ type }) => type === 'A' || type === 'AAAA' || type === 'CNAME')
      .filter((row) => !right(row)),
    // Typed into the records instead of the nameservers: it does nothing there, or takes the name away from here.
    ...rows.filter(
      ({ type, name, value }) =>
        type === 'NS' &&
        (/vercel/i.test(name) || /vercel/i.test(value) || labelOf(name, domain.name) === label)
    )
  ];
  const [first, ...twice] = mine.filter((row) => (row.type === 'A' || row.type === 'CNAME') && right(row));
  const gone = [...new Map([...wrong, ...twice].map((row) => [row.id, row])).values()];
  if (gone.length) {
    zone.remove(
      domain,
      gone.map(({ id }) => id)
    );
    did.push(`Removed ${list(gone.map(({ type, name, value }) => `${type} ${name} ${bare(value)}`))}`);
  }
  // Vercel's own nameservers answer for every host by themselves.
  if (!first && !own) {
    const row: Omit<Row, 'id'> =
      label === '@'
        ? { type: 'A', name: '@', value: VERCEL_IP }
        : { type: 'CNAME', name: label, value: `${VERCEL_CNAME}.` };
    zone.add(domain, row);
    did.push(`Added ${row.type} ${row.name} ${bare(row.value)}${keeper ? ` at ${keeper.name}` : ''}`);
  }
  return { ok: true, host, did };
}

/** Does anybody at all answer for this domain? */
const heard = (domain: DomainRecord): boolean =>
  !domain.dns.length || !!route(domain.name)?.addresses.length || !!route(`www.${domain.name}`)?.canonical;

/** Everything in one go: the domain belongs to the project, `www` comes along, and both lead here. */
export function connectDomain(projectId: Id, input: string): Pointed {
  const typed = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[/?#].*$/, '');
  const clean = cleanDomain(typed);
  const apex = registrableDomain(clean);
  const domain = ownedDomain(clean);
  if (!domain) return failed(clean, 'not_yours', `${apex} is not one of your domains.`);
  const project = web.get().projects[projectId];
  if (!project) return failed(clean, undefined, 'This project does not exist any more.');
  const whole = clean === apex;
  // `www` as the main address stays what the player chose.
  const main =
    whole && project.domains.some((d) => d.name === `www.${apex}` && !d.redirect) ? `www.${apex}` : clean;
  const did: string[] = [];
  const hosts = whole ? [apex, `www.${apex}`] : [clean];
  for (const other of Object.values(web.get().projects))
    if (other.id !== projectId && other.domains.some(({ name }) => hosts.includes(name))) {
      for (const name of hosts) removeDomain(other.id, name);
      did.push(`Took ${clean} off your project ${other.name}`);
    }
  for (const name of hosts) {
    const there = web.get().projects[projectId]?.domains.find((d) => d.name === name);
    if (!there) {
      addDomain(projectId, name, name === main ? undefined : main);
      did.push(`Added ${name} to ${project.name}`);
    }
  }
  for (const name of hosts) {
    const pointed = pointHere(name);
    if (!pointed.ok) return { ...pointed, did: [...did, ...pointed.did] };
    did.push(...pointed.did);
  }
  return { ok: true, host: main, did };
}

/** How a domain stood before somebody changed it: on which projects, and what its records said. */
export interface Before {
  domain: string;
  /** Names of this domain by project. */
  projects: Record<Id, HostingProject['domains']>;
  nameservers?: string[];
  rows?: Omit<Row, 'id'>[];
  /** Hosts Namecheap sent on to another address. */
  redirects?: Record<string, { to: string; permanent: boolean }>;
}

const under = (apex: string, name: string): boolean => name === apex || name.endsWith(`.${apex}`);
const keeperOf = (domain: DomainRecord): Omit<ZoneKeeper, 'keeps' | 'name'> =>
  keepers.find((k) => k.keeps(domain)) ?? (cPanel.keeps(domain) ? cPanel : atRegistrar);

export function rememberDomain(name: string): Before {
  const apex = registrableDomain(cleanDomain(name));
  const domain = ownedDomain(apex);
  return {
    domain: apex,
    projects: Object.fromEntries(
      Object.values(web.get().projects).flatMap(({ id, domains }) => {
        const mine = domains.filter((one) => under(apex, one.name));
        return mine.length ? [[id, mine.map((one) => ({ ...one }))]] : [];
      })
    ),
    ...(domain && {
      nameservers: [...domain.nameservers],
      rows: keeperOf(domain)
        .rows(domain)
        .map(({ type, name: label, value }) => ({ type, name: label, value })),
      redirects: Object.fromEntries(
        Object.entries(names.get().redirects ?? {}).filter(([host]) => under(apex, host))
      )
    })
  };
}

/** Everything about a domain as it was: the projects it was on, its records, its nameservers. */
export function putBackDomain({ domain: apex, projects, nameservers, rows, redirects }: Before): void {
  web.set((s) => {
    for (const project of Object.values(s.projects))
      project.domains = [
        ...project.domains.filter((one) => !under(apex, one.name)),
        ...(projects[project.id] ?? []).map((one) => ({ ...one }))
      ];
  });
  const domain = ownedDomain(apex);
  if (!domain || !rows || !nameservers) return;
  if (nameservers.join() !== domain.nameservers.join()) setNameservers(domain.id, nameservers);
  const zone = keeperOf(ownedDomain(apex) ?? domain);
  const word = ({ type, name, value }: Omit<Row, 'id'>): string =>
    `${type} ${labelOf(name, apex)} ${bare(value)}`;
  const there = zone.rows(domain);
  zone.remove(
    domain,
    there.filter((row) => !rows.some((one) => word(one) === word(row))).map(({ id }) => id)
  );
  for (const row of rows) if (!there.some((one) => word(one) === word(row))) zone.add(domain, row);
  if (redirects && Object.keys(redirects).length)
    names.set((s) => void (s.redirects = { ...s.redirects, ...redirects }));
}

/**
 * Once per world: names that were put on a site before their records were set by themselves, and that lead nowhere yet.
 * What leads to another host stays: that may be meant.
 */
export function connectWaiting(): void {
  if (web.get().connected) return;
  web.set((s) => void (s.connected = true));
  for (const project of Object.values(web.get().projects))
    for (const { name } of project.domains) {
      if (!ownedDomain(name)) continue;
      const target = route(name);
      if (!target?.addresses.length || isParkingTarget(target)) pointHere(name);
    }
}
