import { clock, SECOND } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { checkScript, clientOf, Limiter, passedCheck, stand } from '../../../engine/front';
import { netFailure } from '../../../engine/net';
import { registrableDomain } from '../../../engine/tlds';
import { countStopped } from '../../../engine/visitors';
import { cloudflare, fullName } from './state';
import { certificateAt, isExpired, ownDomain } from './zones';
import type { NetFailure, SimRequest, SimResponse } from '@/contracts/web';
import type { Unsubscribe } from '@/contracts/common';
import type { Site } from './state';

/** Cloudflare between visitors and the server of a site: every request to a proxied record goes through here. */

/** The active site whose proxied record answers for a host. */
export function proxying(host: string): Site | undefined {
  const name = registrableDomain(host);
  const domain = ownDomain(name);
  if (domain && isExpired(domain, clock.now())) return undefined;
  return Object.values(cloudflare.get().sites).find(
    (site) => site.name === name && site.status === 'active' && proxies(site, host)
  );
}

/** A record of its own counts before one with a star. */
export function proxies(site: Site, host: string): boolean {
  const named = (full: string): boolean[] =>
    site.records.filter((r) => fullName(r.name, site.name) === full).map(({ proxied }) => proxied);
  const own = named(host);
  return (own.length ? own : named(`*.${host.slice(host.indexOf('.') + 1)}`)).some(Boolean);
}

/** What resolvers get for a proxied name: the network, never the server behind it. */
export function edgeAddresses(host: string): string[] {
  const n = hash(`edge:${registrableDomain(host)}`);
  return [`104.21.${n % 96}.${(n >> 7) % 250}`, `172.67.${128 + ((n >> 3) % 96)}.${(n >> 11) % 250}`];
}

const ray = (host: string): string =>
  `${hash(`${host}${clock.now()}${Math.random()}`).toString(16).padStart(8, '0')}${hash(host).toString(16).padStart(8, '0')}`.slice(
    0,
    16
  );

const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (title: string, body: string): string =>
  `<!DOCTYPE html><html lang="en-US"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
*{box-sizing:border-box;margin:0}body{color:#313131;background:#fff;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}main{max-width:60rem;margin:0 auto;padding:8vh 1.5rem 3rem}h1{font-size:2.5rem;font-weight:500;line-height:1.2}h2{font-size:1.5rem;font-weight:500;line-height:1.5}p{margin:.75rem 0}
.way{display:flex;margin:3rem 0;border-block:1px solid #e0e0e0;padding:2rem 0;text-align:center;gap:.5rem}.way div{flex:1;min-width:0;overflow-wrap:anywhere;font-size:.9rem;color:#666}.way b{display:block;color:#313131;font-weight:500;font-size:1rem}.way i{display:block;font-style:normal;font-size:1.05rem;color:#3a8b3a}.way i.bad{color:#bd2426}.way svg{height:48px}
.wait{width:32px;height:32px;margin:2rem 0;border:4px solid #0001;border-top-color:#595959;border-radius:50%;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(1turn)}}footer{margin-top:3rem;border-top:1px solid #d9d9d9;padding-top:1rem;font-size:.8rem;color:#595959}
@media(prefers-color-scheme:dark){.check{background:#222;color:#d9d9d9}.check footer{color:#999;border-color:#444}.check .wait{border-color:#fff2;border-top-color:#d9d9d9}}</style></head>${body}</html>`;

const CLOUD =
  '<svg viewBox="0 0 40 24" fill="#9aa0a6"><path d="M8 22a7 7 0 0 1-.7-13.9A10.5 10.5 0 0 1 27.5 6a8 8 0 0 1 9 6.1A5.2 5.2 0 0 1 35 22Z"/></svg>';

/** The page for a server that did not answer the way it should. */
const failed = (host: string, code: number, what: string, why: string): SimResponse => {
  const id = ray(host);
  const box = (name: string, label: string, state: string, bad = false): string =>
    `<div>${CLOUD}<b>${name}</b>${label}<i${bad ? ' class="bad"' : ''}>${state}</i></div>`;
  return {
    status: code,
    headers: { server: 'cloudflare', 'cf-ray': id, 'content-type': 'text/html; charset=UTF-8' },
    body: page(
      `${escape(host)} | ${code}: ${what}`,
      `<body><main><h1>${what}</h1><p style="color:#666">Error code ${code} · ${new Date(clock.now()).toISOString().slice(0, 19).replace('T', ' ')} UTC</p><div class="way">${box('You', 'Browser', 'Working')}${box('Cloudflare', 'Edge', 'Working')}${box(escape(host), 'Host', 'Error', true)}</div><h2>What happened?</h2><p>${why}</p><h2>What can I do?</h2><p>Please try again in a few minutes. If you are the owner of this website, look at the server and at the SSL/TLS mode in your dashboard.</p><footer>Cloudflare Ray ID: <b>${id}</b></footer></main></body>`
    )
  };
};

const FAILURES: Partial<Record<NetFailure['code'], [number, string, string]>> = {
  ECONNREFUSED: [521, 'Web server is down', 'The web server refused the connection from Cloudflare.'],
  ETIMEDOUT: [
    522,
    'Connection timed out',
    "The connection between Cloudflare's network and the origin web server timed out. The web page can not be displayed."
  ],
  ENOTFOUND: [530, 'Origin DNS error', 'Cloudflare could not find the address of the origin web server.'],
  EPROTO: [
    525,
    'SSL handshake failed',
    'Cloudflare is unable to establish an SSL connection to the origin server.'
  ]
};

const CLEARED = 'cf_clearance';
const checkPage = (host: string, id: string): string =>
  page(
    'Just a moment...',
    `<body class="check"><main><h1>${escape(host)}</h1><p style="font-size:1.5rem">Verifying you are human. This may take a few seconds.</p><div class="wait"></div><p>${escape(host)} needs to review the security of your connection before proceeding.</p><footer>Ray ID: ${id}<br>Performance &amp; security by Cloudflare</footer></main>${checkScript(CLEARED, 4)}</body>`
  );

/** On the free plan a rule counts over ten seconds, and blocks for ten. */
export const RATE_WINDOW = 10 * SECOND;
const limiter = new Limiter();

const ASSET = /\.(css|js|mjs|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|mp4|webm|pdf|zip)$/i;

const cacheOf = (path: string, { headers }: SimResponse): string => {
  if (!ASSET.test(path)) return 'DYNAMIC';
  return /immutable/.test(headers['cache-control'] ?? '') ? 'HIT' : 'REVALIDATED';
};

async function proxy(
  site: Site,
  request: SimRequest,
  next: (request: SimRequest) => Promise<SimResponse>
): Promise<SimResponse> {
  const url = new URL(request.url);
  const host = url.hostname;
  const id = ray(host);
  const base = { server: 'cloudflare', 'cf-ray': id };
  const now = clock.now();
  const secure = url.protocol === 'https:';
  if (secure && (certificateAt(site) ?? 0) > now) throw netFailure('EPROTO', host);
  const sendTo = (protocol: string): SimResponse => ({
    status: 301,
    headers: { ...base, location: request.url.replace(/^https?:/, protocol) },
    body: ''
  });
  if (!secure && site.alwaysHttps && site.ssl !== 'off') return sendTo('https:');
  if (secure && site.ssl === 'off') return sendTo('http:');

  if (site.underAttack && !passedCheck(request, CLEARED)) {
    countStopped(request, 'filtered');
    return {
      status: 403,
      headers: { ...base, 'cf-mitigated': 'challenge', 'content-type': 'text/html; charset=UTF-8' },
      body: checkPage(host, id)
    };
  }
  if (site.rateLimit && request.origin !== 'visitor' && url.pathname.startsWith(site.rateLimit.path)) {
    const wait = limiter.wait(`${site.id}:${clientOf(request)}`, site.rateLimit.requests, RATE_WINDOW, now);
    if (wait) {
      countStopped(request, 'filtered');
      return {
        status: 429,
        headers: { ...base, 'retry-after': `${wait}`, 'content-type': 'text/plain; charset=UTF-8' },
        body: 'error code: 1015'
      };
    }
  }

  const inside = site.ssl === 'off' || site.ssl === 'flexible' ? 'http:' : 'https:';
  try {
    const answer = await next({
      ...request,
      url: request.url.replace(/^https?:/, inside),
      headers: {
        ...request.headers,
        'cf-ray': id,
        'cf-visitor': JSON.stringify({ scheme: url.protocol.slice(0, -1) })
      }
    });
    return {
      ...answer,
      headers: { ...answer.headers, ...base, 'cf-cache-status': cacheOf(url.pathname, answer) }
    };
  } catch (error) {
    const { code } = error as Partial<NetFailure>;
    if (code === 'EPROTO' && site.ssl === 'strict')
      return failed(
        host,
        526,
        'Invalid SSL certificate',
        'The origin web server does not have a valid SSL certificate.'
      );
    const known = code && FAILURES[code];
    if (known) return failed(host, ...known);
    throw error;
  }
}

/** Tells `security` which hosts it stands in front of. Without a word the nameservers would speak for all of them. */
export function syncShields(): void {
  const security = tryService('security');
  if (!security) return;
  for (const site of Object.values(cloudflare.get().sites)) {
    if (site.status !== 'active' && site.status !== 'moved') continue;
    for (const { type, name } of site.records) {
      if (!['A', 'AAAA', 'CNAME'].includes(type) || name.startsWith('*')) continue;
      const host = fullName(name, site.name);
      const on = site.status === 'active' && proxies(site, host);
      if (!!security.shieldOf(host).proxy !== on) security.setShield(host, { proxy: on });
    }
  }
}

export const startEdge = (): Unsubscribe =>
  stand(
    (request, next) => {
      const site = proxying(new URL(request.url).hostname.toLowerCase());
      return site ? proxy(site, request, next) : next(request);
    },
    { outermost: true, addresses: (host) => (proxying(host) ? edgeAddresses(host) : null) }
  );
