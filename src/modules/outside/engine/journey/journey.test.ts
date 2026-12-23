import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { notifications } from '@/world/comms';
import { here } from '@/world/here';
import { issueCard, money, openAccount } from '@/world/money';
import { player } from '@/world/player';
import { startOutside, settle } from '..';
import { placeOnTheWay } from '../encounters';
import { currentPlace, outside } from '../state';
import { positionAt } from '../travel';
import { currentTrip, goBack, receipts } from '../trips';
import { borderDeeds } from './border';
import { readNeed, procedureFor } from './entry';
import { flightsFor, charterFor } from './flights';
import { applyFor, book, callOffTrip, leaveAt, papers, rebook, planesFor, setOffFor } from '.';
import { departure, journeyOf, journeys } from './state';
import type { PaySource } from '@/contracts/money';
import type { Place } from '@/contracts/outside';
import type { Payer } from './state';

const json = vi.hoisted(() => vi.fn());
const sky = vi.hoisted(() => ({ code: 1 }));
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
vi.mock('@/mirror', () => ({
  mirror: {
    weather: () =>
      Promise.resolve({ code: sky.code, tempC: 5, hourly: [], daily: [], windKph: 5, isDay: true }),
    reverseGeocode: () => Promise.resolve(null),
    searchPlace: () => Promise.resolve([])
  }
}));

const SF = {
  city: 'San Francisco',
  region: 'California',
  country: 'United States',
  countryCode: 'US',
  timezone: 'America/Los_Angeles',
  lat: 37.77,
  lon: -122.42
};
const LONDON: Place = {
  id: 'town:london',
  name: 'London',
  kind: 'street',
  city: 'London',
  region: 'England',
  country: 'United Kingdom',
  countryCode: 'GB',
  timezone: 'Europe/London',
  lat: 51.51,
  lon: -0.13
};
const HOTEL: Place = {
  ...LONDON,
  id: 'osm:node/9',
  name: 'The Quiet Hotel',
  kind: 'hotel',
  lat: 51.515,
  lon: -0.12
};
const START = Date.UTC(2026, 11, 28, 18, 0);
let card: PaySource;
let stops: (() => void)[] = [];
const booked: { cents: number; what: string }[] = [];

async function pass(ms: number): Promise<void> {
  clock.advance(ms);
  await runDueTasks(clock.now());
  settle(clock.now());
  await runDueTasks(clock.now());
}
const trip = (payer: Payer, need: 'none' | 'visa' = 'none') => {
  const out = flightsFor(SF, LONDON, clock.now() + DAY, clock.now())[0];
  const back = flightsFor(LONDON, SF, clock.now() + 4 * DAY, clock.now())[0];
  const done = book({
    to: LONDON,
    purpose: 'Signing the contract',
    out,
    outCabin: 'business',
    back,
    stay: { place: HOTEL, from: out.arriveAt + HOUR, nights: 3, nightCents: 24_000 },
    payer,
    entry: { need }
  });
  if (!done.ok) throw new Error(done.message);
  return done.journey.id;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  sky.code = 1;
  json.mockReset();
  booked.length = 0;
  player.set((s) => {
    s.me = { firstName: 'Alex', lastName: 'Rivera', home: { ...SF }, createdAt: START } as never;
  });
  outside.set((s) => void Object.assign(s, { home: null, place: null, spot: null, trip: null, visits: {} }));
  journeys.set((s) => void Object.assign(s, { items: [], permits: [], passport: null }));
  receipts.set((s) => void (s.items = []));
  const account = openAccount({
    institution: 'chase',
    name: 'Checking',
    kind: 'checking',
    balanceCents: 5_000_000
  } as never);
  card = { cardId: issueCard({ accountId: account.id, brand: 'visa' } as never).id };
  provide('hq', {
    firms: () => [],
    book: (entry: { cents: number; what: string }) => (booked.push(entry), true)
  } as never);
  stops = startOutside();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  vi.useRealTimers();
});

describe('a trip', () => {
  it('sells the same planes to whoever looks twice, and none to a neighbour town', () => {
    const at = clock.now() + DAY;
    expect(flightsFor(SF, LONDON, at, clock.now())).toEqual(flightsFor(SF, LONDON, at, clock.now()));
    expect(flightsFor(SF, { ...SF, city: 'Oakland', lat: 37.8, lon: -122.27 }, at, clock.now())).toEqual([]);
    const [first] = flightsFor(SF, LONDON, at, clock.now());
    expect((first.arriveAt - first.departAt) / HOUR).toBeGreaterThan(9);
    expect(charterFor(SF, LONDON, at, clock.now())!.fares.charter).toBeGreaterThan(first.fares.first!);
  });

  it('goes from the first tap to the way home', async () => {
    const id = trip({ kind: 'own', source: card });
    expect(money.get().txns.filter(({ ref }) => ref === 'outside:journey')).toHaveLength(2);
    const { out } = journeyOf(id)!;
    expect(setOffFor(id, 'out')).toMatchObject({ ok: false });
    await pass(leaveAt(out, currentPlace()) - clock.now());
    expect(notifications.get().items.some(({ title }) => title.startsWith('Time to go'))).toBe(true);
    expect(setOffFor(id, 'out')).toEqual({ ok: true });
    const way = currentTrip()!;
    // In the air at the hour the timetable says, whatever the phone did meanwhile.
    expect(positionAt(way, departure(out) + HOUR).leg.kind).toBe('flight');
    expect(here.get().timezone).toBeNull();
    await pass(way.arriveAt - clock.now() + MINUTE);
    expect(currentPlace().id).toBe(HOTEL.id);
    expect(here.get().timezone).toBe('Europe/London');
    expect(journeyOf(id)!.status).toBe('there');
    const back = journeyOf(id)!.back!;
    await pass(leaveAt(back, currentPlace()) - clock.now());
    expect(setOffFor(id, 'back')).toEqual({ ok: true });
    await pass(currentTrip()!.arriveAt - clock.now() + MINUTE);
    expect(currentPlace().kind).toBe('home');
    expect(here.get().timezone).toBeNull();
    expect(journeyOf(id)!.status).toBe('done');
  });

  it('ends at the border when the officer says no, and brings the player home', async () => {
    const id = trip({ kind: 'own', source: card });
    await pass(leaveAt(journeyOf(id)!.out, currentPlace()) - clock.now());
    setOffFor(id, 'out');
    const way = currentTrip()!;
    const desk = way.departAt + way.legs.find(({ label }) => label.startsWith('Passport'))!.from + MINUTE;
    await pass(desk - clock.now());
    const { place, situation } = placeOnTheWay(clock.now())!;
    expect(situation).toContain('Return ticket');
    const [refuse] = borderDeeds(place);
    expect(await refuse.run({ text: 'Came to work.' })).toContain('Came to work.');
    expect(borderDeeds(place)).toEqual([]);
    expect(currentTrip()).toMatchObject({ turnedBack: true, to: { kind: 'home' } });
    await pass(currentTrip()!.arriveAt - clock.now() + MINUTE);
    expect(currentPlace().kind).toBe('home');
    expect(here.get().timezone).toBeNull();
    expect(journeyOf(id)).toMatchObject({ status: 'done', back: { status: 'cancelled' } });
  });

  it('is in the books of the company that pays', () => {
    trip({ kind: 'firm', companyId: 'acme', name: 'Acme' });
    expect(booked).toHaveLength(2);
    expect(booked.every(({ cents }) => cents < 0)).toBe(true);
  });

  it('leaves without somebody who does not come, and takes them on the next plane', async () => {
    const id = trip({ kind: 'own', source: card });
    await pass(departure(journeyOf(id)!.out) - clock.now() + MINUTE);
    expect(journeyOf(id)!.out.status).toBe('missed');
    const [next] = planesFor(currentPlace(), LONDON, 0);
    expect(rebook(id, 'out', next, 'economy')).toEqual({ ok: true });
    expect(journeyOf(id)!.out.status).toBe('booked');
  });

  it('waits for the weather', async () => {
    sky.code = 95;
    const id = trip({ kind: 'own', source: card });
    const planned = journeyOf(id)!.out.departAt;
    await pass(planned - 4 * HOUR - clock.now());
    await vi.waitFor(() => expect(journeyOf(id)!.out.delayMs).toBeGreaterThan(0));
    expect(departure(journeyOf(id)!.out)).toBeGreaterThan(planned);
  });

  it('gives the seat back to somebody who turns round in the cab', async () => {
    const id = trip({ kind: 'own', source: card });
    await pass(leaveAt(journeyOf(id)!.out, currentPlace()) - clock.now());
    setOffFor(id, 'out');
    clock.advance(9 * MINUTE);
    goBack(card);
    settle(clock.now());
    expect(journeyOf(id)!.out.status).toBe('booked');
  });

  it('pays back what is owed, once', () => {
    const id = trip({ kind: 'own', source: card });
    expect(callOffTrip(id)).toMatchObject({ ok: true });
    expect(callOffTrip(id)).toMatchObject({ ok: false });
  });
});

describe('a border', () => {
  it('reads the table', () => {
    expect(readNeed('90')).toEqual({ need: 'none', days: 90 });
    expect(readNeed('visa required').need).toBe('visa');
    expect(readNeed(undefined).need).toBe('unknown');
    expect(procedureFor('eta', 'US')!.name).toBe('ESTA');
    expect(procedureFor('none', 'US')).toBeNull();
  });

  it('lets nobody on the plane without the visa, and asks an officer for it', async () => {
    const id = trip({ kind: 'own', source: card }, 'visa');
    expect(papers(journeyOf(id)!, 'out').ok).toBe(false);
    json.mockResolvedValue({ granted: false, reason: 'The purpose is not credible.' });
    expect(applyFor(id, 'A joke')).toMatchObject({ ok: true });
    expect(applyFor(id, 'Again')).toMatchObject({ ok: false });
    await pass(30 * DAY);
    await vi.waitFor(() => expect(journeys.get().permits[0].status).toBe('refused'));
  });

  it('stops somebody who is wanted at the passport desk', async () => {
    const seen = vi.fn();
    provide('justice', {
      wanted: () => 'did not come to court',
      seen,
      held: () => null,
      file: () => []
    } as never);
    const id = trip({ kind: 'own', source: card });
    await pass(leaveAt(journeyOf(id)!.out, currentPlace()) - clock.now());
    expect(setOffFor(id, 'out')).toEqual({ ok: true });
    await pass(currentTrip()!.arriveAt - clock.now() + MINUTE);
    expect(seen).toHaveBeenCalled();
    expect(currentPlace().kind).toBe('airport');
    provide('justice', { held: () => null, file: () => [] } as never);
  });
});
