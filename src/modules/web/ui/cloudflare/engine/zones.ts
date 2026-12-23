import { clock, DAY, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { service } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { deliverEmail, greeting, notify } from '@/world/comms';
import { setMethodOnFile } from '@/world/methods';
import { cancelSubscription, money, subscribe, usd } from '@/world/money';
import { cleanDomain, domainProblem, web } from '../../../engine';
import { nameserversAt, stageAt } from '../../../engine/dns';
import { isRegistered } from '../../../engine/domains';
import { recordProblem } from '../../shared/records';
import {
  AUTO,
  canProxy,
  cloudflare,
  RECORD_LIMIT,
  REGISTRAR,
  SERVICE,
  shortName,
  siteNamed,
  writeAudit
} from './state';
import type { DnsRecord, DomainRecord } from '@/contracts/web';
import type { PaySource } from '@/contracts/money';
import type { Id, Ms } from '@/contracts/common';
import type { Site, ZoneRecord } from './state';

export const PRO_PRICE = 2500;
const FROM = { name: 'Cloudflare', email: 'noreply@notify.cloudflare.com' };

const HOSTS = [
  'ada',
  'bob',
  'cass',
  'dina',
  'elle',
  'finn',
  'gina',
  'hugh',
  'iris',
  'jake',
  'kay',
  'leo',
  'maya',
  'noah'
];
const nameserversFor = (name: string): string[] =>
  rng(hash(name))
    .sample(HOSTS, 2)
    .map((host) => `${host}.ns.cloudflare.com`);

export const ownDomain = (name: string): DomainRecord | undefined =>
  Object.values(web.get().domains).find((d) => d.name === name && stageAt(d, clock.now()) !== 'released');

/** The registrar takes the nameservers of an expired domain for its own page. */
export const isExpired = (domain: DomainRecord, at: Ms): boolean => stageAt(domain, at) !== 'active';

const pointsHere = (site: Site, domain: DomainRecord, at: Ms): boolean => {
  if (isExpired(domain, at)) return false;
  const live = nameserversAt(domain, at);
  return site.nameservers.every((ns) => live.includes(ns));
};

const toZone = (r: DnsRecord, zone: string): ZoneRecord => {
  const mail = r.type === 'MX' ? /^(\d+)\s+(.+)$/.exec(r.value.trim()) : null;
  const type = r.type;
  return {
    id: newId('rec'),
    type,
    name: shortName(r.name, zone),
    content: (mail ? mail[2] : r.value).replace(type === 'TXT' ? /$^/ : /\.$/, ''),
    proxied: canProxy(type),
    ttl: AUTO,
    comment: '',
    ...(type === 'MX' && { priority: mail ? Number(mail[1]) : 10 }),
    editedAt: clock.now()
  };
};

const toDns = (r: ZoneRecord, liveAt: Ms): DnsRecord => ({
  id: r.id,
  type: r.type,
  name: r.name,
  value: r.type === 'MX' ? `${r.priority ?? 10} ${r.content}` : r.content,
  ttl: r.ttl === AUTO ? 300 : r.ttl,
  liveAt
});

/** Hands our zone to the resolvers: from now on they ask us. */
function serve(site: Site, domain: DomainRecord, at: Ms): void {
  web.set((s) => {
    s.domains[domain.id].dns = site.records.map((r) => toDns(r, at));
    delete s.stale[domain.id];
  });
}

/** Looks a domain up and copies the records it has today. Throws why it cannot be added. */
export async function addSite(input: string): Promise<Site> {
  const account = currentAccount(SERVICE);
  if (!account) throw new Error('Log in first.');
  const name = cleanDomain(input);
  const problem = domainProblem(name);
  if (problem) throw new Error(problem);
  const known = siteNamed(name);
  if (known) return known;
  const registered = await isRegistered(name);
  if (registered === null) throw new Error('We could not look up this domain. Try again in a moment.');
  const domain = ownDomain(name);
  if (!registered && !domain)
    throw new Error(`${name} is not a registered domain. Register it first, or check the spelling.`);
  const now = clock.now();
  const site: Site = {
    id: newId('zone'),
    owner: account.id,
    name,
    plan: 'free',
    status: 'setup',
    addedAt: now,
    nameservers: domain?.registrar === REGISTRAR ? domain.nameservers : nameserversFor(name),
    before: domain ? nameserversAt(domain, now) : [],
    records: domain
      ? domain.dns.filter((r) => r.type !== 'NS' || r.name !== '@').map((r) => toZone(r, name))
      : [],
    ssl: 'full',
    starred: false
  };
  cloudflare.set((s) => void (s.sites[site.id] = site));
  writeAudit(account.id, 'Site added', name, now);
  if (domain && pointsHere(site, domain, now)) activate(site.id, now);
  return cloudflare.get().sites[site.id];
}

/** The records are reviewed; now the owner has to change the nameservers. */
export function awaitNameservers(siteId: Id): void {
  const site = cloudflare.get().sites[siteId];
  if (!site || site.status !== 'setup') return;
  cloudflare.set((s) => void (s.sites[siteId].status = 'pending'));
  deliverEmail({
    from: FROM,
    brand: 'cloudflare',
    subject: `Change your nameservers to activate ${site.name} on Cloudflare`,
    text: `${greeting()}

${site.name} is almost ready. Sign in to your registrar and replace the nameservers of the domain with these two:

${site.nameservers.join('\n')}

We notice the change within a few seconds and send you another email when ${site.name} is active.`,
    category: 'updates'
  });
}

function activate(siteId: Id, at: Ms): void {
  const site = cloudflare.get().sites[siteId];
  const domain = ownDomain(site.name);
  if (!domain) return;
  const first = site.status !== 'active';
  cloudflare.set((s) => {
    const active = s.sites[siteId];
    active.status = 'active';
    active.activatedAt = at;
    active.oldZone = domain.dns.map((r) => ({ ...r }));
  });
  serve(site, domain, at);
  writeAudit(site.owner, 'Site activated', site.name, at);
  if (!first || domain.registrar === REGISTRAR) return;
  deliverEmail({
    from: FROM,
    brand: 'cloudflare',
    subject: `Status Active: ${site.name} is active on a Cloudflare ${site.plan === 'pro' ? 'Pro' : 'Free'} plan`,
    text: `${greeting()}

Great news: ${site.name} now uses Cloudflare. DNS requests for it are answered by us, and visitors of proxied records go through our network.

Manage it: https://dash.cloudflare.com/${site.name}`,
    category: 'updates',
    at
  });
  notify({
    appId: 'gmail',
    title: 'Cloudflare',
    body: `${site.name} is active on Cloudflare`,
    group: 'cloudflare',
    at
  });
}

/** Another provider answers now. It has the zone the domain had before it came here. */
function leave(site: Site, domain: DomainRecord, at: Ms): void {
  cloudflare.set((s) => void (s.sites[site.id].status = 'moved'));
  web.set((s) => void (s.domains[domain.id].dns = (site.oldZone ?? []).map((r) => ({ ...r }))));
  writeAudit(site.owner, 'Nameservers moved away', site.name, at);
  deliverEmail({
    from: FROM,
    brand: 'cloudflare',
    subject: `${site.name} is no longer using Cloudflare`,
    text: `${greeting()}

The nameservers of ${site.name} do not point to Cloudflare any more, so we have stopped serving it. If this was a mistake, set them back at your registrar:

${site.nameservers.join('\n')}

Otherwise we delete the site in 7 days.`,
    category: 'updates',
    important: true,
    at
  });
}

/** Notices nameserver changes in both directions, and domains bought from our own registrar. */
export function settleZones(at: Ms): void {
  endPlans(at);
  const owner = currentAccount(SERVICE)?.id;
  for (const site of Object.values(cloudflare.get().sites)) {
    const domain = ownDomain(site.name);
    if (!domain) {
      if (site.status === 'active' || site.status === 'moved')
        cloudflare.set((s) => void (s.sites[site.id].status = 'pending'));
      continue;
    }
    const here = pointsHere(site, domain, at);
    // The registry's switch happened at a known moment, also when nobody was looking.
    const changed = isExpired(domain, at) ? domain.expiresAt : domain.nameserversLiveAt;
    const since = Math.max(site.addedAt, Math.min(at, changed ?? at));
    if (here && (site.status === 'pending' || site.status === 'moved')) activate(site.id, since);
    if (!here && site.status === 'active') leave(site, domain, since);
  }
  if (!owner) return;
  for (const domain of Object.values(web.get().domains))
    if (domain.registrar === REGISTRAR && stageAt(domain, at) !== 'released' && !siteNamed(domain.name))
      void addSite(domain.name);
}

/** Asks the registry again; answers whether the site is active now. */
export function checkNameservers(siteId: Id): boolean {
  settleZones(clock.now());
  return cloudflare.get().sites[siteId]?.status === 'active';
}

export function removeSite(siteId: Id): string | null {
  const site = cloudflare.get().sites[siteId];
  if (!site) return null;
  const domain = ownDomain(site.name);
  if (domain?.registrar === REGISTRAR)
    return `${site.name} is registered with Cloudflare Registrar and must stay here as long as it is.`;
  if (site.subscriptionId) cancelSubscription(site.subscriptionId);
  // Nobody answers for a domain that still points here.
  if (domain && site.status === 'active') web.set((s) => void (s.domains[domain.id].dns = []));
  cloudflare.set((s) => void delete s.sites[siteId]);
  writeAudit(site.owner, 'Site removed', site.name);
  return null;
}

/* ------------------------------------------------------ records ---------------------------------------------------- */

export type RecordInput = Omit<ZoneRecord, 'id' | 'editedAt'> & { id?: Id };

export function saveRecord(siteId: Id, input: RecordInput): string | null {
  const site = cloudflare.get().sites[siteId];
  if (!site) return 'This site was removed.';
  if (!input.id && site.records.length >= RECORD_LIMIT[site.plan])
    return `This plan contains ${RECORD_LIMIT[site.plan]} records. Upgrade to add more.`;
  const name = shortName(input.name, site.name);
  const value = input.content.trim();
  // The root may be a CNAME here: it is flattened to addresses.
  const problem = recordProblem(
    { id: input.id, type: input.type, name, value },
    {
      name: site.name,
      dns: site.records
        .filter((r) => !(name === '@' && (r.type === 'MX' || r.type === 'TXT')))
        .map((r) => toDns(r, 0))
    }
  );
  if (problem) return problem;
  if (input.type === 'CNAME' && shortName(value, site.name) === name)
    return 'A record cannot point to itself.';
  const now = clock.now();
  const record: ZoneRecord = {
    ...input,
    id: input.id ?? newId('rec'),
    name,
    content: value,
    proxied: input.proxied && canProxy(input.type),
    ttl: input.proxied && canProxy(input.type) ? AUTO : input.ttl,
    priority: input.type === 'MX' ? (input.priority ?? 10) : undefined,
    comment: input.comment.trim().slice(0, 100),
    editedAt: now
  };
  cloudflare.set((s) => {
    const { records } = s.sites[siteId];
    const at = records.findIndex(({ id }) => id === record.id);
    if (at < 0) records.push(record);
    else records[at] = record;
  });
  const domain = site.status === 'active' ? ownDomain(site.name) : undefined;
  if (domain) {
    const dns = toDns(record, now);
    if (domain.dns.some(({ id }) => id === record.id)) service('web').setDns(domain.id, dns);
    else web.set((s) => void s.domains[domain.id].dns.push(dns));
  }
  writeAudit(
    site.owner,
    input.id ? 'DNS record edited' : 'DNS record added',
    `${record.type} ${name} (${site.name})`,
    now
  );
  return null;
}

export function removeRecords(siteId: Id, ids: Id[]): void {
  const site = cloudflare.get().sites[siteId];
  if (!site) return;
  const domain = site.status === 'active' ? ownDomain(site.name) : undefined;
  for (const id of ids) {
    const record = site.records.find((r) => r.id === id);
    if (!record) continue;
    if (domain) service('web').removeDns(domain.id, id);
    writeAudit(site.owner, 'DNS record deleted', `${record.type} ${record.name} (${site.name})`);
  }
  cloudflare.set((s) => {
    s.sites[siteId].records = s.sites[siteId].records.filter(({ id }) => !ids.includes(id));
  });
}

/* --------------------------------------------------- settings, plan ------------------------------------------------ */

export function changeSite(
  siteId: Id,
  patch: Partial<Pick<Site, 'ssl' | 'starred' | 'alwaysHttps' | 'underAttack' | 'rateLimit'>>,
  note?: string
): void {
  const site = cloudflare.get().sites[siteId];
  if (!site) return;
  cloudflare.set((s) => void Object.assign(s.sites[siteId], patch));
  if (note) writeAudit(site.owner, note, site.name);
}

export function purgeCache(siteId: Id): void {
  const now = clock.now();
  const site = cloudflare.get().sites[siteId];
  cloudflare.set((s) => void (s.sites[siteId].purgedAt = now));
  writeAudit(site.owner, 'Cache purged', site.name, now);
}

/** The certificate for the edge is issued right after activation. */
export const certificateAt = (site: Site): Ms | null =>
  site.activatedAt === undefined ? null : site.activatedAt + rng(`edge:${site.name}`).int(3, 6) * SECOND;
export const CERTIFICATE_LIFE = 90 * DAY;

export function upgradeSite(siteId: Id, source: PaySource): string | null {
  const site = cloudflare.get().sites[siteId];
  if (!site || site.plan === 'pro') return null;
  const started = subscribe({
    merchant: 'Cloudflare',
    plan: `Pro Plan, ${site.name}`,
    amountCents: PRO_PRICE,
    interval: 'month',
    source,
    category: 'hosting',
    ref: `cloudflare:${siteId}`
  });
  if (!started.ok) return started.message;
  setMethodOnFile(SERVICE, source);
  cloudflare.set((s) => {
    s.sites[siteId].plan = 'pro';
    s.sites[siteId].subscriptionId = started.subscription.id;
  });
  writeAudit(site.owner, 'Plan changed to Pro', site.name);
  deliverEmail({
    from: { name: 'Cloudflare', email: 'noreply@notify.cloudflare.com' },
    brand: 'cloudflare',
    subject: `Your Cloudflare subscription for ${site.name}`,
    text: `${greeting()}

${site.name} is now on the Pro plan for ${usd(PRO_PRICE)} per month. The first month is paid. You can go back to the Free plan at any time on the Billing page.`,
    category: 'updates'
  });
  return null;
}

/** Cloudflare pays for the plan itself: a project it sponsors has no subscription. */
export function sponsorSite(siteId: Id): void {
  const site = cloudflare.get().sites[siteId];
  cloudflare.set((s) => void (s.sites[siteId].plan = 'pro'));
  writeAudit(site.owner, 'Plan changed to Pro, sponsored by Cloudflare', site.name);
}

/** The Pro plan stays until the end of the paid month; `settleZones` ends it. A sponsored one ends at once. */
export const downgradeSite = (site: Site): void => {
  if (site.subscriptionId) cancelSubscription(site.subscriptionId);
  else cloudflare.set((s) => void (s.sites[site.id].plan = 'free'));
  writeAudit(site.owner, 'Pro plan cancelled', site.name);
};

function endPlans(at: Ms): void {
  const { subscriptions } = money.get();
  for (const { id, subscriptionId } of Object.values(cloudflare.get().sites)) {
    const paid = subscriptionId ? subscriptions[subscriptionId] : undefined;
    if (paid?.status !== 'canceled' || paid.nextAt > at) continue;
    cloudflare.set((s) => {
      s.sites[id].plan = 'free';
      s.sites[id].subscriptionId = undefined;
    });
  }
}
