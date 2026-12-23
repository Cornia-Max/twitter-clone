import { clock } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { isOnline } from '@/os/api';
import { getPlayer } from '@/world/player';
import { existsHere, pageAt } from '@/world/sites';
import type { Host } from './host';
import type { Machine } from '@/contracts/compute';
import type { NetFailure, SimRequest, SimResponse } from '@/contracts/web';

export const isAddress = (host: string): boolean => /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
export const isLocal = (host: string): boolean =>
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|::1|\[::1\])$/.test(host);

export class NetProblem extends Error implements NetFailure {
  constructor(
    readonly code: NetFailure['code'],
    readonly host: string
  ) {
    super(`${code} ${host}`);
    this.name = 'NetProblem';
  }
}
export const failureCode = (error: unknown): NetFailure['code'] | null =>
  typeof error === 'object' && error !== null && 'code' in error ? (error.code as NetFailure['code']) : null;

const plausible = (host: string): string => {
  const r = rng(`ip:${host}`);
  return `${r.pick([34, 44, 52, 64, 76, 104, 151])}.${r.int(1, 254)}.${r.int(0, 254)}.${r.int(1, 254)}`;
};

export interface Answer {
  name: string;
  type: string;
  ttl: number;
  data: string;
}
const TYPES: Record<number, string> = {
  1: 'A',
  2: 'NS',
  5: 'CNAME',
  6: 'SOA',
  15: 'MX',
  16: 'TXT',
  28: 'AAAA',
  257: 'CAA'
};

/** DNS as this world sees it: the player's own zones first, then public DNS for real names. null when offline. */
export async function lookupDns(
  name: string,
  type: string
): Promise<{ status: 'NOERROR' | 'NXDOMAIN' | 'SERVFAIL'; answers: Answer[]; authority: Answer[] } | null> {
  const web = tryService('web');
  const own = web?.dig(name, type as 'A') ?? [];
  if (own.length)
    return {
      status: 'NOERROR',
      answers: own.map((r) => ({ name: r.name, type: r.type, ttl: r.ttl, data: r.value })),
      authority: []
    };
  if (web) {
    const parts = name.split('.');
    for (let i = 0; i < parts.length - 1; i++)
      if (web.domains().some((d) => d.name === parts.slice(i).join('.')))
        return { status: i ? 'NXDOMAIN' : 'NOERROR', answers: [], authority: [] };
  }
  // The site of somebody who exists only here. No public name server has heard of it.
  if (existsHere(`https://${name}/`) && !pageAt(`https://${name}/`))
    return {
      status: 'NOERROR',
      answers: type === 'A' ? [{ name, type, ttl: 300, data: plausible(name) }] : [],
      authority: []
    };
  const net = tryService('net');
  if (!net) return null;
  try {
    const response = await net.fetch({
      url: `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`,
      method: 'GET',
      headers: { accept: 'application/json' },
      body: null,
      origin: 'terminal'
    });
    const data = JSON.parse(response.body) as {
      Status: number;
      Answer?: { name: string; type: number; TTL: number; data: string }[];
      Authority?: { name: string; type: number; TTL: number; data: string }[];
    };
    const rows = (list: typeof data.Answer): Answer[] =>
      (list ?? []).map((a) => ({
        name: a.name.replace(/\.$/, ''),
        type: TYPES[a.type] ?? `TYPE${a.type}`,
        ttl: a.TTL,
        data: a.data
      }));
    return {
      status: data.Status === 0 ? 'NOERROR' : data.Status === 3 ? 'NXDOMAIN' : 'SERVFAIL',
      answers: rows(data.Answer),
      authority: rows(data.Authority)
    };
  } catch {
    return null;
  }
}

/** The address a name leads to; null when it does not resolve. */
export async function resolveHost(host: Host, name: string): Promise<string | null> {
  if (isAddress(name)) return name;
  if (isLocal(name) || name === host.name) return '127.0.0.1';
  const hosts = await host.fs.readText('/etc/hosts').catch(() => '');
  const line = hosts.split('\n').find((l) => !l.startsWith('#') && l.split(/\s+/).slice(1).includes(name));
  if (line) return line.split(/\s+/)[0];
  const peer = peerOf(host, name);
  if (peer) return peer.ssh.host;
  if (findMachine(name)) return plausible(name);
  const found = await lookupDns(name, 'A');
  const address = found?.answers.find((a) => a.type === 'A')?.data;
  if (address) return address;
  // Names served inside this world that no public zone knows.
  if (found?.status !== 'NOERROR' && !tryService('net')?.isUp(name)) return null;
  return tryService('net')?.isUp(name) ? plausible(name) : null;
}

const netName = ({ name }: Machine): string => name.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
/** The machines of one cluster know each other by name, as the provider sets them up. */
export function clusterOf(host: Host): { name: string; machine: Machine }[] {
  const clusterId = host.machine?.clusterId;
  return clusterId
    ? (tryService('compute')?.machines() ?? [])
        .filter((m) => m.clusterId === clusterId && m.status !== 'terminated')
        .map((machine) => ({ name: netName(machine), machine }))
    : [];
}
export const peerOf = (host: Host, name: string): Machine | undefined =>
  clusterOf(host).find((one) => one.name === name.toLowerCase() || one.machine.ssh.host === name)?.machine;

/** A machine by the address its console shows. */
export function findMachine(host: string, port?: number): Machine | undefined {
  const machines = tryService('compute')?.machines() ?? [];
  const same = machines.filter(
    (m) =>
      m.status !== 'terminated' &&
      (m.ssh.host === host ||
        m.id === host ||
        (m.kind === 'owned' && m.name.toLowerCase().replace(/\s+/g, '-') === host))
  );
  return port === undefined
    ? same[0]
    : (same.find((m) => m.ssh.port === port) ?? (same[0]?.ssh.host === host ? undefined : same[0]));
}

interface Spot {
  lat: number;
  lon: number;
}
/** Where a machine stands: its data centre, or the player's own address. */
function spotOf(host: Host | Machine): Spot | undefined {
  const regionId = 'regionId' in host ? host.regionId : host.machine?.regionId;
  if (!regionId) return getPlayer()?.home;
  return tryService('compute')
    ?.regions()
    .find((r) => r.id === regionId);
}
/** Kilometres along the surface of the earth. */
export function distanceKm(a: Spot, b: Spot): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

/** Milliseconds for one round trip, stable per pair of hosts. */
export function roundTrip(host: Host, name: string): number {
  const machine = isLocal(name) ? undefined : findMachine(name);
  const [here, there] = machine ? [spotOf(host), spotOf(machine)] : [];
  // Light in glass covers 200 km per millisecond, and cables are half as long again as the straight line.
  if (here && there)
    return (
      0.4 +
      (distanceKm(here, there) * 2 * 1.5) / 200 +
      (hash(`${host.key}:${name}`) % 30) / 10 +
      (host.kind === 'phone' ? 8 : 0)
    );
  const base = isLocal(name)
    ? 0.03
    : 1 + (hash(`${host.machine?.regionId ?? host.kind}:${name.split('.').slice(-2).join('.')}`) % 180) / 10;
  return host.kind === 'phone' && !isLocal(name) ? base + 14 : base;
}

export type LocalServer = (request: SimRequest) => Promise<SimResponse>;
const local = new Map<string, LocalServer>();
/** A program that listens on a port of this machine while it runs. Returns the way to stop listening, or null when taken. */
export function listen(host: Host, port: number, server: LocalServer): (() => void) | null {
  const key = `${host.key}:${port}`;
  if (local.has(key)) return null;
  local.set(key, server);
  // A port the machine has open to the internet leads to whatever listens on it, whoever wrote that program.
  const open = host.machine?.ports?.find((p) => p.port === port);
  const net = tryService('net');
  const closes = open ? [net?.handle(open.url.replace(/^https?:\/\//, ''), server)] : [];
  // Chrome on the phone and the pages in it reach what runs on the phone.
  if (host.kind === 'phone')
    for (const name of ['localhost', '127.0.0.1'])
      closes.push(net?.handle(`${name}:${port}`, onThisPhone(server)));
  return () => {
    local.delete(key);
    closes.forEach((close) => close?.());
  };
}
/** "localhost" is whoever says it: a function in a data centre that asks for it means its own machine. */
const onThisPhone =
  (server: LocalServer): LocalServer =>
  async (request) => {
    const { hostname, protocol } = new URL(request.url);
    if (request.origin !== 'site' && request.origin !== 'app') throw new NetProblem('ECONNREFUSED', hostname);
    if (protocol === 'https:') throw new NetProblem('EPROTO', hostname);
    return server(request);
  };
export const isListening = (host: Host, port: number): boolean =>
  local.has(`${host.key}:${port}`) || host.record.daemons.some((d) => d.data.port === String(port));

const webPage = (status: number, body: string, method: string): SimResponse => ({
  status,
  headers: { 'content-type': 'text/html; charset=utf-8', date: new Date(clock.now()).toUTCString() },
  body: method === 'HEAD' ? '' : body
});
/** What Chrome shows at an address that exists only in this world. */
async function pageHere({ url, method }: SimRequest): Promise<SimResponse | null> {
  if (!isOnline()) return null;
  const answer = (status: number, body: string): SimResponse => webPage(status, body, method);
  const published = pageAt(url);
  if (published) {
    const safe = (text: string): string =>
      text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const { marked } = await import('marked');
    return answer(
      200,
      `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>${safe(published.title)}</title>\n</head>\n<body>\n<h1>${safe(published.title)}</h1>\n${await marked(published.body)}</body>\n</html>\n`
    );
  }
  if (method !== 'GET' && method !== 'HEAD') return answer(405, '');
  const { hostname } = new URL(url);
  const page = await tryService('sites')
    ?.visit(url)
    .catch(() => {
      // It has to be written first, and nobody can.
      throw new NetProblem('ETIMEDOUT', hostname);
    });
  return page ? answer(page.status === 'missing' ? 404 : 200, page.html) : null;
}

/** An HTTP request from a program on this machine. Rejects with a NetFailure. */
export async function request(
  host: Host,
  input: Partial<SimRequest> & { url: string }
): Promise<SimResponse> {
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new NetProblem('ERR_INVALID_URL', input.url);
  }
  const full: SimRequest = { method: 'GET', headers: {}, body: null, origin: 'terminal', ...input };
  if (isLocal(url.hostname) || url.hostname === host.name) {
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
    const server = local.get(`${host.key}:${port}`);
    if (server) return server(full);
    const { answerDaemon } = await import('../programs/serve');
    const answer = await answerDaemon(host, port, full);
    if (answer) return answer;
    throw new NetProblem('ECONNREFUSED', url.hostname);
  }
  if (/^(www\.)?(huggingface|hf)\.co$/.test(url.hostname)) {
    const { askHub } = await import('../../python/stack');
    const answer = await askHub(host, full);
    if (answer) return answer;
  }
  const net = tryService('net');
  if (!net) throw new NetProblem('ERR_INTERNET_DISCONNECTED', url.hostname);
  try {
    if (existsHere(full.url) && !net.isUp(url.hostname)) {
      const page = await pageHere(full);
      if (page) return page;
    }
    return await net.fetch(full);
  } catch (error) {
    // A site with a program of its own behind it, like a newspaper that exists only here.
    if (failureCode(error) === 'ENOTFOUND' && /^(GET|HEAD)$/.test(full.method) && net.isUp(url.hostname)) {
      const { siteHtml } = await import('./site-page');
      const html = await siteHtml(full.url);
      if (html) return webPage(200, html, full.method);
    }
    if (navigator.onLine && isOnline()) throw error;
    throw new NetProblem('ERR_INTERNET_DISCONNECTED', url.hostname);
  }
}
