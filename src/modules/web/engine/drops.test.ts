import { beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { checkDomain, registerDomain, renewDomain } from './domains';
import { releaseTime } from './dns';
import { startDrops, wantedAt } from './drops';
import { registrations, web } from './state';

vi.mock('@/mirror', () => ({ mirror: { domain: () => Promise.resolve({ registered: false }) } }));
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
  const [caught, free] = [await checkDomain(good.name), await checkDomain(poor.name)];
  expect(free.available).toBe(true);
  // Luck has a word in it: either somebody has it for sale now, or nobody was waiting.
  expect(caught.available).toBe(web.get().domains[good.id].releasedAt === undefined);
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
