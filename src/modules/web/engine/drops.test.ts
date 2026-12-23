import { beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { checkDomain, registerDomain, renewDomain } from './domains';
import { releaseTime } from './dns';
import { startDrops, wantedAt } from './drops';
import { registrations, web } from './state';

vi.mock('@/mirror', () => ({ mirror: { domain: () => Promise.resolve({ registered: false }) } }));
// The draw always lies in the middle: only what a name is worth decides here.
vi.mock('@/kernel/rng', async (original) => {
  const real = await original<{ rng: (seed: string) => object }>();
  return {
    ...real,
    rng: (seed: string) => ({
      ...real.rng(seed),
      ...(seed.startsWith('drop:') && { chance: (p: number) => p > 0.5 })
    })
  };
});
vi.mock('@/world/money', async (original) => ({
  ...(await original<object>()),
  charge: () => ({ ok: true })
}));

startDrops();
beforeEach(() => {
  web.set((s) => void (s.domains = {}));
  registrations.set((s) => void (s.names = {}));
});
const buy = (name: string) =>
  registerDomain(name, { registrar: 'Namecheap', years: 1, autoRenew: false, privacy: true });
const passTo = (at: number): void => {
  clock.advance(at - clock.now());
  runDueTasks(clock.now());
};

it('a name worth money is caught by a trader when it is deleted, one nobody wants stays free', async () => {
  const good = await buy('harborlight.com');
  const poor = await buy('qx7-vkzp0rt9.xyz');
  expect(wantedAt(good, clock.now())).toBeGreaterThan(0.6);
  expect(wantedAt(poor, clock.now())).toBeLessThan(0.1);
  passTo(releaseTime(good) - DAY);
  expect((await checkDomain(good.name)).available).toBe(false);
  passTo(releaseTime(good) + DAY);
  expect((await checkDomain(good.name)).available).toBe(false);
  expect(web.get().domains[good.id].releasedAt).toBeDefined();
  expect((await checkDomain(poor.name)).available).toBe(true);
});

it('a renewed name is left alone until it runs out again', async () => {
  const { id, ...domain } = await buy('harborlight.com');
  const first = releaseTime({ id, ...domain });
  passTo(domain.expiresAt + DAY);
  expect(renewDomain(id, 1, { cardId: 'c' }).ok).toBe(true);
  passTo(first + DAY);
  expect(web.get().domains[id].releasedAt).toBeUndefined();
  expect((await checkDomain(domain.name)).available).toBe(false);
});
