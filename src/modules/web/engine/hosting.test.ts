import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { vfs } from '@/kernel/vfs';
import { os, registerModules } from '@/os/api';
import { setEsbuild } from './builder/esbuild';
import { fakeEsbuild } from './builder/fake-esbuild';
import { addDomain, cancelDeployment, createProject, deploy, promote } from './deploy';
import { propagationDelay } from './dns';
import { acceptsMail, checkDomain, dig, registerDomain, setDns, setNameservers } from './domains';
import { handle } from './handlers';
import { chromeError, fetchFrom } from './net';
import { domainConfig, resolve } from './resolve';
import { web } from './state';
import { priceOf } from './tlds';
import type { HostingProject } from '@/contracts/web';

const taken = new Set(['example.com', 'taken.io']);
vi.mock('@/mirror', () => ({
  mirror: {
    domain: (name: string) => Promise.resolve({ registered: taken.has(name) }),
    raw: () => Promise.resolve({ status: 200, contentType: 'text/html', body: '<h1>real</h1>' })
  }
}));

// Builds pace their log in real time; the clock is what tests move.
beforeAll(() => {
  setEsbuild(fakeEsbuild);
  const real = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', (run: () => void, ms = 0, ...args: []) => {
    if (ms > 20 && ms < 20_000) clock.advance(ms);
    return real(run, ms < 20_000 ? 0 : ms, ...args);
  });
});
beforeEach(() => {
  web.set((s) => Object.assign(s, { domains: {}, stale: {}, projects: {}, deployedEnv: {} }));
  os.set((s) => void (s.quick.airplane = false));
});

const buy = (name: string): ReturnType<typeof registerDomain> =>
  registerDomain(name, { registrar: 'Namecheap', years: 1, autoRenew: false, privacy: true });

let count = 0;
async function site(
  files: Record<string, string> = { '/index.html': '<h1>One</h1>' }
): Promise<HostingProject> {
  const volume = `test_${++count}`;
  for (const [path, text] of Object.entries(files)) await vfs.write(volume, path, text);
  return createProject({ name: `test ${count}`, volume });
}
const now = (id: string): HostingProject => web.get().projects[id];

/** vi.waitFor polls too slowly to catch a build that runs on a moved clock. */
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 5000 && !ready(); i++) await new Promise((next) => setImmediate(next));
  expect(ready()).toBe(true);
}

describe('domains', () => {
  it('quotes real registrations as taken and enforces two years for .ai', async () => {
    expect((await checkDomain('taken.io')).available).toBe(false);
    const quote = await checkDomain('kittenwheels.ai');
    expect(quote).toMatchObject({ available: true, minYears: 2 });
    expect(quote.priceCents).toBe(priceOf('kittenwheels.ai').first);
    const domain = await buy('kittenwheels.ai');
    expect(domain.expiresAt - domain.registeredAt).toBe(2 * 365 * DAY);
    expect((await checkDomain('kittenwheels.ai')).available).toBe(false);
    await expect(buy('kittenwheels.ai')).rejects.toThrow();
  });

  it('shows new records only after they have propagated, and old ones until then', async () => {
    const domain = await buy('slowdns.dev');
    setDns(domain.id, { type: 'TXT', name: '@', value: 'first', ttl: 300 });
    expect(dig('slowdns.dev', 'TXT')).toHaveLength(0);
    clock.advance(2 * HOUR);
    expect(dig('slowdns.dev', 'TXT')[0].value).toBe('first');
    const { id } = web.get().domains[domain.id].dns.find(({ value }) => value === 'first')!;
    setDns(domain.id, { id, type: 'TXT', name: '@', value: 'second', ttl: 300 });
    expect(dig('slowdns.dev', 'TXT').map(({ value }) => value)).toEqual(['first']);
    clock.advance(2 * HOUR);
    expect(dig('slowdns.dev', 'TXT').map(({ value }) => value)).toEqual(['second']);
    expect(propagationDelay('nameservers', 'x')).toBeGreaterThan(propagationDelay('new', 'x'));
  });

  it('takes mail only with an MX record', async () => {
    const domain = await buy('postbox.dev');
    clock.advance(DAY);
    expect(acceptsMail('nobody.dev')).toBe(false);
    setDns(domain.id, { type: 'MX', name: '@', value: '10 smtp.google.com', ttl: 300 });
    clock.advance(2 * HOUR);
    expect(acceptsMail('postbox.dev')).toBe(true);
  });

  it('expires', async () => {
    await buy('gone.dev');
    clock.advance(366 * DAY);
    expect(resolve('https://gone.dev/').kind).toBe('parked');
    clock.advance(90 * DAY);
    expect((await checkDomain('gone.dev')).available).toBe(true);
  });
});

describe('resolution', () => {
  it('asks modules first, then hosting, parking, the registry and the real web', async () => {
    registerModules([
      { id: 't', sites: [{ hosts: ['github.com'], title: 'GitHub', component: () => null }] } as never
    ]);
    const domain = await buy('orderly.dev');
    clock.advance(DAY);
    expect(resolve('github.com/x').kind).toBe('site');
    expect(resolve('orderly.dev').kind).toBe('parked');

    const project = await site();
    await deploy(project.id, 'first');
    expect(resolve(project.defaultHost)).toMatchObject({ kind: 'deployment', projectId: project.id });
    addDomain(project.id, 'orderly.dev');
    expect(domainConfig(now(project.id), 'orderly.dev')).toMatchObject({
      status: 'invalid',
      expected: [{ type: 'A', name: '@', value: '76.76.21.21' }]
    });
    for (const { id } of web.get().domains[domain.id].dns)
      web.set((s) => void (s.domains[domain.id].dns = s.domains[domain.id].dns.filter((r) => r.id !== id)));
    setDns(domain.id, { type: 'A', name: '@', value: '76.76.21.21', ttl: 300 });
    clock.advance(DAY);
    expect(domainConfig(now(project.id), 'orderly.dev').status).toBe('valid');
    expect(resolve('https://orderly.dev/')).toMatchObject({ kind: 'deployment', projectId: project.id });
    expect((await fetchFrom({ url: 'https://orderly.dev/' })).body).toContain('One');

    expect(resolve('https://no-such-name-here.com/').kind).toBe('external');
    await vi.waitFor(() => expect(resolve('https://no-such-name-here.com/').kind).toBe('nxdomain'));
    expect(resolve('https://example.com/').kind).toBe('external');
    expect(resolve('http://localhost:3000/')).toMatchObject({
      kind: 'offline',
      reason: 'ERR_CONNECTION_REFUSED'
    });
    os.set((s) => void (s.quick.airplane = true));
    expect(resolve('github.com').kind).toBe('offline');
    await expect(fetchFrom({ url: 'https://orderly.dev/' })).rejects.toMatchObject({
      code: 'ERR_INTERNET_DISCONNECTED'
    });
  });

  it('serves handlers, and never writes to the real web', async () => {
    const stop = handle('api.stripe.com', ({ method }) =>
      Promise.resolve({ status: 200, headers: {}, body: method })
    );
    expect((await fetchFrom({ url: 'https://api.stripe.com/v1/x', method: 'post' })).body).toBe('POST');
    stop();
    const post = await fetchFrom({ url: 'https://example.com/form', method: 'POST', body: 'a=1' });
    expect(post.status).toBe(405);
    expect((await fetchFrom({ url: 'https://example.com/' })).body).toContain('real');
    const failure = await fetchFrom({ url: 'https://surely-free-name.com/', method: 'POST' }).catch(
      chromeError
    );
    expect(failure).toBe('ERR_NAME_NOT_RESOLVED');
  });

  it('moves away when the nameservers move away', async () => {
    const domain = await buy('moving.dev');
    clock.advance(DAY);
    expect(resolve('moving.dev').kind).toBe('parked');
    setNameservers(domain.id, ['ns1.nowhere.example', 'ns2.nowhere.example']);
    expect(resolve('moving.dev').kind).toBe('parked');
    clock.advance(3 * DAY);
    expect(resolve('moving.dev').kind).not.toBe('parked');
  });
});

describe('deployments', () => {
  it('goes through its states and keeps every version', async () => {
    const seen: string[] = [];
    const stop = bus.on('site.deployed', ({ deployment }) => void seen.push(deployment.message));
    const project = await site();
    const running = deploy(project.id, 'first');
    await until(() => now(project.id).deployments[0]?.status === 'building');
    expect((await fetchFrom({ url: `https://${project.defaultHost}/` })).status).toBe(404);
    const first = await running;
    expect(first.status).toBe('ready');
    expect(first.readyAt! - first.createdAt).toBeGreaterThan(3000);
    expect(first.readyAt! - first.createdAt).toBeLessThan(2 * MINUTE);
    expect(first.log.at(-1)?.line).toBe('Deployment completed');

    // What is live does not change until the next deployment.
    await vfs.write(project.volume, '/index.html', '<h1>Two</h1>');
    const live = async (): Promise<string> =>
      (await fetchFrom({ url: `https://${project.defaultHost}/` })).body;
    expect(await live()).toContain('One');
    const preview = await deploy(project.id, 'try', { target: 'preview' });
    expect(await live()).toContain('One');
    expect((await fetchFrom({ url: `https://${preview.host}/` })).body).toContain('Two');
    await deploy(project.id, 'second');
    expect(await live()).toContain('Two');
    expect(now(project.id).deployments.find(({ id }) => id === first.id)?.status).toBe('superseded');
    promote(project.id, first.id);
    expect(await live()).toContain('One');
    expect(seen).toEqual(['first', 'try', 'second', 'first']);
    stop();
  });

  it('keeps the last good version when a build fails', async () => {
    const project = await site();
    await deploy(project.id, 'good');
    await vfs.write(project.volume, '/package.json', '{ "name": ');
    const failed = await deploy(project.id, 'bad');
    expect(failed.status).toBe('error');
    expect(failed.error).toBeTruthy();
    expect((await fetchFrom({ url: `https://${project.defaultHost}/` })).body).toContain('One');
  });

  it('can be cancelled', async () => {
    const project = await site();
    const running = deploy(project.id, 'oops');
    await until(() => now(project.id).deployments.length === 1);
    cancelDeployment(project.id, now(project.id).deployments[0].id);
    expect(await running).toMatchObject({ status: 'error', error: 'Canceled' });
    expect((await fetchFrom({ url: `https://${project.defaultHost}/` })).status).toBe(404);
  });

  it('serves clean addresses, rewrites, redirects and headers from vercel.json', async () => {
    const project = await site({
      '/index.html': 'home',
      '/docs/intro.html': 'intro',
      '/404.html': 'lost',
      '/vercel.json': JSON.stringify({
        cleanUrls: true,
        redirects: [{ source: '/old/:page', destination: '/docs/:page', permanent: true }],
        headers: [{ source: '/(.*)', headers: [{ key: 'X-Frame-Options', value: 'DENY' }] }]
      })
    });
    await deploy(project.id, 'first');
    const get = (path: string): ReturnType<typeof fetchFrom> =>
      fetchFrom({ url: `https://${project.defaultHost}${path}` });
    expect((await get('/docs/intro')).body).toBe('intro');
    expect(await get('/old/intro')).toMatchObject({ status: 308, headers: { location: '/docs/intro' } });
    expect(await get('/nowhere')).toMatchObject({ status: 404, body: 'lost' });
    expect((await get('/')).headers['x-frame-options']).toBe('DENY');
  });
});
