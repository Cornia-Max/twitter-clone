import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { slices } from '@/kernel/slice';
import { actorCard, getActor, rememberActor } from '@/world/actors';
import { orgActor, findOrg } from '@/world/orgs';
import { seats } from '@/world/seats';
import { publish } from './feed';
import { completeProfile, ownFollowers, placeFollowers, profileViews } from './network';
import { linkedin } from './state';
import type { Id, Ms } from '@/contracts/common';

let now = Date.UTC(2026, 11, 1, 17);
beforeEach(async () => {
  await slices.hydrateAll();
  vi.spyOn(clock, 'now').mockImplementation(() => now);
});
afterEach(() => {
  seats.reset();
  vi.restoreAllMocks();
});

function sit(status: 'active' | 'removed' = 'active', endedAt?: Ms): Id {
  const org = orgActor(findOrg('anthropic.com')!);
  seats.set((s) => {
    s.byId[org.id] = {
      ...{ companyId: org.id, name: org.name, title: 'Chief Executive Officer' },
      ...{ since: s.byId[org.id]?.since ?? now, status, endedAt },
      ...{ salaryCents: 1, grant: 0, vested: 0, board: [], goals: [], minutes: [], notes: [] },
      ...{ decisions: [], calendar: [] }
    } as unknown as (typeof s.byId)[Id];
  });
  return org.id;
}

it('is followed on LinkedIn for the chair, more every day, and keeps those who came', () => {
  expect([ownFollowers(), placeFollowers()]).toEqual([0, 0]);
  sit();
  expect(ownFollowers()).toBe(0);
  now += DAY;
  const first = ownFollowers();
  expect(first).toBeGreaterThan(1500);
  now += 20 * DAY;
  const later = ownFollowers();
  expect(later).toBeGreaterThan(first * 4);
  expect(later).toBeLessThan(110_000);
  sit('removed', now);
  now += 30 * DAY;
  expect(ownFollowers()).toBe(later);
  expect(placeFollowers()).toBe(0);
});

it('is read by thousands who follow the place, not by a dozen contacts', () => {
  // How far one post gets is a matter of luck, so the best of a dozen counts.
  const best = (): number =>
    Math.max(...Array.from({ length: 12 }, () => publish({ text: 'Morning.' }).reach));
  const before = best();
  sit();
  expect(before).toBeLessThan(10);
  expect(best()).toBeGreaterThan(200);
});

it('is looked up by hundreds within hours, and every page counts them', () => {
  sit();
  completeProfile({ accountId: 'li', firstName: 'Alex', lastName: 'Rivera' });
  const [first] = pendingTasks('people.networkDay');
  expect(first.at - now).toBeLessThan(2 * HOUR);
  const { named, hidden } = profileViews({
    ...linkedin.get().me!,
    viewers: [{ actorId: 'somebody', at: now }],
    passers: [
      { at: now, count: 300 },
      { at: now - 91 * DAY, count: 500 }
    ]
  });
  expect([named.length, hidden]).toEqual([1, 300]);
});

it('says nothing made up about the character of a real person', () => {
  const base = {
    kind: 'public_figure',
    simulatable: true,
    handles: {},
    interests: [],
    voice: 'short'
  } as const;
  const traits = {
    warmth: 0.5,
    skepticism: 0.6,
    humor: 0.4,
    generosity: 0.2,
    techSavvy: 0.6,
    temper: 0.2,
    activity: 0.3
  };
  const relation = { sentiment: 0, familiarity: 0, notes: [] };
  const some = { ...base, interests: [], traits, relation, reach: 9000 };
  rememberActor({ ...some, id: 'real', name: 'Somebody Known', real: true });
  rememberActor({ ...some, id: 'made', name: 'Somebody Made Up', real: false });
  expect(actorCard(getActor('real')!)).not.toContain('Temperament');
  expect(actorCard(getActor('made')!)).toContain('Temperament');
});
