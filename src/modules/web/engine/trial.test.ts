import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { isScheduled, runDueTasks } from '@/kernel/scheduler';
import { traffic, web } from './state';
import { planTrial, shownBy, startTrials, versionOf } from './trial';
import type { SiteFacts, SiteTraffic } from './state';
import type { HostingProject } from '@/contracts/web';

const say = vi.hoisted(() => vi.fn(() => Promise.resolve('Ann: ship it Friday. Bo: I write the notes.')));
const use = vi.hoisted(() => vi.fn());
vi.mock('./probe', () => ({ tryTool: use }));
vi.mock('@/brain', () => ({
  brainAvailable: () => true,
  BrainError: class extends Error {},
  brain: { text: say }
}));

const facts = {
  deploymentId: 'd1',
  fingerprint: 'page',
  digest: 'Minutely',
  tool: { path: '/', label: 'Transcript', button: 'Write the minutes' }
} as SiteFacts;
const site = (): SiteTraffic => traffic.get().byProject.p1;
const again = vi.fn();
startTrials((work) => work(), again);

beforeEach(() => {
  vi.clearAllMocks();
  web.set((s) => void (s.projects = { p1: { id: 'p1' } as HostingProject }));
  traffic.set(
    (s) =>
      void (s.byProject = {
        p1: { settledUntil: 0, bursts: [], buckets: {}, posts: {}, submittedAt: [], facts }
      })
  );
});

const visit = async (visitors: number): Promise<void> => {
  planTrial(site(), 'p1', visitors, clock.now());
  clock.advance(HOUR);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(site().trial?.deploymentId).toBe(site().facts?.deploymentId));
};

it('a visitor uses what the page is for, once per version, and always with the same words', async () => {
  planTrial(site(), 'p1', 0, clock.now());
  clock.advance(HOUR);
  runDueTasks(clock.now());
  expect(say).not.toHaveBeenCalled();

  use.mockResolvedValue({ ok: false, saw: 'It showed: "Try again." (POST /api/minutes answered 502)' });
  await visit(60);
  expect(shownBy(site())).toContain('pressed "Write the minutes". It showed: "Try again." (POST');
  expect(versionOf(site())).toBe('page-');
  expect(again).toHaveBeenCalledTimes(1);

  // Repaired and deployed: what was seen before says nothing about it any more.
  traffic.set((s) => void (s.byProject.p1.facts = { ...facts, deploymentId: 'd2' }));
  expect(shownBy(site())).toBe('Minutely');
  use.mockResolvedValue({ ok: true, saw: 'It showed: "Bo writes the notes."' });
  await visit(60);
  expect(versionOf(site())).toBe('page+');
  expect(say).toHaveBeenCalledTimes(1);
});

it('is tried again without a new version, because credits are bought and run out', async () => {
  use.mockResolvedValue({ ok: false, saw: 'Insufficient credits' });
  await visit(60);
  planTrial(site(), 'p1', 60, clock.now());
  expect(isScheduled('web.try:p1')).toBe(false);

  clock.advance(5 * HOUR);
  use.mockResolvedValue({ ok: true, saw: 'It showed: "Bo writes the notes."' });
  await visit(60);
  await vi.waitFor(() => expect(versionOf(site())).toBe('page+'));
  clock.advance(DAY);
  planTrial(site(), 'p1', 60, clock.now());
  expect(isScheduled('web.try:p1')).toBe(false);
  clock.advance(7 * DAY);
  use.mockResolvedValue({ ok: false, saw: 'Insufficient credits' });
  await visit(60);
  await vi.waitFor(() => expect(versionOf(site())).toBe('page-'));
});
