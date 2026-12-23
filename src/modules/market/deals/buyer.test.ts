import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { mirror } from '@/mirror';
import { signAgreement } from '@/world/agreements';
import { belongingTo, holdingOf, holdings, setHolding } from '@/world/holdings';
import { roleIn } from '@/world/inname';
import { liquidCents, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { player } from '@/world/player';
import { seats } from '@/world/seats';
import { startMarket } from '../engine';
import { newYorkTime } from '../engine/calendar';
import { showFunds } from './powers';
import { situationOf } from './situation';
import { deals, getPursuit, startPursuit } from './state';
import { agree, askForContract, openTalks, payPrice } from './steps';
import type { HqService } from '@/contracts/hq';
import type { Id } from '@/contracts/common';

const M = 100_000_000; // a million dollars in cents
const org = (domain: string): Id => orgActor(findOrg(domain)!).id;
let now: number;
let books: number;
let verdict: { decision: string; statement: string; condition: null };
const asked: string[] = [];

async function pass(days: number): Promise<void> {
  for (let i = 0; i < days; i++) {
    now += DAY;
    for (let round = 0; round < 8; round++) {
      runDueTasks(now);
      await new Promise((done) => setTimeout(done, 0));
    }
  }
}
const chair = (): void => {
  const companyId = org('anthropic.com');
  seats.set(
    (s) =>
      void (s.byId[companyId] = {
        companyId,
        name: 'Anthropic',
        domain: 'anthropic.com',
        title: 'Chief Executive Officer',
        since: now,
        status: 'active',
        salaryCents: M,
        grant: 0,
        vested: 0,
        board: [],
        goals: ['Keep the staff'],
        minutes: [],
        notes: [],
        decisions: [],
        calendar: []
      } as never)
  );
  setHolding({
    companyId,
    name: 'Anthropic',
    domain: 'anthropic.com',
    share: 0,
    costCents: 0,
    since: now,
    control: true,
    seat: { title: 'Chief Executive Officer', since: now }
  });
};

beforeEach(() => {
  for (const s of [holdings, seats, deals]) s.reset();
  asked.length = 0;
  now = newYorkTime(2026, 12, 22, 11 * 60);
  vi.spyOn(clock, 'now').mockImplementation(() => now);
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      home: { country: 'Jamaica', countryCode: 'JM', timezone: 'America/Jamaica' },
      setupComplete: true
    } as never;
  });
  openAccount({ kind: 'checking', institution: 'chase', name: 'Checking', balanceCents: M });
  books = 4000 * M;
  provide('hq', {
    cash: () => books,
    facts: () => '',
    book: ({ cents }: { cents: number }) => {
      if (books + cents < 0) return false;
      books += cents;
      return true;
    },
    affect: () => undefined
  } as unknown as HqService);
  verdict = { decision: 'approve', statement: 'Fine.', condition: null };
  vi.spyOn(brain, 'json').mockImplementation(async ({ task, prompt }) => {
    if (task === 'market.approval') {
      asked.push(String(prompt));
      return verdict as never;
    }
    if (task === 'market.value')
      return {
        valuationUsd: 50e6,
        basis: 'last round',
        controller: 'the founders',
        stance: 'open'
      } as never;
    if (task === 'market.diligence') return { findings: [] } as never;
    throw new BrainError('no_key', task);
  });
  for (const call of ['webSearch', 'quotes', 'tickers'] as const)
    vi.spyOn(mirror, call).mockResolvedValue([]);
  for (const call of ['wikiSummary', 'priceHistory', 'listedCompany'] as const)
    vi.spyOn(mirror, call).mockResolvedValue(null);
  startMarket();
  chair();
});
afterEach(() => {
  vi.restoreAllMocks();
  bus.clear();
});

async function buy(cents: number): Promise<Id> {
  const p = startPursuit({ companyId: org('cohere.com'), share: 1, buyerId: org('anthropic.com') });
  openTalks(p.id, 'Talks');
  await pass(1);
  showFunds(p.id);
  agree(p.id, cents);
  await pass(1);
  signAgreement(getPursuit(p.id)!.letterId!, 'Alex Rivera');
  await pass(30);
  askForContract(p.id);
  await pass(2);
  signAgreement(getPursuit(p.id)!.contractId!, 'Alex Rivera');
  return p.id;
}
const settle = async (id: Id): Promise<void> => {
  for (let i = 0; i < 90 && getPursuit(id)!.stage === 'approvals'; i++) await pass(1);
};

describe('a company buys another one', () => {
  it('pays from its own books, and what it bought stands under it', async () => {
    const mine = liquidCents();
    const id = await buy(60 * M);
    const p = getPursuit(id)!;
    expect(situationOf(p)).toContain('Alex Rivera for Anthropic wants to buy');
    expect(p.approvals[0]).toMatchObject({ kind: 'own', body: 'Board of Anthropic' });
    await settle(id);
    expect(payPrice(id, '')).toMatchObject({ ok: true });
    expect(books).toBe(3940 * M);
    expect(liquidCents()).toBe(mine);
    expect(holdingOf(org('cohere.com'))).toMatchObject({
      share: 0,
      control: true,
      parent: { name: 'Anthropic', share: 1 }
    });
    expect(roleIn(org('cohere.com'))).toMatchObject({ parent: 'Anthropic', seated: false });
    expect(belongingTo(org('anthropic.com'))).toHaveLength(1);
  });

  it('ends when the own board says no, and nothing is paid', async () => {
    verdict = { decision: 'reject', statement: 'Too dear.', condition: null };
    const id = await buy(60 * M);
    await settle(id);
    expect(getPursuit(id)!.ended?.reason).toMatch(/Too dear/);
    expect(books).toBe(4000 * M);
    expect(holdingOf(org('cohere.com'))).toBeUndefined();
  });

  it('goes with the chair, and comes back with it on the same day', async () => {
    const id = await buy(60 * M);
    await settle(id);
    payPrice(id, '');
    const seat = holdingOf(org('anthropic.com'))!;
    setHolding({ ...seat, share: 0, control: false });
    expect(holdingOf(org('cohere.com'))).toBeUndefined();
    chair();
    expect(roleIn(org('cohere.com'))).toMatchObject({ parent: 'Anthropic' });
  });

  it('stops buying for a company the player does not run any more', async () => {
    const p = startPursuit({ companyId: org('cohere.com'), share: 1, buyerId: org('anthropic.com') });
    openTalks(p.id, 'Talks');
    setHolding({ ...holdingOf(org('anthropic.com'))!, share: 0, control: false });
    expect(getPursuit(p.id)!.ended?.reason).toContain('no longer runs Anthropic');
  });
});
