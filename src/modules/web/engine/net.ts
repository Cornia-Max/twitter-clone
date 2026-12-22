import { mirror } from '@/mirror';
import { clock } from '@/kernel/clock';
import { allSites } from '@/os/api';
import { isParkingTarget, isVercelTarget, stageAt } from './dns';
import { isRegistered, ownedDomain, route } from './domains';
import { fromBase64, toBase64 } from './files';
import { through } from './front';
import { handle, handlerFor, hasHandler } from './handlers';
import { certificateReadyAt, hostingFor, isOffline, parseUrl } from './resolve';
import { latency, notFound, serve } from './routes';
import { isCommentsPath, serveComments } from './talk/serve';
import { registrableDomain } from './tlds';
import type { RawResponse } from '@/contracts/mirror';
import type { NetFailure, NetService, SimRequest, SimResponse } from '@/contracts/web';

const MESSAGES: Record<NetFailure['code'], (host: string, port: string) => string> = {
  ENOTFOUND: (host) => `getaddrinfo ENOTFOUND ${host}`,
  ECONNREFUSED: (host, port) => `connect ECONNREFUSED ${host}:${port}`,
  ETIMEDOUT: (host, port) => `connect ETIMEDOUT ${host}:${port}`,
  EPROTO: (host) => `write EPROTO ${host}: ssl3_read_bytes:tlsv1 alert internal error:SSL alert number 80`,
  CERT_HAS_EXPIRED: () => 'certificate has expired',
  ERR_INVALID_URL: (host) => `Invalid URL: ${host}`,
  ERR_INTERNET_DISCONNECTED: () => 'net::ERR_INTERNET_DISCONNECTED',
  EFBIG: (host) => `the file on ${host} is larger than the 64 MB Mirrorworld brings into the browser`
};

export function netFailure(code: NetFailure['code'], host: string, port = '443'): NetFailure {
  return Object.assign(new Error(MESSAGES[code](host, port)), { code, host });
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** What Chrome calls a failure of this kind. */
export const chromeError = (error: unknown): string => {
  const { code } = error as Partial<NetFailure>;
  if (code === 'ENOTFOUND') return 'ERR_NAME_NOT_RESOLVED';
  if (code === 'ECONNREFUSED') return 'ERR_CONNECTION_REFUSED';
  if (code === 'EPROTO') return 'ERR_SSL_PROTOCOL_ERROR';
  if (code === 'ERR_INTERNET_DISCONNECTED') return code;
  return 'ERR_CONNECTION_TIMED_OUT';
};

/** One request, one answer. Redirects are the caller's business. */
export async function fetchFrom(input: Partial<SimRequest> & { url: string }): Promise<SimResponse> {
  const url = parseUrl(input.url);
  if (!url || !/^https?:$/.test(url.protocol)) throw netFailure('ERR_INVALID_URL', input.url);
  url.hash = '';
  const host = url.hostname.toLowerCase();
  const request: SimRequest = {
    url: url.href,
    method: (input.method ?? 'GET').toUpperCase(),
    headers: input.headers ?? {},
    body: input.body ?? null,
    ...(input.encoding && { encoding: input.encoding }),
    origin: input.origin ?? 'app',
    ...(input.quiet && { quiet: true })
  };

  const onDevice = request.origin === 'site' || request.origin === 'app';
  if (onDevice && isOffline()) throw netFailure('ERR_INTERNET_DISCONNECTED', host);
  if (request.origin !== 'visitor') await wait(latency(host));
  return through(request, answer);
}

async function answer(request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const port = url.port || (url.protocol === 'http:' ? '80' : '443');
  const handler = handlerFor(url.host);
  if (handler) return handler(request);

  const hosting = hostingFor(host);
  if (hosting?.deployment && isCommentsPath(url.pathname)) return serveComments(hosting.project, request);
  // Another host's own server answers for its sites, by address, further down.
  if (hosting && !hosting.project.provider) {
    const { project, deployment, redirect } = hosting;
    if (url.protocol === 'http:')
      return {
        status: 308,
        headers: { server: 'Vercel', location: `https://${url.host}${url.pathname}${url.search}` },
        body: 'Redirecting...\n'
      };
    if (!host.endsWith('.vercel.app') && clock.now() < certificateReadyAt(project, host))
      throw netFailure('EPROTO', host, port);
    if (redirect)
      return {
        status: 308,
        headers: { server: 'Vercel', location: `https://${redirect}${url.pathname}${url.search}` },
        body: 'Redirecting...\n'
      };
    if (!deployment?.readyAt) return notFound('DEPLOYMENT_NOT_FOUND');
    return serve(project, deployment, request);
  }

  const owned = ownedDomain(host);
  if (owned) {
    const target = route(host)!;
    if (stageAt(owned, clock.now()) !== 'active' || !(target.canonical || target.addresses.length))
      throw netFailure('ENOTFOUND', host, port);
    if (isVercelTarget(target)) return notFound('DEPLOYMENT_NOT_FOUND');
    if (isParkingTarget(target))
      return {
        status: 200,
        headers: { server: 'nginx', 'content-type': 'text/html; charset=utf-8' },
        body: `<!DOCTYPE html><html><head><title>${owned.name}</title></head><body><h1>${owned.name}</h1><p>This domain is registered at ${owned.registrar} and has no website yet.</p></body></html>`
      };
    const behind = [target.canonical, ...target.addresses].map(handlerFor).find(Boolean);
    if (behind) return behind(request);
    if (!target.addresses.length && target.canonical) throw netFailure('ENOTFOUND', target.canonical, port);
    await wait(request.origin === 'visitor' ? 0 : 3000);
    throw netFailure('ETIMEDOUT', target.addresses[0], port);
  }

  if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host)) throw netFailure('ECONNREFUSED', '127.0.0.1', port);
  if (!host.includes('.')) throw netFailure('ENOTFOUND', host, port);
  return realWeb(request, host, port);
}

/** What the server says about its answer. The length only where it still holds: the mirror unpacks compressed answers. */
function headersOf({ headers, contentType, body, encoding, truncated }: RawResponse): Record<string, string> {
  const { 'content-length': length, ...others } = headers ?? {};
  const size = (): number => (encoding ? fromBase64(body) : new TextEncoder().encode(body)).length;
  return {
    ...others,
    ...(length && !truncated && size() === Number(length) && { 'content-length': length }),
    'content-type': contentType,
    'access-control-allow-origin': '*'
  };
}

/** Outside the world: public pages can be read, never written to. */
async function realWeb(request: SimRequest, host: string, port: string): Promise<SimResponse> {
  if (request.method === 'OPTIONS')
    return {
      status: 204,
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      body: ''
    };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if ((await isRegistered(registrableDomain(host))) === false) throw netFailure('ENOTFOUND', host, port);
    return {
      status: 405,
      headers: { 'content-type': 'application/json', allow: 'GET, HEAD', 'x-mirrorworld': 'read-only' },
      body: JSON.stringify({
        error: `${host} is the real service. Mirrorworld only reads from the real internet, so this ${request.method} was not sent.`
      })
    };
  }
  const real = await mirror.raw(request.url).catch(() => null);
  if (real && request.method === 'HEAD') return { status: real.status, headers: headersOf(real), body: '' };
  // The first part of a large file would look like the whole of it.
  if (real?.truncated) {
    const whole = await mirror.file(request.url);
    if (whole && !whole.refused)
      return {
        status: whole.status,
        headers: {
          ...whole.headers,
          'content-length': String(whole.body.length),
          'access-control-allow-origin': '*'
        },
        body: toBase64(whole.body),
        encoding: 'base64'
      };
    throw netFailure(whole?.refused === 'too-large' ? 'EFBIG' : 'ETIMEDOUT', host, port);
  }
  if (real)
    return {
      status: real.status,
      headers: headersOf(real),
      body: real.body,
      ...(real.encoding && { encoding: real.encoding })
    };
  const registered = await isRegistered(registrableDomain(host));
  throw netFailure(registered === false ? 'ENOTFOUND' : 'ETIMEDOUT', host, port);
}

function isUp(input: string): boolean {
  const host = (parseUrl(input)?.hostname ?? input).toLowerCase();
  if (hasHandler(host)) return true;
  const hosting = hostingFor(host);
  if (hosting) return !!hosting.deployment?.readyAt;
  const target = route(host);
  if (target) return isParkingTarget(target) || [target.canonical, ...target.addresses].some(hasHandler);
  return allSites().some(({ site }) => site.hosts.includes(host.replace(/^www\./, ''))) || host.includes('.');
}

export const net: NetService = { handle, fetch: fetchFrom, isUp };
