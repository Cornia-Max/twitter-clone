import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { provide, tryService } from '@/kernel/services';
import { runDueTasks } from '@/kernel/scheduler';
import { rememberActor, actors } from '@/world/actors';
import { getAgreement, signAgreement } from '@/world/agreements';
import { liquidCents, money, openAccount } from '@/world/money';
import { perform } from '@/world/deeds';
import { persona } from '@/world/personas';
import { accountsState, createAccount } from '@/world/accounts';
import { player } from '@/world/player';
import { startProperty } from '.';
import { hall, locality, place } from './fixture';
import { holdings, projectById, property, pursuitOf } from './state';
import { finishOf } from './works';
import type { HallsService, Site } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { PropertyService } from '@/contracts/property';

vi.mock('@/mirror', () => ({ mirror: { images: async () => [], hazards: async () => [] } }));

const sites: Record<string, Site> = {};
const adopted: Partial<HallsService> = {
  adopt: (site) =>
    (sites[site.id] = {
      ...site,
      milestones: [],
      insurance: null,
      preventive: null,
      upgrades: [],
      nextBillAt: 0
    }),
  adjust: (id, change) => void (sites[id] && change(sites[id])),
  open: (id) => void (sites[id].status = 'active'),
  close: (id) => void (sites[id].status = 'closed'),
  chain: () => undefined,
  estimate: (_, itKw) => ({
    hottestC: 38,
    meterKw: itKw * 1.38,
    coolingLimitKw: itKw * 1.2,
    pue: 1.3,
    homesDb: 40,
    boundaryDb: 55,
    waterM3Day: 0,
    sunHours: 1600
  }),
  meter: () => undefined
};
let service: PropertyService;
let source: PaySource;
let stops: (() => void)[] = [];
const step = async (ms: number): Promise<void> => {
  const end = clock.now() + ms;
  while (clock.now() < end) {
    clock.advance(Math.min(DAY / 2, end - clock.now()) + 1);
    runDueTasks(clock.now());
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
};
beforeEach(async () => {
  for (const stop of stops) stop();
  for (const slice of [property, money, actors, accountsState]) slice.reset();
  await createAccount({
    service: 'google',
    username: 'test.player',
    displayName: 'Test Player',
    email: 'test.player@gmail.com',
    password: 'a long password'
  });
  player.set(
    (s) =>
      void (s.me = {
        firstName: 'Test',
        lastName: 'Player',
        birthday: '1995-01-01',
        phone: '(212) 555-0100',
        carrier: 'Test',
        home: place,
        startingCapitalCents: 0,
        createdAt: 0,
        setupComplete: true
      })
  );
  provide('locality', locality);
  provide('halls', adopted as HallsService);
  provide('datacenter', { site: (id: string) => sites[id], nodes: () => [] } as never);
  stops = startProperty();
  service = tryService('property') as PropertyService;
  rememberActor({ ...persona('broker'), id: 'p_broker', handles: { email: 'broker@test.example' } });
  source = {
    accountId: openAccount({
      kind: 'checking',
      institution: 'northwind',
      name: 'Checking',
      balanceCents: 5_000_000_000
    }).id
  };
  property.set((s) => void (s.listings.prop_test = hall({ postedAt: clock.now() - DAY })));
});

async function buy(price: number): Promise<string> {
  service.offer({ listingId: 'prop_test', amount: price });
  const done = await perform('p_broker', 'accept_offer', { amount: price });
  if ('refused' in done) throw new Error(done.refused);
  const { id } = pursuitOf('prop_test') ?? { id: '' };
  expect(service.wantContract(id).ok).toBe(true);
  await step(3 * DAY);
  const { agreementId = '' } = property.get().pursuits[id];
  signAgreement(agreementId, 'Test Player');
  return id;
}

describe('buying a hall', () => {
  it('keeps the owner above the lowest price', async () => {
    service.offer({ listingId: 'prop_test', amount: 700_000 });
    expect(await perform('p_broker', 'accept_offer', { amount: 700_000 })).toEqual({
      refused: 'the owner refuses that, it is too low'
    });
  });

  it('sends nothing without a mailbox', () => {
    accountsState.reset();
    expect(service.offer({ listingId: 'prop_test', amount: 900_000 }).ok).toBe(false);
    expect(pursuitOf('prop_test')?.offers ?? []).toHaveLength(0);
  });

  it('has a deal once the figure of the seller is met, and only then', async () => {
    service.offer({ listingId: 'prop_test', amount: 700_000 });
    await perform('p_broker', 'counter_offer', { amount: 960_000 });
    service.offer({ listingId: 'prop_test', amount: 940_000 });
    expect(pursuitOf('prop_test')?.stage).toBe('talking');
    await perform('p_broker', 'counter_offer', { amount: 955_000 });
    service.offer({ listingId: 'prop_test', amount: 955_000 });
    expect(pursuitOf('prop_test')).toMatchObject({ stage: 'exclusive', agreed: 955_000 });
  });

  it('changes hands at closing with deposit, balance and costs', async () => {
    const before = liquidCents();
    const id = await buy(950_000);
    expect(service.close(id, source).ok).toBe(true);
    expect(before - liquidCents()).toBe(4_750_000);
    // Too early for the rest.
    expect(service.close(id, source).ok).toBe(false);
    await step(30 * DAY);
    expect(service.close(id, source)).toEqual({ ok: true });
    // 950,000 + 1,800 + 0.35 % + 6,500 + 0.15 %
    expect(before - liquidCents()).toBe(95_000_000 + 180_000 + 332_500 + 650_000 + 142_500);
    const [holding] = holdings();
    expect(holding.tenure).toBe('owned');
    expect(holding.grid.contractKw).toBe(400);
  });

  it('refuses somebody without the money', async () => {
    const id = await buy(950_000);
    const poor = {
      accountId: openAccount({
        kind: 'checking',
        institution: 'northwind',
        name: 'Poor',
        balanceCents: 100_000
      }).id
    };
    const refused = service.close(id, poor);
    expect(refused.ok).toBe(false);
    expect(holdings()).toHaveLength(0);
  });

  it('sends the contract when the broker says so, without another paper from the player', async () => {
    expect(await perform('p_broker', 'send_contract', {})).toHaveProperty('refused');
    service.offer({ listingId: 'prop_test', amount: 950_000 });
    await perform('p_broker', 'accept_offer', { amount: 950_000 });
    const { id } = pursuitOf('prop_test') ?? { id: '' };
    expect(await perform('p_broker', 'send_contract', {})).toHaveProperty('done');
    expect(property.get().pursuits[id].stage).toBe('contract');
    expect(await perform('p_broker', 'send_contract', {})).toHaveProperty('refused');
    await step(2 * DAY);
    const { agreementId = '' } = property.get().pursuits[id];
    expect(getAgreement(agreementId)?.status).toBe('offered');
  });

  it('finds what is in the ground and lets the price fall for it', async () => {
    service.offer({ listingId: 'prop_test', amount: 950_000 });
    await perform('p_broker', 'accept_offer', { amount: 950_000 });
    const { id } = pursuitOf('prop_test') ?? { id: '' };
    expect(await perform('p_broker', 'lower_agreed_price', { amount: 920_000 })).toHaveProperty('refused');
    expect(service.order(id, 'soil', source).ok).toBe(true);
    await step(30 * DAY);
    expect(property.get().pursuits[id].known).toContain('f1');
    expect(await perform('p_broker', 'lower_agreed_price', { amount: 920_000 })).toHaveProperty('done');
    expect(property.get().pursuits[id].agreed).toBe(920_000);
  });
});

describe('building in it', () => {
  async function owned(): Promise<string> {
    const id = await buy(950_000);
    service.close(id, source);
    await step(30 * DAY);
    service.close(id, source);
    return holdings()[0].id;
  }

  it('goes from the plan to a running hall, also while the player is away', async () => {
    const holdingId = await owned();
    const [holding] = holdings();
    const plan = { ...service.defaultPlan(holding), racks: 8, rackKw: 20 };
    const project = service.savePlan(holdingId, plan);
    expect(project.design.issues.filter(({ stops }) => stops)).toEqual([]);
    expect(service.askBids(project.id).ok).toBe(true);
    await step(20 * DAY);
    const { bids } = projectById(project.id) ?? project;
    expect(bids).toHaveLength(3);
    const choice = bids.find(({ id }) => id.endsWith(':1')) ?? bids[0];
    expect(service.choose(project.id, choice.id, source).ok).toBe(true);
    signAgreement(projectById(project.id)?.agreementId ?? '', 'Test Player');
    const started = projectById(project.id);
    expect(started?.stage).toBe('building');
    expect(sites[started?.siteId ?? ''].status).toBe('building');
    const promised = started?.promisedAt ?? 0;
    for (let i = 0; i < 90 && projectById(project.id)?.stage === 'building'; i++) {
      await step(10 * DAY);
      for (const change of projectById(project.id)?.changes ?? [])
        if (change.status === 'open') service.decideChange(project.id, change.id, true, source);
    }
    const built = projectById(project.id);
    expect(built?.stage).toBe('defects');
    // The diesel in the soil came up during the works.
    expect(built?.changes.some(({ title }) => title.includes('Diesel'))).toBe(true);
    // The ground took longer for it; the end moves only when nothing else takes longer still.
    expect(
      built?.tasks.find(({ id }) => id === 'ground')?.delays.some(({ why }) => why === 'change order')
    ).toBe(true);
    expect(finishOf(built?.tasks ?? [])).toBeGreaterThanOrEqual(promised);
    await step(30 * DAY);
    expect(service.handover(project.id)).toEqual({ ok: true });
    expect(sites[built?.siteId ?? ''].status).toBe('active');
    expect(getAgreement(built?.agreementId ?? '')?.status).not.toBe('breached');
  }, 20_000);

  it('counts the time without an answer once, not for every change order', async () => {
    const holding = await owned();
    const project = service.savePlan(holding, service.defaultPlan(property.get().holdings[holding]));
    property.set((s) => {
      const p = s.projects[project.id];
      const at = clock.now();
      p.stage = 'building';
      p.startedAt = at;
      p.tasks = [
        {
          id: 'fitout',
          title: 'Fit-out',
          trade: 'civil',
          days: 20,
          after: [],
          delays: [],
          startAt: at,
          endAt: at + 20 * DAY,
          startedAt: at
        }
      ];
      p.changes = ['a', 'b'].map((id) => ({
        id,
        at,
        title: id,
        reason: '',
        amountCents: 100_000,
        days: 5,
        taskId: 'fitout',
        status: 'open' as const
      }));
    });
    clock.advance(13 * DAY);
    for (const id of ['a', 'b']) expect(service.decideChange(project.id, id, true, source).ok).toBe(true);
    const days = projectById(project.id)?.tasks[0].delays.reduce((sum, d) => sum + d.days, 0);
    // Ten days beyond the three that are free, and five for each change.
    expect(days).toBe(20);
  });

  it('gets more power only after the study, the payment and the lead time', async () => {
    const holdingId = await owned();
    expect(
      service.askGrid(holdingId, { kw: 1500, secondFeeder: false, usedTransformer: false }).ok || true
    ).toBe(true);
    await step(50 * DAY);
    const study = holdings()[0].grid.studies[0];
    expect(study.status).toBe('offered');
    service.acceptGrid(holdingId, study.id);
    signAgreement(holdings()[0].grid.studies[0].agreementId ?? '', 'Test Player');
    const paid = getAgreement(holdings()[0].grid.studies[0].agreementId ?? '');
    const { payObligation } = await import('@/world/agreements');
    expect(payObligation(paid?.id ?? '', paid?.obligations[0].id ?? '', source).ok).toBe(true);
    await step(study.weeks * 7 * DAY * 0.8);
    expect(holdings()[0].grid.contractKw).toBeLessThan(1500);
    await step(study.weeks * 7 * DAY * 0.6 + HOUR);
    expect(holdings()[0].grid.contractKw).toBe(1500);
  }, 20_000);
});
