import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rng } from '@/kernel/rng';
import { actors, rememberActor } from './actors';
import { persona } from './personas';
import { howTheyKnowPhone } from './phone-number';
import { player } from './player';
import { ringing } from './ringing';
import { seats } from './seats';
import { callsPerDay, couldRing, dayCalls, drawn, planDay } from './ringing-day';
import type { Player } from '@/contracts/identity';
import type { Seat } from './seats';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

/** Ten in the morning in San Francisco. */
const MORNING = Date.UTC(2026, 5, 3, 17);
beforeEach(() => {
  vi.useFakeTimers({ now: MORNING, toFake: ['Date'] });
  for (const slice of [actors, dayCalls, ringing, player, seats]) slice.reset();
  player.set(
    (s) =>
      void (s.me = {
        firstName: 'Alex',
        lastName: 'Rivera',
        phone: '(415) 555-0142',
        home: { city: 'San Francisco', country: 'United States', timezone: 'America/Los_Angeles' },
        setupComplete: true
      } as Player)
  );
  const friend = persona('ann');
  rememberActor({
    ...friend,
    id: 'ann',
    name: 'Ann Lee',
    handles: { ...friend.handles, phone: '(415) 555-0177' },
    relation: { ...friend.relation, familiarity: 40 }
  });
  rememberActor({ ...persona('someone'), id: 'someone', name: 'Some One' });
});
afterEach(() => vi.useRealTimers());

it('rings about once a day for somebody unknown and several times for the head of a known house', () => {
  const r = rng('days');
  const days = (expected: number): number[] =>
    Array.from({ length: 2000 }, () => drawn(expected, () => r.next()));
  const unknown = days(callsPerDay({ news: 0, followers: 0, staff: 0, leads: false }));
  const mean = unknown.reduce((a, b) => a + b, 0) / unknown.length;
  expect(mean).toBeGreaterThan(0.7);
  expect(mean).toBeLessThan(1.2);
  // Silent days are as ordinary as days with two.
  expect(unknown.filter((n) => n === 0).length).toBeGreaterThan(500);
  expect(unknown.filter((n) => n > 3).length).toBeLessThan(60);
  const head = callsPerDay({ news: 6, followers: 900_000, staff: 4, leads: true });
  expect(head).toBeGreaterThan(3.5);
  expect(head).toBeLessThanOrEqual(5);
});

it('only lets those ring who have the number', () => {
  expect(couldRing().map(({ actor }) => actor.id)).toEqual(['ann']);
});

it('does not hand the number to somebody who only ever commented on posts', () => {
  const fan = persona('fan');
  rememberActor({ ...fan, id: 'fan', relation: { ...fan.relation, sentiment: 60, familiarity: 90 } });
  expect(howTheyKnowPhone(actors.get().byId.fan)).toBeNull();
  expect(couldRing().map(({ actor }) => actor.id)).toEqual(['ann']);
});

it('lets them ring at their time, and somebody new only with a way to the number', async () => {
  const about = { about: 'The garden', speaker: null, sells: false };
  const who = { name: 'Bo Reed', job: 'roofer', place: 'Oakland', voice: 'loud', way: 1 };
  json.mockResolvedValue({
    calls: [
      { ...about, who: 'c1', new: null, at: '15:30', why: 'Her dog ran off.' },
      { ...about, who: 'new', new: who, at: '08:00', why: 'Wants to look at the roof.' },
      { ...about, who: 'new', new: { ...who, name: 'Cy Orr', way: 9 }, at: '12:00', why: 'Nobody knows.' }
    ]
  });
  expect(await planDay(MORNING, 3)).toBe(2);
  const plans = Object.values(ringing.get().plans);
  expect(plans.map(({ actorId }) => actors.get().byId[actorId].name)).toEqual(['Ann Lee', 'Bo Reed']);
  expect(plans[0].at).toBe(Date.UTC(2026, 5, 3, 22, 30));
  // The morning is over: he rings later today.
  expect(plans[1].at).toBeGreaterThan(MORNING);
  expect(howTheyKnowPhone(actors.get().byId[plans[1].actorId])).toContain('Ann Lee passed it on');
  // Who rang today does not ring tomorrow about something else.
  expect(couldRing()).toEqual([]);
});

it('lets the world outside ring whoever leads a known house', async () => {
  json.mockResolvedValue({ calls: [] });
  await planDay(MORNING, 2);
  expect(json.mock.lastCall?.[0].prompt).not.toContain('switchboard');
  const seat = {
    companyId: 'org:anthropic.com',
    name: 'Anthropic',
    domain: 'anthropic.com',
    status: 'active'
  };
  seats.set((s) => void (s.byId['org:anthropic.com'] = { ...seat, title: 'CEO' } as Seat));
  await planDay(MORNING, 2);
  expect(json.mock.lastCall?.[0].prompt).toContain('the switchboard of Anthropic put them through');
  expect(json.mock.lastCall?.[0].prompt).toContain('At least 1 of them is for the head of Anthropic');
});
