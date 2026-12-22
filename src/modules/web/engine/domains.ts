import { mirror } from '@/mirror';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { deliverEmail, greeting } from '@/world/comms';
import { cancelSubscription, charge, money, subscribe, usd } from '@/world/money';
import type {} from '@/contracts/events';
import {
  follow,
  GRACE,
  PARKING_CNAME,
  PARKING_IP,
  registryDelay,
  recordsFor,
  REDEMPTION,
  stageAt,
  zoneAt
} from './dns';
import { delegationOf, labelPrice } from './names/appraise';
import { hostedRecords } from './hosted/hook';
import { names, onHold } from './names/state';
import { registrations, web } from './state';
import { cleanDomain, domainProblem, priceOf, registrableDomain, TLDS, splitDomain } from './tlds';
import type { Answer } from './dns';
import type { DnsRecord, DomainQuote, DomainRecord } from '@/contracts/web';
import type { PaySource } from '@/contracts/money';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

type Notice = 'month' | 'week' | 'expired' | 'redemption';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'web.domain.notice': { domainId: Id; notice: Notice };
  }
}

const YEAR = 365 * DAY;
/** The same day of a later year, leap years included. */
const yearsOn = (at: Ms, years: number): Ms => {
  const day = new Date(at);
  return day.setUTCFullYear(day.getUTCFullYear() + years);
};
/** Registrars try the card well before the last day, so a declined card can be fixed in time. */
const RENEW_AHEAD = 14 * DAY;
const REDEMPTION_FEE = 8000;

/* ------------------------------------------------- registration data ---------------------------------------------- */

const asking = new Map<string, Promise<boolean | null>>();

/** Second opinion for registries without RDAP: a delegated name has NS records. */
async function delegated(name: string): Promise<boolean | null> {
  try {
    const response = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=NS`, {
      signal: AbortSignal.timeout(8000)
    });
    const { Status } = (await response.json()) as { Status: number };
    return Status === 3 ? false : Status === 0 ? true : null;
  } catch {
    return null;
  }
}

/** What is known already, without asking. Undefined: never checked (or too long ago). */
export function knownRegistration(name: string): boolean | undefined {
  const known = registrations.get().names[name];
  // Whoever bought it from the player keeps it, whatever the real registry says.
  if (names.get().gone[name]) return true;
  if (!known) return undefined;
  return clock.now() - known.at < (known.registered ? 30 * DAY : DAY) ? known.registered : undefined;
}

/** Is this name registered in reality? Null when nobody could tell. */
export async function isRegistered(name: string): Promise<boolean | null> {
  const known = knownRegistration(name);
  // What was saved before says nothing about where the name leads.
  const complete = known === false || !!registrations.get().names[name]?.nameservers;
  if (known !== undefined && complete) return known;
  const running = asking.get(name);
  if (running) return running;
  const ask = (async () => {
    const info = await mirror.domain(name).catch(() => null);
    const registered = info?.registered ?? known ?? (await delegated(name));
    if (registered !== null)
      registrations.set((s) => {
        s.names[name] = {
          registered,
          registrar: info?.registrar,
          createdAt: info?.createdAt,
          expiresAt: info?.expiresAt,
          nameservers: info ? (info.nameservers ?? []) : undefined,
          at: clock.now()
        };
      });
    return registered;
  })().finally(() => asking.delete(name));
  asking.set(name, ask);
  return ask;
}

/* ---------------------------------------------------- owned here -------------------------------------------------- */

export const ownedDomain = (host: string): DomainRecord | undefined => {
  const name = registrableDomain(host);
  const now = clock.now();
  return Object.values(web.get().domains).find((d) => d.name === name && stageAt(d, now) !== 'released');
};

export function dnsAnswers(domain: DomainRecord, at = clock.now()): Answer[] {
  if (onHold(domain.registrar, at)) return [];
  const answers = zoneAt({ domain, stale: web.get().stale[domain.id] ?? [] }, at);
  const servers = answers.filter(({ type }) => type === 'NS').map(({ value }) => value);
  return servers.length ? [...answers, ...hostedRecords(domain.name, servers, at)] : answers;
}

/** Where a host on one of the player's domains leads; null when the domain is not theirs. */
export function route(host: string, at = clock.now()): ReturnType<typeof follow> | null {
  if (!ownedDomain(host)) return null;
  return follow(host, (name) => {
    const domain = ownedDomain(name);
    return domain ? dnsAnswers(domain, at) : null;
  });
}

export function dig(host: string, type: DnsRecord['type']): Answer[] {
  const domain = ownedDomain(host);
  if (!domain) return [];
  const records = recordsFor(dnsAnswers(domain), host);
  return records.filter((r) => r.type === type || (r.type === 'CNAME' && type !== 'NS' && type !== 'MX'));
}

export function acceptsMail(host: string): boolean {
  const domain = ownedDomain(host);
  return !!domain && recordsFor(dnsAnswers(domain), host).some(({ type }) => type === 'MX');
}

/* --------------------------------------------------- registration ------------------------------------------------- */

export async function checkDomain(input: string, registrar?: string): Promise<DomainQuote> {
  const name = cleanDomain(input);
  const none = { name, available: false, premium: false, priceCents: 0, renewalCents: 0, minYears: 1 };
  const problem = domainProblem(name);
  if (problem) return { ...none, reason: problem };
  const { first, renewal, minYears } = priceOf(name, registrar);
  const quote = {
    ...none,
    priceCents: first,
    renewalCents: renewal,
    minYears,
    premium: first > 0 && first === renewal && first > TLDS[splitDomain(name).tld].renewal * 1.5
  };
  if (ownedDomain(name)) return { ...quote, reason: 'You already own this domain.' };
  const registered = await isRegistered(name);
  if (registered === null)
    return { ...quote, unknown: true, reason: 'The registry did not answer. Try again in a moment.' };
  if (!registered) return { ...quote, available: true };
  if (Object.values(names.get().moves).some((m) => m.name === name))
    return { ...quote, reason: 'Paid for and on its way to you.' };
  const { createdAt, nameservers } = registrations.get().names[name] ?? {};
  const { market } = delegationOf(nameservers);
  return {
    ...quote,
    premium: false,
    createdAt,
    taken: true,
    ...(market && !names.get().gone[name]
      ? { sale: { market, priceCents: labelPrice(name, market, createdAt) } }
      : {}),
    reason: `Registered${createdAt ? ` in ${new Date(createdAt).getFullYear()}` : ''}`
  };
}

const NAMESERVERS: [RegExp, (seed: number) => string[]][] = [
  [
    /cloudflare/i,
    (seed) => {
      const r = rng(seed);
      const names = r.sample(
        [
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
        ],
        2
      );
      return names.map((n) => `${n}.ns.cloudflare.com`);
    }
  ],
  [/vercel/i, () => ['ns1.vercel-dns.com', 'ns2.vercel-dns.com']],
  [/godaddy/i, () => ['ns41.domaincontrol.com', 'ns42.domaincontrol.com']],
  [/./, () => ['dns1.registrar-servers.com', 'dns2.registrar-servers.com']]
];

function firstZone(registrar: string, now: Ms): DnsRecord[] {
  // Cloudflare and Vercel start with an empty zone; the others park the name on their own page.
  if (/cloudflare|vercel/i.test(registrar)) return [];
  const base = { ttl: 1800, liveAt: now };
  return [
    { ...base, id: newId('dns'), type: 'A', name: '@', value: PARKING_IP },
    { ...base, id: newId('dns'), type: 'CNAME', name: 'www', value: `${PARKING_CNAME}.` }
  ];
}

export async function registerDomain(
  input: string,
  opts: { registrar: string; years: number; autoRenew: boolean; privacy: boolean; source?: PaySource }
): Promise<DomainRecord> {
  const autoRenew = opts.autoRenew && !!opts.source;
  const quote = await checkDomain(input, opts.registrar);
  if (!quote.available) throw new Error(quote.reason ?? `${quote.name} is not available.`);
  const years = Math.min(10, Math.max(quote.minYears, Math.round(opts.years)));
  const now = clock.now();
  const id = newId('dom');
  if (opts.source) {
    const paid = charge({
      source: opts.source,
      amountCents: quote.priceCents + quote.renewalCents * (years - 1),
      merchant: opts.registrar,
      memo: `${quote.name} domain registration, ${years} ${years === 1 ? 'year' : 'years'}`,
      category: 'domains',
      ref: `domain:${id}`
    });
    if (!paid.ok) throw new Error(paid.message);
  }
  const domain: DomainRecord = {
    id,
    name: quote.name,
    registrar: opts.registrar,
    registeredAt: now,
    expiresAt: yearsOn(now, years),
    autoRenew,
    privacy: opts.privacy,
    nameservers: NAMESERVERS.find(([match]) => match.test(opts.registrar))![1](hash(quote.name)),
    dns: firstZone(opts.registrar, now),
    renewalCents: quote.renewalCents,
    locked: true
  };
  web.set((s) => void (s.domains[id] = domain));
  if (autoRenew && opts.source) startRenewals(id, opts.source);
  scheduleNotices(domain);
  deliverEmail({
    from: { name: opts.registrar, email: `support@${registrarHost(opts.registrar)}` },
    brand: brandOf(opts.registrar),
    subject: `Domain registration confirmation: ${quote.name}`,
    text: `${greeting()}

${quote.name} is now registered in your name.

Registered: ${date(now)}
Expires: ${date(domain.expiresAt)}
Auto-renew: ${autoRenew ? `on, ${usd(quote.renewalCents)} per year` : 'off'}
WHOIS privacy: ${opts.privacy ? 'on' : 'off'}
Nameservers: ${domain.nameservers.join(', ')}

It works right away. Connect it to a site, or change its records, whenever you like.`,
    category: 'updates'
  });
  bus.emit('domain.registered', web.get().domains[id]);
  return web.get().domains[id];
}

/**
 * A name that belonged to somebody else is the player's from now on. The registration runs on to the day it was paid for
 * by the one before; like every change of owner it adds nothing to it.
 */
export function acquireDomain(
  name: string,
  opts: { autoRenew: boolean; privacy: boolean; source?: PaySource; at?: Ms; registrar?: string }
): DomainRecord {
  const owned = ownedDomain(name);
  if (owned) return owned;
  const now = clock.now();
  const registrar = opts.registrar ?? 'Namecheap';
  const paidUntil = registrations.get().names[name]?.expiresAt ?? 0;
  const id = newId('dom');
  const domain: DomainRecord = {
    id,
    name,
    registrar,
    registeredAt: opts.at ?? now,
    // A public date can be in the past already when the renewal has not been written down yet.
    expiresAt: paidUntil > now + 14 * DAY ? paidUntil : now + YEAR,
    autoRenew: false,
    privacy: opts.privacy,
    nameservers: NAMESERVERS.find(([match]) => match.test(registrar))![1](hash(name)),
    dns: firstZone(registrar, now),
    renewalCents: priceOf(name, registrar).renewal,
    locked: true
  };
  web.set((s) => void (s.domains[id] = domain));
  if (opts.autoRenew && opts.source) startRenewals(id, opts.source);
  scheduleNotices(domain);
  bus.emit('domain.registered', web.get().domains[id]);
  return web.get().domains[id];
}

/** The other way round: somebody else holds it now, and everything that ran on it stops. */
export function giveAway(domainId: Id, to?: Id, at: Ms = clock.now()): void {
  const domain = web.get().domains[domainId];
  if (!domain || domain.releasedAt) return;
  if (domain.subscriptionId) cancelSubscription(domain.subscriptionId);
  for (const notice of Object.keys(noticeTimes(domain))) cancelTask(`web.domain:${domainId}:${notice}`);
  web.set((s) => {
    s.domains[domainId].releasedAt = at;
    s.domains[domainId].autoRenew = false;
    s.domains[domainId].subscriptionId = undefined;
  });
  names.set((s) => void (s.gone[domain.name] = { at, to }));
}

const date = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });
const registrarHost = (registrar: string): string =>
  registrar.includes('.')
    ? registrar.toLowerCase()
    : `${registrar.toLowerCase().replace(/[^a-z0-9]/g, '')}.com`;
const brandOf = (registrar: string): string => registrar.toLowerCase().replace(/[^a-z]/g, '');

/* ----------------------------------------------------- renewals --------------------------------------------------- */

function startRenewals(domainId: Id, source: PaySource): void {
  const domain = web.get().domains[domainId];
  if (!domain) return;
  if (domain.subscriptionId) cancelSubscription(domain.subscriptionId);
  const started = subscribe({
    merchant: domain.registrar,
    plan: `${domain.name} domain renewal`,
    amountCents: domain.renewalCents,
    interval: 'year',
    source,
    category: 'domains',
    ref: `domain:${domainId}`,
    trialUntil: Math.max(clock.now() + MINUTE, domain.expiresAt - RENEW_AHEAD)
  });
  web.set((s) => {
    s.domains[domainId].subscriptionId = started.ok ? started.subscription.id : undefined;
    s.domains[domainId].autoRenew = started.ok;
  });
}

function extend(domainId: Id, years: number): void {
  web.set((s) => {
    const domain = s.domains[domainId];
    if (domain) domain.expiresAt = yearsOn(domain.expiresAt, years);
  });
  const domain = web.get().domains[domainId];
  if (domain) scheduleNotices(domain);
}

/** A renewal that came due while the app was closed: the scheduler charges it a moment later. */
export function renewalDue(host: string, now: Ms): DomainRecord | undefined {
  const name = registrableDomain(host);
  return Object.values(web.get().domains).find(({ name: own, releasedAt, autoRenew, subscriptionId }) => {
    const renewal = subscriptionId && money.get().subscriptions[subscriptionId];
    return own === name && !releasedAt && autoRenew && renewal && renewal.nextAt <= now;
  });
}

const noticeTimes = ({ expiresAt }: DomainRecord): Record<Notice, Ms> => ({
  month: expiresAt - 30 * DAY,
  week: expiresAt - 7 * DAY,
  expired: expiresAt,
  redemption: expiresAt + GRACE
});

function scheduleNotices(domain: DomainRecord): void {
  for (const [notice, at] of Object.entries(noticeTimes(domain))) {
    const key = `web.domain:${domain.id}:${notice}`;
    if (at > clock.now())
      schedule('web.domain.notice', { domainId: domain.id, notice: notice as Notice }, { at, key });
    else cancelTask(key);
  }
}

export function renewDomain(
  domainId: Id,
  years: number,
  source: PaySource
): { ok: boolean; message?: string } {
  const domain = web.get().domains[domainId];
  if (!domain) return { ok: false, message: 'Domain not found.' };
  const stage = stageAt(domain, clock.now());
  if (stage === 'released')
    return { ok: false, message: `${domain.name} has been released by the registry.` };
  if ((domain.expiresAt - clock.now()) / YEAR + years > 10)
    return { ok: false, message: 'A domain can be registered for at most 10 years ahead.' };
  const paid = charge({
    source,
    amountCents: domain.renewalCents * years + (stage === 'redemption' ? REDEMPTION_FEE : 0),
    merchant: domain.registrar,
    memo: `${domain.name} domain renewal, ${years} ${years === 1 ? 'year' : 'years'}${stage === 'redemption' ? ', including redemption fee' : ''}`,
    category: 'domains',
    ref: `domain:${domainId}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  extend(domainId, years);
  if (domain.autoRenew) startRenewals(domainId, source);
  return { ok: true };
}

/** What the renewals were last paid with, also when they are off now. */
const lastSource = (domainId: Id): PaySource | undefined =>
  Object.values(money.get().subscriptions)
    .filter(({ ref }) => ref === `domain:${domainId}`)
    .sort((a, b) => b.startedAt - a.startedAt)[0]?.source;

export function updateDomain(
  domainId: Id,
  patch: Partial<Pick<DomainRecord, 'autoRenew' | 'privacy' | 'locked'>>,
  source?: PaySource
): { ok: boolean; message?: string } {
  const domain = web.get().domains[domainId];
  if (!domain) return { ok: false, message: 'Domain not found.' };
  const { autoRenew, ...rest } = patch;
  web.set((s) => void Object.assign(s.domains[domainId], rest));
  if (autoRenew === undefined || autoRenew === domain.autoRenew) return { ok: true };
  if (autoRenew) {
    const payer = source ?? lastSource(domainId);
    if (!payer) return { ok: false, message: 'Add a payment method to turn on auto-renew.' };
    startRenewals(domainId, payer);
  } else {
    if (domain.subscriptionId) cancelSubscription(domain.subscriptionId);
    web.set((s) => {
      s.domains[domainId].autoRenew = false;
    });
  }
  return { ok: true };
}

const NOTICES: Record<Notice, { subject: (d: DomainRecord) => string; body: (d: DomainRecord) => string }> = {
  month: {
    subject: (d) => `${d.name} expires in 30 days`,
    body: (d) =>
      d.autoRenew
        ? `Your domain ${d.name} expires on ${date(d.expiresAt)}. Auto-renew is on: we will charge ${usd(d.renewalCents)} to your payment method shortly before that date. No action is needed.`
        : `Your domain ${d.name} expires on ${date(d.expiresAt)}. Auto-renew is off. Renew it for ${usd(d.renewalCents)} to keep it.`
  },
  week: {
    subject: (d) => `Action required: ${d.name} expires in 7 days`,
    body: (d) =>
      `${d.name} has not been renewed yet and expires on ${date(d.expiresAt)}. After that date the website and email on this domain stop working.`
  },
  expired: {
    subject: (d) => `${d.name} has expired`,
    body: (d) =>
      `${d.name} expired today. Its website and email are offline. You can still renew it at the normal price until ${date(d.expiresAt + GRACE)}.`
  },
  redemption: {
    subject: (d) => `Final notice: ${d.name} enters redemption`,
    body: (d) =>
      `${d.name} was not renewed and is now in the registry's redemption period. Until ${date(d.expiresAt + GRACE + REDEMPTION)} it can be recovered for ${usd(d.renewalCents + REDEMPTION_FEE)}. After that it is deleted and anyone can register it.`
  }
};

/* -------------------------------------------------------- DNS ----------------------------------------------------- */

export function setDns(domainId: Id, input: Omit<DnsRecord, 'id' | 'liveAt'> & { id?: Id }): void {
  const now = clock.now();
  web.set((s) => {
    const domain = s.domains[domainId];
    if (!domain) return;
    const previous = domain.dns.find(({ id }) => id === input.id);
    const id = previous?.id ?? newId('dns');
    const visible = !!previous && previous.liveAt <= now;
    const record: DnsRecord = {
      type: input.type,
      name: input.name.trim() || '@',
      value: input.value.trim(),
      ttl: Math.max(60, input.ttl || 300),
      id,
      liveAt: now
    };
    if (visible) (s.stale[domainId] ??= []).push({ record: { ...previous }, until: record.liveAt });
    if (previous) domain.dns = domain.dns.map((r) => (r.id === id ? record : r));
    else domain.dns.push(record);
    s.stale[domainId] = (s.stale[domainId] ?? []).filter(({ until }) => until > now);
  });
}

export function removeDns(domainId: Id, recordId: Id): void {
  const now = clock.now();
  web.set((s) => {
    const domain = s.domains[domainId];
    const record = domain?.dns.find(({ id }) => id === recordId);
    if (!domain || !record) return;
    domain.dns = domain.dns.filter(({ id }) => id !== recordId);
    if (record.liveAt <= now) (s.stale[domainId] ??= []).push({ record: { ...record }, until: now });
  });
}

export function setNameservers(domainId: Id, nameservers: string[]): void {
  const now = clock.now();
  const next = nameservers.map((ns) => ns.trim().toLowerCase().replace(/\.$/, '')).filter(Boolean);
  if (next.length < 2) throw new Error('At least two nameservers are required.');
  web.set((s) => {
    const domain = s.domains[domainId];
    if (!domain || next.join() === domain.nameservers.join()) return;
    const settled = domain.nameserversLiveAt === undefined || domain.nameserversLiveAt <= now;
    if (settled) domain.previousNameservers = domain.nameservers;
    domain.nameservers = next;
    domain.nameserversLiveAt = now + registryDelay(`${domainId}:${now}`);
  });
}

/* ------------------------------------------------------- upkeep --------------------------------------------------- */

/** Worlds from the time when a change took as long as in reality do not wait any longer. */
function settleWaiting(): void {
  const now = clock.now();
  web.set((s) => {
    for (const domain of Object.values(s.domains)) {
      if (domain.nameserversLiveAt && domain.nameserversLiveAt > now) domain.nameserversLiveAt = now;
      for (const record of domain.dns) if (record.liveAt > now) record.liveAt = now;
    }
    for (const old of Object.values(s.stale).flat()) if (old.until > now) old.until = now;
  });
}

export function startDomains(): Unsubscribe[] {
  settleWaiting();
  return [
    bus.on('money.subscription', ({ subscription, event }) => {
      const domain = Object.values(web.get().domains).find((d) => d.subscriptionId === subscription.id);
      if (!domain) return;
      if (event === 'renewed') extend(domain.id, 1);
      if (event === 'canceled')
        web.set((s) => {
          s.domains[domain.id].autoRenew = false;
          s.domains[domain.id].subscriptionId = undefined;
        });
      if (event === 'failed')
        deliverEmail({
          from: { name: domain.registrar, email: `support@${registrarHost(domain.registrar)}` },
          brand: brandOf(domain.registrar),
          subject: `We couldn't renew ${domain.name}`,
          text: `${greeting()}

Your payment method was declined when we tried to renew ${domain.name} for ${usd(domain.renewalCents)}. We will try again in the next few days. The domain expires on ${date(domain.expiresAt)}.`,
          category: 'updates'
        });
    }),
    onTask('web.domain.notice', ({ domainId, notice }, task) => {
      const domain = web.get().domains[domainId];
      if (!domain || domain.releasedAt) return;
      // Renewed in the meantime: this one was about the old date.
      const at = noticeTimes(domain)[notice];
      if (task.at < at) return;
      if (notice !== 'month' && renewalDue(domain.name, clock.now())) return { retryIn: MINUTE };
      const text = NOTICES[notice];
      deliverEmail({
        from: { name: domain.registrar, email: `renewals@${registrarHost(domain.registrar)}` },
        brand: brandOf(domain.registrar),
        subject: text.subject(domain),
        text: `${greeting()}\n\n${text.body(domain)}`,
        category: 'updates',
        important: notice !== 'month',
        at
      });
    })
  ];
}
