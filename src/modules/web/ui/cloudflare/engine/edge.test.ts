import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { through, hiddenBehind } from '../../../engine/front';
import { netFailure } from '../../../engine/net';
import { web } from '../../../engine/state';
import { cloudflare } from './state';
import { startEdge, syncShields } from './edge';
import { settleZones } from './zones';
import type { DomainRecord, SimRequest, SimResponse } from '@/contracts/web';
import type { Site } from './state';

const HOST = 'lumen.dev';
const origin = vi.fn<(request: SimRequest) => Promise<SimResponse>>();
const ask = (url = `https://${HOST}/`, more: Partial<SimRequest> = {}): Promise<SimResponse> =>
  through({ url, method: 'GET', headers: {}, body: null, origin: 'site', ...more }, origin);

const put = (patch: Partial<Site> = {}): void =>
  cloudflare.set((s) => {
    s.sites.z = {
      id: 'z',
      owner: 'me',
      name: HOST,
      plan: 'free',
      status: 'active',
      addedAt: 0,
      activatedAt: clock.now() - HOUR,
      nameservers: [],
      before: [],
      records: [
        {
          id: 'a',
          type: 'A',
          name: '@',
          content: '76.76.21.21',
          proxied: true,
          ttl: 1,
          comment: '',
          editedAt: 0
        },
        {
          id: 'b',
          type: 'A',
          name: 'api',
          content: '10.0.0.1',
          proxied: false,
          ttl: 1,
          comment: '',
          editedAt: 0
        }
      ],
      ssl: 'full',
      starred: false,
      ...patch
    };
  });

let stop: () => void;
beforeEach(() => {
  stop = startEdge();
  // Like Vercel: http is always sent on to https.
  origin.mockReset().mockImplementation(({ url }) => {
    const answer: SimResponse = url.startsWith('http:')
      ? { status: 308, headers: { location: url.replace('http:', 'https:') }, body: '' }
      : { status: 200, headers: { server: 'Vercel' }, body: 'hello' };
    return Promise.resolve(answer);
  });
});
afterEach(() => stop());

describe('the proxy', () => {
  it('stands only in front of proxied records', async () => {
    put();
    expect((await ask()).headers).toMatchObject({ server: 'cloudflare', 'cf-cache-status': 'DYNAMIC' });
    expect((await ask(`https://api.${HOST}/`)).headers.server).toBe('Vercel');
    expect(hiddenBehind(HOST)?.every((ip) => /^(104\.21|172\.67)\./.test(ip))).toBe(true);
    expect(hiddenBehind(`api.${HOST}`)).toBeNull();
  });

  it('sends visitors in circles with the wrong SSL mode', async () => {
    put({ ssl: 'flexible' });
    expect(await ask()).toMatchObject({ status: 308, headers: { location: `https://${HOST}/` } });
    put({ ssl: 'off' });
    expect(await ask()).toMatchObject({ status: 301, headers: { location: `http://${HOST}/` } });
  });

  it('says what is wrong with the server behind it', async () => {
    put({ ssl: 'strict' });
    origin.mockRejectedValue(netFailure('EPROTO', HOST));
    expect((await ask()).status).toBe(526);
    put({ ssl: 'full' });
    expect((await ask()).status).toBe(525);
    origin.mockRejectedValue(netFailure('ETIMEDOUT', '10.0.0.1'));
    expect((await ask()).status).toBe(522);
  });

  it('checks browsers and stops scripts under attack', async () => {
    put({ underAttack: true });
    expect(await ask()).toMatchObject({
      status: 403,
      body: expect.stringContaining('Just a moment') as string
    });
    expect((await ask(undefined, { headers: { cookie: 'cf_clearance=1' } })).status).toBe(200);
    expect((await ask(undefined, { origin: 'visitor' })).status).toBe(200);
    expect((await ask(undefined, { origin: 'function' })).status).toBe(403);
  });

  it('limits how often one address may ask', async () => {
    put({ rateLimit: { path: '/api', requests: 3 } });
    const answers = [];
    for (let i = 0; i < 5; i++) answers.push((await ask(`https://${HOST}/api/x`)).status);
    expect(answers).toEqual([200, 200, 200, 429, 429]);
    expect((await ask()).status).toBe(200);
  });

  it('is out of the way while the domain is expired, and back after it was renewed', async () => {
    put({ nameservers: ['jake.ns.cloudflare.com'] });
    const now = clock.now();
    const domain = {
      id: 'dom',
      name: HOST,
      registrar: 'Namecheap',
      nameservers: ['jake.ns.cloudflare.com'],
      nameserversLiveAt: now - 300 * DAY,
      dns: [],
      registeredAt: now - 365 * DAY,
      expiresAt: now - HOUR
    };
    web.set((s) => void (s.domains.dom = domain as unknown as DomainRecord));
    expect((await ask()).headers.server).toBe('Vercel');
    settleZones(now);
    expect(cloudflare.get().sites.z.status).toBe('moved');
    web.set((s) => void (s.domains.dom.expiresAt = now + 365 * DAY));
    settleZones(now);
    expect(cloudflare.get().sites.z.status).toBe('active');
    expect((await ask()).headers.server).toBe('cloudflare');
    web.set((s) => void delete s.domains.dom);
  });

  it('tells attackers what stands in their way', () => {
    const shields: Record<string, { proxy?: boolean }> = {};
    provide('security', {
      shieldOf: (host: string) => shields[host] ?? { proxy: true },
      setShield: (host: string, patch: object) => void (shields[host] = { ...shields[host], ...patch })
    } as never);
    put();
    syncShields();
    expect(shields).toEqual({ [`api.${HOST}`]: { proxy: false } });
  });
});
