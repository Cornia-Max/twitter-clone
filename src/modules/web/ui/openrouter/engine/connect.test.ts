import { afterAll, beforeAll, expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { createAccount } from '@/world/accounts';
import { connectMissing, detach, needsOf, siteOf, wiringOf } from '@/world/connect';
import { keysIn, mask } from '@/world/hands';
import { handleApi } from './api';
import { startConnect } from './connect';
import { openrouter, SERVICE } from './state';
import type { HostingProject, NetService, WebService } from '@/contracts/web';

const project = {
  id: 'p',
  env: {},
  domains: [],
  defaultHost: 'minutely.vercel.app'
} as unknown as HostingProject;
const site = () =>
  siteOf('p', 'minutely', new Map([['/api/minutes.js', 'const key = process.env.OPENROUTER_API_KEY']]));
let stops: (() => void)[] = [];

beforeAll(() => {
  provide('web', {
    project: () => project,
    updateProject: (_id: string, patch: Partial<HostingProject>) => Object.assign(project, patch)
  } as unknown as WebService);
  provide('net', { fetch: handleApi } as unknown as NetService);
  stops = startConnect();
});
afterAll(() => stops.forEach((stop) => stop()));

it('gives a project a key of its own that works, and takes it back', async () => {
  expect(await connectMissing(site())).toBe(false);
  await createAccount({ service: SERVICE, displayName: 'Ann', email: 'ann@example.com' });
  expect(await connectMissing(site())).toBe(true);
  const key = project.env.OPENROUTER_API_KEY;
  expect(needsOf(site())).toMatchObject([{ service: SERVICE, met: true }]);
  expect(wiringOf('p').attached[SERVICE]).toMatchObject({ account: 'Ann', detail: 'the key works' });
  expect(keysIn(`use ${key}`)).toMatchObject([{ works: true, what: 'the OpenRouter key minutely' }]);
  expect(mask(`use ${key}`)).toBe(`use sk-or-v1-…${key.slice(-4)}`);
  await detach(site(), SERVICE);
  expect([project.env, openrouter.get().keys]).toEqual([{}, {}]);
  expect(keysIn(key)).toMatchObject([{ works: false, unknown: true }]);
});
