import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { traffic, web } from './state';
import { sendVisitors, settleTraffic, siteTotals, startVisitors } from './visitors';
import type { BillingService } from '@/contracts/billing';
import type { SiteFacts } from './state';

const facts: SiteFacts = {
  deploymentId: 'd1',
  fingerprint: 'one',
  title: 'Tool',
  words: 500,
  paths: ['/', '/pricing'],
  emails: [],
  priceIds: ['price_1'],
  canSignUp: true,
  hasMessageField: false,
  errors: [],
  digest: ''
};
const verdict = { clarity: 0.9, trust: 0.9, design: 0.8, usefulness: 0.8, desire: 0.8 };
const available = vi.hoisted(() => ({ brain: true }));
const filled = vi.hoisted(() => vi.fn(() => Promise.resolve<string | null>(null)));
vi.mock('./probe', () => ({
  inspect: () => Promise.resolve({ facts }),
  fillInForm: filled
}));
vi.mock('./judge', () => ({
  judge: () =>
    Promise.resolve({
      ...verdict,
      fingerprint: 'one',
      at: 0,
      fairPriceCents: 2000,
      monthlySearches: 1000,
      summary: ''
    })
}));
const letter = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brainAvailable: () => available.brain,
  BrainError: class extends Error {},
  brain: { json: letter }
}));
const mailed = vi.hoisted(() => vi.fn());
vi.mock('@/world/comms', async (original) => ({
  ...(await original<object>()),
  playerEmail: () => ({ name: 'Alex', email: 'alex@gmail.com' }),
  deliverEmail: mailed
}));
vi.mock('@/world/casting', () => ({ castPeople: () => Promise.resolve() }));

const collect = vi.fn((_: Parameters<BillingService['collect']>[0]) => true);
let ready = true;
provide('billing', {
  ready: () => ready,
  products: () => [
    {
      id: 'prod',
      name: 'Tool Pro',
      description: '',
      active: true,
      prices: [{ id: 'price_1', amountCents: 1500, interval: 'month' }]
    }
  ],
  paymentLinks: () => [],
  checkout: () => null,
  pay: () => ({ ok: false, amountCents: 0 }),
  cardOf: () => '',
  collect
} satisfies BillingService);

const HOST = 'tool.vercel.app';
let stops: (() => void)[] = [];
beforeAll(() => void (stops = startVisitors()));
afterAll(() => stops.forEach((stop) => stop()));
beforeEach(() => {
  ready = true;
  available.brain = true;
  collect.mockClear();
  filled.mockClear();
  traffic.set((s) => void (s.byProject = {}));
  const now = clock.now();
  const deployment = {
    id: 'd1',
    createdAt: now,
    readyAt: now,
    status: 'ready',
    target: 'production',
    volume: 'v',
    log: [],
    message: ''
  };
  const project = {
    id: 'p1',
    name: 'tool',
    volume: 'x',
    root: '/',
    defaultHost: HOST,
    domains: [],
    env: {},
    createdAt: now,
    deployments: [deployment],
    productionId: 'd1'
  };
  web.set((s) => void (s.projects = { p1: project as never }));
  bus.emit('site.deployed', { project: web.get().projects.p1, deployment: deployment as never });
});

async function pass(ms: number): Promise<void> {
  clock.advance(ms);
  settleTraffic(clock.now());
  runDueTasks(clock.now());
  await new Promise((done) => setTimeout(done, 5));
}
const totals = (): ReturnType<typeof siteTotals> => siteTotals('p1', { from: 0, to: clock.now() + 1 });

it('gives a new site next to nobody', async () => {
  await pass(HOUR);
  await pass(7 * DAY);
  expect(totals().visitors).toBeLessThan(15);
  expect(collect).not.toHaveBeenCalled();
});

it('turns a wave into signups, real form submissions and people at the till', async () => {
  const signups = vi.fn();
  const stop = bus.on('site.signups', signups);
  await pass(HOUR);
  sendVisitors(`https://${HOST}/`, { source: 'news.ycombinator.com', visitors: 8000, overMs: DAY });
  await pass(3 * DAY);
  await pass(HOUR);
  const { visitors, referrers, signups: count = 0 } = totals();
  expect(visitors).toBeGreaterThan(7500);
  expect(referrers['news.ycombinator.com']).toBeGreaterThan(0.98 * visitors);
  expect(count).toBeGreaterThan(100);
  expect(signups.mock.calls.reduce((sum, [event]) => sum + (event as { count: number }).count, 0)).toBe(
    count
  );
  expect(filled).toHaveBeenCalled();
  const buyers = collect.mock.calls.reduce((sum, [sale]) => sum + sale.payments, 0);
  expect(buyers).toBeGreaterThan(20);
  expect(collect.mock.calls.every(([sale]) => sale.amountCents === sale.payments * 1500)).toBe(true);
  expect(new Set(collect.mock.calls.map(([{ ref }]) => ref)).size).toBe(collect.mock.calls.length);
  stop();
});

it('sees customers come back, who do not buy it again', async () => {
  await pass(HOUR);
  const before = totals().visitors;
  collect.mockClear();
  bus.emit('billing.collected', {
    amountCents: 90_000,
    payments: 60,
    description: 'Tool Pro',
    ref: 'pay:1',
    at: clock.now()
  });
  await pass(7 * DAY);
  expect(totals().visitors - before).toBeGreaterThan(100);
  expect(collect.mock.calls.reduce((sum, [sale]) => sum + sale.payments, 0)).toBeLessThan(3);
});

it('counts a flood as machines, and turns it away once something stands in front', async () => {
  const shield = { rateLimit: false };
  provide('security', { shieldOf: () => shield } as never);
  await pass(HOUR);
  const people = totals().visitors;
  sendVisitors(HOST, { source: 'direct', visitors: 1_000_000, overMs: 6 * HOUR, bots: true });
  await pass(2 * HOUR);
  const { visitors, bots = 0, denied = 0 } = totals();
  expect(visitors).toBeLessThan(people + 10);
  expect(bots).toBeGreaterThan(20_000);
  expect(denied).toBeGreaterThan(5 * bots);
  shield.rateLimit = true;
  await pass(2 * HOUR);
  expect(totals().bots).toBe(bots);
  bus.emit('security.incident', { incident: { kind: 'flood', target: HOST } as never, event: 'ended' });
  expect(traffic.get().byProject.p1.bursts.some((burst) => burst.bots)).toBe(false);
  shield.rateLimit = false;
});

it('sells nothing without a payment account, and converts nobody before the page was judged', async () => {
  ready = false;
  available.brain = false;
  await pass(HOUR);
  sendVisitors(HOST, { source: 't.co', visitors: 3000, overMs: DAY });
  await pass(3 * DAY);
  expect(totals().signups).toBe(0);
  expect(collect).not.toHaveBeenCalled();
  expect(totals().visitors).toBeGreaterThan(2000);
});

it('loses the people who arrive while the site is down', async () => {
  await pass(HOUR);
  sendVisitors(HOST, { source: 't.co', visitors: 3000, overMs: HOUR });
  web.set((s) => void (s.projects.p1.productionId = undefined));
  await pass(DAY);
  expect(totals().visitors).toBeLessThan(5);
});

it('stops converting once a visitor found the form broken', async () => {
  filled.mockResolvedValue('POST /api/join answered 500');
  await pass(HOUR);
  sendVisitors(HOST, { source: 't.co', visitors: 3000, overMs: HOUR });
  await pass(4 * HOUR);
  await pass(HOUR);
  await vi.waitFor(() => expect(traffic.get().byProject.p1.facts?.formBroken).toContain('500'));
  const before = totals().signups;
  sendVisitors(HOST, { source: 't.co', visitors: 3000, overMs: HOUR });
  await pass(DAY);
  expect(totals().signups).toBe(before);
});

it('lets a few visitors write to the address on the page, from what brought them, and some keep silent', async () => {
  facts.emails = ['alex@gmail.com'];
  facts.errors = ['ReferenceError: total is not defined'];
  let asked = 0;
  letter.mockImplementation(() =>
    Promise.resolve({ writes: asked++ % 2 === 0, subject: 'your page', text: `Letter ${asked}` })
  );
  await pass(HOUR);
  sendVisitors(HOST, {
    source: 'reddit.com',
    visitors: 4000,
    overMs: DAY,
    why: 'A thread about small tools.'
  });
  for (let i = 0; i < 12; i++) await pass(4 * HOUR);
  const { letters = [] } = traffic.get().byProject.p1;
  expect(asked).toBeGreaterThan(1);
  expect(mailed).toHaveBeenCalledTimes(Math.ceil(asked / 2));
  expect(letters.length).toBe(Math.min(12, Math.ceil(asked / 2)));
  expect((letter.mock.calls[0] as [{ prompt: string }])[0].prompt).toContain('A thread about small tools.');
});
