import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { clock, HOUR } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { through } from '../../../engine/front';
import { web } from '../../../engine/state';
import { challengeFor, changeFirewall, startFirewall, syncFirewall } from './firewall';
import { vercel } from './state';
import type { Shield } from '@/contracts/security';
import type { SimRequest } from '@/contracts/web';

const HOST = 'tool.vercel.app';
const shields: Record<string, Shield> = {};
const status = async (path = '/', more: Partial<SimRequest> = {}): Promise<number> =>
  (
    await through(
      { url: `https://${HOST}${path}`, method: 'GET', headers: {}, body: null, origin: 'site', ...more },
      () => Promise.resolve({ status: 200, headers: {}, body: '' })
    )
  ).status;

let stop: () => void;
beforeAll(() => {
  provide('security', {
    shieldOf: (host: string) => shields[host] ?? {},
    setShield: (host: string, patch: Shield) => void (shields[host] = { ...shields[host], ...patch })
  } as never);
  stop = startFirewall();
});
afterAll(() => stop());
beforeEach(() => {
  delete shields[HOST];
  vercel.set((s) => void (s.firewall = {}));
  web.set(
    (s) => void (s.projects = { p: { id: 'p', defaultHost: HOST, domains: [], deployments: [] } as never })
  );
});

it('checks every browser while it is on, and turns itself off', async () => {
  challengeFor('p', HOUR);
  expect(await status()).toBe(429);
  expect(await status('/', { headers: { cookie: '_vcrcs=1' } })).toBe(200);
  expect(shields[HOST].challengeUntil).toBeGreaterThan(clock.now());
  clock.advance(HOUR + 1);
  expect(await status()).toBe(200);
});

it('limits one address on the paths of the rule', async () => {
  changeFirewall('p', { limit: { path: '/api', requests: 2, windowS: 60 } });
  expect(shields[HOST].rateLimit).toBe(true);
  expect([await status('/api'), await status('/api'), await status('/api'), await status()]).toEqual([
    200, 200, 429, 200
  ]);
  changeFirewall('p', { limit: undefined });
  expect(shields[HOST].rateLimit).toBe(false);
  expect(vercel.get().firewall.p.limit).toBeUndefined();
});

it('shows the rule somebody of the team has set', () => {
  shields[HOST] = { rateLimit: true };
  syncFirewall();
  expect(vercel.get().firewall.p.limit).toMatchObject({ path: '/', requests: 60 });
});
