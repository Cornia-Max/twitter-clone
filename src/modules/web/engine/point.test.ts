import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, SECOND } from '@/kernel/clock';
import { money, openAccount } from '@/world/money';
import { cloudflare } from '../ui/cloudflare/engine/state';
import { startCloudflare } from '../ui/cloudflare/engine';
import { settleZones } from '../ui/cloudflare/engine/zones';
import { createProject } from './deploy';
import { registerDomain, setDns, setNameservers } from './domains';
import { redirectTo } from './names/redirects';
import { connectDomain, connectWaiting, pointHere } from './point';
import { domainConfig, resolve } from './resolve';
import { web } from './state';
import type { DnsRecord, DomainRecord, HostingProject } from '@/contracts/web';
import type { Unsubscribe } from '@/contracts/common';

vi.mock('@/mirror', () => ({
  mirror: { domain: () => Promise.resolve({ registered: false }), raw: () => Promise.reject(new Error('no')) }
}));

let project: HostingProject;
let stops: Unsubscribe[] = [];
beforeEach(async () => {
  web.set((s) => Object.assign(s, { domains: {}, stale: {}, projects: {}, connected: false }));
  cloudflare.set((s) => void (s.sites = {}));
  money.set((s) => void Object.assign(s, { accounts: {}, transactions: [] }));
  openAccount({ kind: 'checking', name: 'Checking', balanceCents: 100_000_00 } as Parameters<
    typeof openAccount
  >[0]);
  project = await createProject({ name: 'larkfield-site', volume: 'src' });
  stops = startCloudflare();
});
afterEach(() => {
  for (const stop of stops) stop();
});

const own = (name: string): Promise<DomainRecord> =>
  registerDomain(name, { registrar: 'Namecheap', years: 1, autoRenew: false, privacy: true });
const list = (id: string): string[] =>
  web.get().domains[id].dns.map((r: DnsRecord) => `${r.type} ${r.name} ${r.value}`);
const status = (host: string) => domainConfig(web.get().projects[project.id], host).status;

it('connects a parked domain and www in one go, and the site is there within seconds', async () => {
  const { id } = await own('larkfield.ai');
  expect(list(id)).toEqual(['A @ 192.64.119.254', 'CNAME www parkingpage.namecheap.com.']);
  const done = connectDomain(project.id, 'https://www.Larkfield.ai/');
  expect(done).toMatchObject({ ok: true });
  expect(connectDomain(project.id, 'larkfield.ai')).toMatchObject({ ok: true });
  expect(list(id)).toEqual(['A @ 76.76.21.21', 'CNAME www cname.vercel-dns.com.']);
  expect(status('larkfield.ai')).toBe('issuing_certificate');
  clock.advance(5 * SECOND);
  expect(status('larkfield.ai')).toBe('valid');
  expect(status('www.larkfield.ai')).toBe('valid');
  expect(connectDomain(project.id, 'larkfield.ai').did).toEqual([]);
});

it('repairs what somebody typed by hand: half a nameserver in the list of records', async () => {
  const { id } = await own('corx.dev');
  const [a, www] = web.get().domains[id].dns;
  setDns(id, { id: a.id, type: 'A', name: '@', value: '76.76.21.21', ttl: 300 });
  setDns(id, { id: www.id, type: 'CNAME', name: 'www', value: 'cname.vercel-dns.com.', ttl: 300 });
  setDns(id, { type: 'NS', name: 'ns1.vercel-dns.com', value: 'ns1.vercel', ttl: 300 });
  setDns(id, { type: 'MX', name: '@', value: '10 smtp.google.com', ttl: 300 });
  const done = connectDomain(project.id, 'corx.dev');
  expect(done.did).toContain('Removed NS ns1.vercel-dns.com ns1.vercel');
  expect(list(id)).toEqual(['A @ 76.76.21.21', 'CNAME www cname.vercel-dns.com.', 'MX @ 10 smtp.google.com']);
  clock.advance(5 * SECOND);
  expect(status('corx.dev')).toBe('valid');
});

it('completes nameservers of which only half are right', async () => {
  const { id } = await own('halfway.dev');
  setNameservers(id, ['ns1.vercel-dns.com', 'ns1.vercel']);
  clock.advance(10 * SECOND);
  const done = connectDomain(project.id, 'halfway.dev');
  expect(done.ok).toBe(true);
  expect(web.get().domains[id].nameservers).toEqual(['ns1.vercel-dns.com', 'ns2.vercel-dns.com']);
  clock.advance(10 * SECOND);
  expect(status('halfway.dev')).toBe('valid');
  expect(status('www.halfway.dev')).toBe('valid');
});

it('writes into the zone at Cloudflare when Cloudflare answers for the domain', async () => {
  const domain = await own('clouded.dev');
  const site = {
    id: 'zone_1',
    owner: 'me',
    name: domain.name,
    plan: 'free' as const,
    status: 'pending' as const,
    addedAt: clock.now(),
    nameservers: ['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
    before: domain.nameservers,
    records: [],
    ssl: 'full' as const,
    starred: false
  };
  cloudflare.set((s) => void (s.sites[site.id] = site));
  setNameservers(domain.id, site.nameservers);
  clock.advance(5 * SECOND);
  settleZones(clock.now());
  expect(cloudflare.get().sites[site.id].status).toBe('active');
  const done = connectDomain(project.id, 'clouded.dev');
  expect(done.did).toContain('Added A @ 76.76.21.21 at Cloudflare');
  expect(cloudflare.get().sites[site.id].records.map((r) => `${r.type} ${r.name} ${r.content}`)).toEqual([
    'A @ 76.76.21.21',
    'CNAME www cname.vercel-dns.com'
  ]);
  clock.advance(5 * SECOND);
  expect(status('clouded.dev')).toBe('valid');
  expect(web.get().domains[domain.id].nameservers).toEqual(site.nameservers);
});

it('leaves strangers’ names and a wanted `www` alone, and takes a redirect away', async () => {
  expect(pointHere('somebody-else.com')).toMatchObject({ ok: false, problem: 'not_yours' });
  await own('moved.dev');
  redirectTo('moved.dev', 'https://example.com', true);
  expect(connectDomain(project.id, 'moved.dev').did).toContain('Stopped the redirect of moved.dev');
  clock.advance(5 * SECOND);
  expect(resolve('https://moved.dev/').kind).not.toBe('parked');
});

it('sets the records of names that were waiting, once, and only when they lead nowhere', async () => {
  const waiting = await own('waiting.dev');
  const elsewhere = await own('elsewhere.dev');
  setDns(elsewhere.id, {
    id: web.get().domains[elsewhere.id].dns[0].id,
    type: 'A',
    name: '@',
    value: '203.0.113.7',
    ttl: 300
  });
  web.set((s) => {
    for (const name of ['waiting.dev', 'elsewhere.dev'])
      s.projects[project.id].domains.push({ name, verified: false, addedAt: clock.now() });
  });
  connectWaiting();
  expect(list(waiting.id)).toContain('A @ 76.76.21.21');
  expect(list(elsewhere.id)).toContain('A @ 203.0.113.7');
  setDns(waiting.id, {
    id: web.get().domains[waiting.id].dns.find(({ type }) => type === 'A')!.id,
    type: 'A',
    name: '@',
    value: '192.64.119.254',
    ttl: 300
  });
  connectWaiting();
  expect(list(waiting.id)).toContain('A @ 192.64.119.254');
});
