import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { companies, saveCompany } from '@/world/company';
import { headlines } from '@/world/headlines';
import { money, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { powersOf } from '@/world/powers';
import {
  callOff,
  headOffice,
  movedTo,
  movesOf,
  officeKnown,
  offices,
  planMove,
  startMove,
  startOffices,
  usual
} from '.';
import type { GeoPlace } from '@/contracts/common';
import type { MovePlan } from '.';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
const AUSTIN = {
  city: 'Austin',
  region: 'Texas',
  country: 'United States',
  countryCode: 'US',
  timezone: 'America/Chicago',
  lat: 30.27,
  lon: -97.74
};
vi.mock('@/mirror', () => ({
  mirror: {
    searchPlace: async (query: string) => (/austin/i.test(query) ? [AUSTIN] : []),
    wikiSummary: async () => null
  }
}));

const SAID = {
  desk_now: 900,
  desk_there: 450,
  moving_one: 9000,
  weeks: 30,
  taxes: 'No state income tax.',
  law: 'Texas law for the lease.',
  papers: ['Register as a foreign entity with the Texas Secretary of State'],
  people: [],
  share: 0.5,
  welcome: { who: 'The mayor of Austin', says: 'Welcome.' },
  farewell: { who: 'The mayor of San Francisco', says: 'Shame.' },
  landlord: 'He keeps the deposit.',
  left: 'The cafe loses its best guests.'
};
let stops: (() => void)[] = [];
let openai: string;
const hq = { firms: [] as { id: string }[], booked: [] as number[], affected: [] as string[] };

beforeEach(() => {
  offices.set((s) => void Object.assign(s, { byId: {}, moves: [], drafts: {} }));
  headlines.set((s) => void (s.items = []));
  json.mockReset().mockResolvedValue(SAID);
  hq.firms = [];
  hq.booked = [];
  hq.affected = [];
  provide('hq', {
    firms: () => hq.firms,
    mind: (id: string) => id,
    staff: () => [],
    inside: () => null,
    book: ({ cents }: { cents: number }) => (hq.booked.push(cents), true),
    affect: (_: string, { on }: { on: string }) => void hq.affected.push(on)
  } as never);
  openai = orgActor(findOrg('openai.com')!).id;
  stops = startOffices();
});
afterEach(() => stops.forEach((stop) => stop()));

const plan = (to: GeoPlace = AUSTIN): Promise<MovePlan> => planMove(openai, to, 'move', { why: 'Rent' });

describe('where an organisation sits', () => {
  it('is the truth until somebody moves, and the truth stays with it after that', async () => {
    expect(officeKnown(openai)?.place.city).toBe('San Francisco');
    expect(movedTo(openai)).toBeUndefined();
    const done = startMove({
      companyId: openai,
      kind: 'move',
      plan: await plan(),
      why: 'Rent',
      by: 'themselves'
    });
    expect(done.ok).toBe(true);
    // Decided is not moved.
    expect(officeKnown(openai)?.place.city).toBe('San Francisco');
    expect(headlines.get().items[0].title).toContain('Austin');
    clock.advance(usual({ weeks: 30 }));
    await runDueTasks(clock.now());
    expect((await headOffice(openai))?.place.city).toBe('Austin');
    expect((await headOffice(openai))?.real?.place.city).toBe('San Francisco');
    expect(movedTo(openai)).toBe('Austin, Texas');
    // Nobody pays for a company the player does not run.
    expect(hq.booked).toEqual([]);
  });

  it('is offered to an organisation only on rare days, and never twice in a row', async () => {
    const actor = orgActor(findOrg('openai.com')!);
    const start = clock.now();
    let days = 0;
    for (let i = 0; i < 100; i++) {
      vi.spyOn(clock, 'now').mockReturnValue(start + i * 3 * DAY);
      if (powersOf(actor, 'alone').some(({ id }) => id === 'move_head_office')) days++;
    }
    vi.restoreAllMocks();
    expect(days).toBeGreaterThan(0);
    expect(days).toBeLessThan(15);
    startMove({ companyId: openai, kind: 'move', plan: await plan(), why: 'Rent', by: 'themselves' });
    expect(powersOf(actor, 'alone').some(({ id }) => id === 'move_head_office')).toBe(false);
  });

  it('costs the company that the player runs, and gives part of it back when it is called off', async () => {
    hq.firms = [{ id: openai }];
    const done = startMove({
      companyId: openai,
      kind: 'move',
      plan: await plan(),
      why: 'Rent',
      by: 'player'
    });
    if (!done.ok) throw new Error(done.message);
    expect(hq.booked[0]).toBe(-done.move.totalCents);
    expect(
      startMove({ companyId: openai, kind: 'move', plan: await plan(), why: 'Again', by: 'player' }).ok
    ).toBe(false);
    expect(callOff(done.move.id).ok).toBe(true);
    expect(callOff(done.move.id).ok).toBe(false);
    expect(hq.booked[1]).toBeGreaterThan(0);
    clock.advance(400 * DAY);
    await runDueTasks(clock.now());
    expect(officeKnown(openai)?.place.city).toBe('San Francisco');
  });

  it('changes the address of the own company, paid from its account', async () => {
    saveCompany({
      id: 'mine',
      name: 'Tide',
      legalName: 'Tide LLC',
      type: 'LLC',
      state: 'Delaware',
      status: 'active',
      sector: 'AI',
      description: '',
      address: '1 Hope Road, Kingston',
      filedAt: 1,
      incorporatedAt: 1,
      sharesAuthorized: 1,
      holders: []
    } as never);
    const nothing = await planMove('mine', AUSTIN, 'move');
    expect(startMove({ companyId: 'mine', kind: 'move', plan: nothing, why: '', by: 'player' }).ok).toBe(
      false
    );
    openAccount({
      institution: 'chase',
      name: 'Business',
      kind: 'checking',
      owner: 'business',
      balanceCents: 90_000_000
    } as never);
    expect(startMove({ companyId: 'mine', kind: 'move', plan: nothing, why: '', by: 'player' }).ok).toBe(
      true
    );
    expect(money.get().txns.some(({ ref }) => ref === 'offices:move')).toBe(true);
    clock.advance(400 * DAY);
    await runDueTasks(clock.now());
    expect(companies.get().items.mine.address).toContain('Austin');
    expect(movesOf('mine')[0].status).toBe('done');
  });
});
