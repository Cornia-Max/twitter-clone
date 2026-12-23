import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { pendingTasks, runDueTasks } from '@/kernel/scheduler';
import { actors, getActor } from '@/world/actors';
import { agreements, getAgreement, signAgreement } from '@/world/agreements';
import { controls, holdings, setHolding } from '@/world/holdings';
import { journal, secretsOf } from '@/world/journal';
import { money, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { perform } from '@/world/deeds';
import { isoThere } from '@/world/governments/seats';
import { getPlayer, player } from '@/world/player';
import { grantPowers, NOT_DONE } from '@/world/powers';
import { affect, book, cashOf, groupLine, groupOf, levelsNow, setPlatform } from './books';
import { acceptBid, merge, putUpForSale, windDown, spinOff } from './exit';
import { isTooClose, settleFacts } from './opening';
import { dividendPreview, payIn, payOut } from './money';
import { allHands, approve, giveOrder, titleOf, workAbilities } from './talk';
import { changePolicy, decide, fillQueue, getAccount, lookInside } from './trust';
import { activePeople, edit, getFirm, getThread, hq, runs, staff, talks, trust } from './state';
import { HOSTS, startHq } from './index';
import { ordersInTheRoom } from './office';
import { letGo } from './crew';
import type { BusinessFacts } from '@/contracts/holdings';
import type { MoneyAccount } from '@/contracts/money';

const brain = vi.hoisted(() => ({
  key: true,
  calls: [] as { task: string; prompt: string }[],
  answers: {} as Record<string, (prompt: string) => unknown>
}));
vi.mock('@/brain', () => {
  class BrainError extends Error {
    constructor(readonly problem: string) {
      super(problem);
    }
  }
  return {
    BrainError,
    brainAvailable: () => brain.key,
    usage: { get: () => ({ days: {} }) },
    brain: {
      research: async () => null,
      json: async ({ task, prompt }: { task: string; prompt: string }) => {
        if (!brain.key) throw new BrainError('no_key');
        brain.calls.push({ task, prompt });
        const answer = brain.answers[task]?.(prompt);
        if (!answer) throw new BrainError('bad_output');
        return answer;
      }
    }
  };
});
vi.mock('@/mirror', () => ({
  mirror: {
    wikiSummary: async () => null,
    webSearch: async () => [{ title: 'About', url: 'https://example.org/a', snippet: 'has 200 employees' }],
    news: async () => []
  }
}));

const facts = {
  description: 'A company.',
  tagline: 'Makes things',
  sector: 'AI',
  founded: '2023',
  offices: ['Hangzhou'],
  investors: [],
  products: [{ name: 'Chat', what: 'a chat' }],
  unit: 'monthly users',
  numbers: [
    { of: 'customers', value: 5_000_000, kind: 'estimate', basis: 'x', source: null },
    { of: 'revenue', value: 10_000_000, kind: 'public', basis: 'x', source: null },
    { of: 'costs', value: 9_000_000, kind: 'estimate', basis: 'x', source: null },
    { of: 'staff', value: 200, kind: 'public', basis: 'x', source: 1 },
    { of: 'cash', value: 50_000_000, kind: 'estimate', basis: 'x', source: null },
    { of: 'growthPercent', value: 2, kind: 'estimate', basis: 'x', source: null }
  ],
  servingPercent: 30,
  others: [],
  departments: [
    { name: 'Finance', count: 20 },
    { name: 'Trust & Safety', count: 30 },
    { name: 'Marketing', count: 50 }
  ],
  platform: 'ai_model',
  rules: '1. Be decent.',
  tool: 'Deck',
  accent: '#4d6bfe',
  people: ['Real Founder']
};
const someone = (name: string, title: string, department: string, boss: number | null) => ({
  name,
  title,
  department,
  boss,
  picture: 'woman',
  age: 40,
  city: 'Hangzhou',
  sinceYear: 2024,
  salaryUsd: 120_000,
  skills: ['work'],
  voice: 'short',
  stance: 'wary',
  secret: null,
  mood: 0.5,
  temper: 0.3,
  techSavvy: 0.7,
  firstMove: null
});
const aCase = (name: string, nature: string) => ({
  again: null,
  name,
  handle: name.toLowerCase(),
  country: 'PT',
  about: 'a student',
  plan: 'free',
  memberDays: 40,
  via: 'user report',
  subject: 'A report',
  nature,
  summary: 'Somebody tried something.',
  lines: [{ from: 'user', text: 'what was really written' }],
  note: 'Hm.',
  truth: 'nothing',
  hoursAgo: 3
});

const DEEP = 'org:deepseek.com';
let stops: (() => void)[] = [];
let account: MoneyAccount;

const flush = async (ms = 0): Promise<void> => {
  if (ms) vi.setSystemTime(Date.now() + ms);
  for (let i = 0; i < 10; i++) {
    runDueTasks(clock.now());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const own = (companyId: string, name: string, share = 1): void =>
  setHolding({
    companyId,
    name,
    domain: name.toLowerCase().replace(/\W/g, '') + '.com',
    share,
    costCents: 1_000_00,
    since: clock.now(),
    control: share > 0.5
  });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T18:00:00Z') });
  clock.resetOffset();
  hq.reset();
  staff.reset();
  talks.reset();
  trust.reset();
  money.reset();
  journal.reset();
  actors.reset();
  agreements.reset();
  Object.assign(brain, {
    key: true,
    calls: [],
    answers: {
      'hq.facts': () => facts,
      'hq.staff': () => ({
        people: [
          someone('Lin Qiao', 'Managing director', 'Marketing', null),
          someone('Real Founder', 'CTO', 'Marketing', 1),
          someone('Bao Tian', 'Head of Finance', 'Finance', 1),
          someone('Mei Sun', 'Trust & Safety lead', 'Trust & Safety', 1)
        ]
      })
    }
  });
  player.set((s) => void Object.assign(s, { profile: null }));
  orgActor(findOrg('deepseek.com')!);
  account = openAccount({
    kind: 'checking',
    institution: 'Chase',
    name: 'Checking',
    balanceCents: 1_000_000_00
  });
  stops = startHq();
  own(DEEP, 'DeepSeek');
  await flush(5000);
  // On a busy machine the parts of the console take longer to load than ten rounds.
  for (let i = 0; i < 50 && getFirm(DEEP)?.stage !== 'ready'; i++) await flush();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  vi.useRealTimers();
});

describe('getting the keys', () => {
  it('opens a console with facts, estimates marked, and invented people only', () => {
    const firm = getFirm(DEEP)!;
    expect(firm.stage).toBe('ready');
    expect(HOSTS).toContain('admin.deepseek.com');
    const kind = (label: string) => firm.figures.find((f) => f.label === label)?.kind;
    expect(kind('Staff')).toBe('public');
    // Said to be public, but without a source nobody can look it up.
    expect(kind('Revenue per month')).toBe('estimate');
    const names = activePeople(firm).map(({ id }) => getActor(id)?.name);
    expect(names).toEqual(['Lin Qiao', 'Bao Tian', 'Mei Sun']);
    expect(levelsNow(firm)?.headcount).toBe(200);
  });

  it('does not start broke when nobody could name a number', () => {
    const settled = settleFacts(
      getFirm(DEEP)!,
      { ...facts, numbers: [], servingPercent: 0 } as unknown as Parameters<typeof settleFacts>[1],
      [],
      clock.now()
    );
    // Twenty, thirty and fifty people in three departments.
    expect(settled.business!.headcount).toBe(100);
    expect(settled.business!.cashCents).toBeGreaterThan(settled.business!.payrollCents * 11);
    expect(settled.figures!.find(({ label }) => label === 'Cash')?.kind ?? 'estimate').toBe('estimate');
  });

  it('puts the books right of a company that was opened without money', async () => {
    edit(DEEP, (f) => {
      f.business = { ...f.business!, at: clock.now(), headcount: 10, cashCents: 0, revenueCents: 0 };
      f.figures = f.figures.map((one) => (one.label === 'Cash' ? { ...one, value: '$0.00' } : one));
      f.brokeSince = clock.now();
    });
    affect(DEEP, { on: 'mood', by: -0.2, rampDays: 5, why: 'Pay did not arrive' });
    stops.forEach((stop) => stop());
    stops = startHq();
    await flush(6000);
    const firm = getFirm(DEEP)!;
    expect(firm.business!.headcount).toBe(200);
    expect(cashOf(firm)! / 100).toBeGreaterThan(40_000_000);
    expect(firm.brokeSince).toBeUndefined();
    expect(firm.effects.map(({ why }) => why)).not.toContain('Pay did not arrive');
    expect(firm.departments.reduce((sum, { count }) => sum + count, 0)).toBeGreaterThan(150);
    // Once is enough.
    const asked = brain.calls.length;
    stops.forEach((stop) => stop());
    stops = startHq();
    await flush(6000);
    expect(brain.calls.slice(asked).filter(({ task }) => task === 'hq.facts')).toEqual([]);
  });

  it('waits for Claude and opens later', async () => {
    brain.key = false;
    own('org:x-start', 'Late');
    await flush(5000);
    expect(getFirm('org:x-start')?.stage).toBe('opening');
    brain.key = true;
    await flush(HOUR);
    expect(getFirm('org:x-start')?.stage).toBe('ready');
  });

  it('recognises names that are too close to a real one', () => {
    expect(isTooClose('Real J. Founder', ['Real Founder'])).toBe(true);
    expect(isTooClose('Reala Fender', ['Real Founder'])).toBe(false);
  });

  it('ends every right with the control', () => {
    const [person] = activePeople(getFirm(DEEP)!);
    setHolding({ companyId: DEEP, name: 'DeepSeek', share: 0.3, costCents: 1, since: 1, control: false });
    expect(controls(DEEP)).toBe(false);
    expect(runs(DEEP)).toBe(false);
    expect(getFirm(DEEP)?.endedAt).toBeTruthy();
    expect(giveOrder(DEEP, 'Close the office')).toBeNull();
    expect(letGo(DEEP, person.id, 'no reason', true)).toBe(false);
    expect(payOut(DEEP, 100_00).ok).toBe(false);
    expect(payIn(DEEP, { accountId: account.id }, 100_00).ok).toBe(false);
  });
});

const balance = (): number => money.get().accounts[account.id].balanceCents;

describe('money', () => {
  it('goes in and out without being made or lost', () => {
    const before = balance() + cashOf(getFirm(DEEP)!)!;
    vi.setSystemTime(Date.now() + 1);
    expect(payIn(DEEP, { accountId: account.id }, 5_000_00).ok).toBe(true);
    vi.setSystemTime(Date.now() + 1);
    expect(payOut(DEEP, 2_000_00).ok).toBe(true);
    expect(Math.abs(balance() + cashOf(getFirm(DEEP)!)! - before)).toBeLessThan(200);
  });

  it('pays dividends by the part one owns', () => {
    setHolding({
      companyId: DEEP,
      name: 'DeepSeek',
      domain: 'deepseek.com',
      share: 0.6,
      costCents: 1,
      since: 1,
      control: true
    });
    expect(dividendPreview(getFirm(DEEP)!, 1000_00)).toMatchObject({ mine: 600_00, others: 400_00 });
    const before = balance();
    payOut(DEEP, 1000_00);
    expect(balance() - before).toBe(600_00);
  });

  it('refuses what is not there', () => {
    const cash = cashOf(getFirm(DEEP)!)!;
    expect(payOut(DEEP, cash + 1_000_000).ok).toBe(false);
    expect(book(DEEP, { cents: -cash * 2, what: 'x', kind: 'other' })).toBe(false);
    expect(payIn(DEEP, { accountId: account.id }, balance() * 2).ok).toBe(false);
  });

  it('is all there after a merger', async () => {
    own('org:other.com', 'Other');
    await flush(5000);
    const [a, b] = [getFirm(DEEP)!, getFirm('org:other.com')!];
    const total = cashOf(a)! + cashOf(b)!;
    const people = activePeople(a).length + activePeople(b).length;
    expect(merge('org:other.com', DEEP)).toEqual({ ok: true });
    expect(Math.abs(cashOf(getFirm(DEEP)!)! - total)).toBeLessThan(5);
    expect(levelsNow(getFirm(DEEP)!)?.headcount).toBeCloseTo(400);
    expect(activePeople(getFirm(DEEP)!)).toHaveLength(people);
    expect(runs('org:other.com')).toBe(false);
    expect(controls('org:other.com')).toBe(false);
  });

  it('is all there after a part became its own company', async () => {
    brain.answers['hq.spinoff'] = () => ({
      possible: true,
      why: '',
      name: 'Side Thing',
      domain: 'sidething.com',
      description: 'A side thing.',
      percentOfRevenue: 10,
      percentOfStaff: 5,
      percentOfCash: 20
    });
    const before = cashOf(getFirm(DEEP)!)!;
    const result = await spinOff(DEEP, 'The side thing');
    if (!result.ok) throw new Error(result.message);
    await flush(5000);
    const child = getFirm(result.id)!;
    expect(child.business!.headcount).toBe(10);
    expect(child.business!.cashCents).toBe(getFirm(DEEP)!.ledger.at(-1)!.cents * -1);
    expect(child.business!.cashCents / before).toBeCloseTo(0.2, 2);
  });

  it('is haggled over: a buyer talks, raises the offer, and the old contract is gone', async () => {
    brain.answers['hq.buyers'] = () => ({
      buyers: [{ id: 'invented', name: 'Ada Books', who: 'a rival', offerUsd: 60_000_000, words: 'Nice.' }],
      banker: 'One is serious.',
      leak: false
    });
    putUpForSale(DEEP);
    await flush(7 * DAY);
    const bid = () => getFirm(DEEP)!.bids[0];
    expect(getActor(bid().actorId!)?.handles.email).toContain('ada.books');
    const old = acceptBid(DEEP, bid().id)!;
    expect(await perform(bid().actorId!, 'change_offer', { amount: 80_000_000 })).toBeTruthy();
    expect(bid()).toMatchObject({ cents: 80_000_000_00, status: 'open' });
    expect(getAgreement(old.id)?.status).toBe('withdrawn');
    expect(acceptBid(DEEP, bid().id)!.valueCents).toBe(80_000_000_00);
  });

  it('comes with the sale, once, and ends the access', async () => {
    edit(
      DEEP,
      (f) =>
        void f.bids.push({
          id: 'bid',
          name: 'Buyer',
          cents: 7_000_000_00,
          words: '',
          at: clock.now(),
          until: clock.now() + 10 * DAY,
          status: 'open'
        })
    );
    const agreement = acceptBid(DEEP, 'bid')!;
    signAgreement(agreement.id, 'Me');
    const before = balance();
    expect(controls(DEEP)).toBe(true);
    await flush(11 * DAY);
    expect(balance() - before).toBe(7_000_000_00);
    expect(controls(DEEP)).toBe(false);
    expect(getFirm(DEEP)?.endReason).toBe('Sold to Buyer');
    await flush(11 * DAY);
    expect(balance() - before).toBe(7_000_000_00);
  });

  it('of a company another one owns is money of that one, never of the player', async () => {
    own('org:parent.com', 'Parent');
    await flush(5000);
    await flush(1000);
    setHolding({
      companyId: DEEP,
      name: 'DeepSeek',
      domain: 'deepseek.com',
      share: 0,
      costCents: 1,
      since: 1,
      control: true,
      parent: { companyId: 'org:parent.com', name: 'Parent', share: 0.8 }
    });
    const parent = getFirm('org:parent.com')!;
    const had = (): number => cashOf(getFirm('org:parent.com')!)!;
    const [mine, theirs] = [balance(), had()];
    const group = groupOf(parent)!;
    expect(group.parts).toMatchObject([{ firm: { id: DEEP }, share: 0.8 }]);
    expect(group.total.cashCents).toBe(theirs + cashOf(getFirm(DEEP)!)!);
    expect(groupLine(parent)).toContain('DeepSeek (80%');

    expect(payOut(DEEP, 1000_00).ok).toBe(true);
    expect(had() - theirs).toBe(800_00);
    expect(payIn(DEEP, null, 500_00).ok).toBe(true);
    expect(had() - theirs).toBe(300_00);

    const bid = { id: 'bid', name: 'Buyer', cents: 7_000_000_00, words: '', status: 'open' as const };
    edit(DEEP, (f) => void f.bids.push({ ...bid, at: clock.now(), until: clock.now() + 10 * DAY }));
    const agreement = acceptBid(DEEP, 'bid')!;
    expect(agreement.valueCents).toBe(5_600_000_00);
    expect(agreement.text).toContain('**Parent** (the Seller)');
    signAgreement(agreement.id, 'Me');
    await flush(11 * DAY);
    expect(getFirm(DEEP)?.endReason).toBe('Sold to Buyer');
    expect(getFirm('org:parent.com')!.ledger.some(({ cents }) => cents === 5_600_000_00)).toBe(true);
    expect(balance()).toBe(mine);
  });

  it('pays the staff before the owner when the lights go out', async () => {
    windDown(DEEP, '');
    const before = balance();
    await flush(31 * DAY);
    expect(runs(DEEP)).toBe(false);
    expect(balance()).toBeGreaterThan(before);
    expect(getFirm(DEEP)!.ledger.at(-2)?.kind).toBe('severance');
  });
});

describe('a company whose product is a model', () => {
  it('has no number of users, and revenue that stays where it was', () => {
    const before = levelsNow(getFirm(DEEP)!)!;
    affect(DEEP, { on: 'customers', by: 0.5, rampDays: 0, why: 'A launch' });
    const later = levelsNow(getFirm(DEEP)!, clock.now() + 90 * DAY)!;
    expect(before.customers).toBe(0);
    expect(later.revenue).toBeCloseTo(before.revenue);
    setPlatform(DEEP, null);
    expect(levelsNow(getFirm(DEEP)!)!.customers).toBeGreaterThan(0);
    setPlatform(DEEP, 'ai');
    expect(levelsNow(getFirm(DEEP)!)!.customers).toBe(0);
  });

  it('is not a small business whose accounts were bought with it, whatever it runs on', () => {
    holdings.set((h) => void (h.items[DEEP].business = { customers: 640 } as BusinessFacts));
    setPlatform(DEEP, 'ai');
    expect(levelsNow(getFirm(DEEP)!)!.customers).toBeGreaterThan(0);
  });
});

describe('orders', () => {
  const planned = () => ({
    who: 's1',
    messages: ['Fine.'],
    refuses: false,
    plan: { what: 'We do it.', costUsd: 50_000, days: 5 }
  });
  const pageUp = () => ({
    result: 'The page is up.',
    report: 'Done.',
    deed: 'Publishes a page',
    extraCostUsd: 0,
    staff: 0,
    renamedTo: null,
    effects: []
  });
  const ruled = () => ({
    check: '',
    possible: true,
    outcome: 'The page is up.',
    effects: [],
    left: [],
    public: false,
    importance: 0,
    headline: null,
    kind: 'other',
    touches: [],
    later: [],
    towardsPlayer: 0
  });

  it('become work that costs money, and then something the company really does', async () => {
    brain.answers['hq.assign'] = planned;
    brain.answers['hq.outcome'] = () => ({
      result: 'The page is up.',
      report: 'Done.',
      deed: 'Publishes a page',
      extraCostUsd: 1000,
      staff: 0,
      renamedTo: null,
      effects: [{ on: 'reputation', percent: 4, days: 10, lasts: null, why: 'The page' }]
    });
    brain.answers['world.referee'] = ruled;
    const thread = giveOrder(DEEP, 'Make a page about our office')!;
    await flush(3000);
    expect(getThread(thread.id)?.order).toMatchObject({ stage: 'proposed', plan: { cents: 50_000_00 } });
    expect(approve(thread.id)).toEqual({ ok: true });
    expect(approve(thread.id).ok).toBe(false);
    expect(getFirm(DEEP)!.ledger.at(-1)?.cents).toBe(-50_000_00);
    await flush(8 * DAY);
    expect(getThread(thread.id)?.order).toMatchObject({ stage: 'done', result: 'The page is up.' });
    expect(getFirm(DEEP)!.effects.at(-1)?.why).toBe('The page');
    expect(
      brain.calls.some(({ task, prompt }) => task === 'world.referee' && prompt.includes('Publishes a page'))
    ).toBe(true);
  });

  it('are not done when nothing of them came about', async () => {
    brain.answers['hq.assign'] = planned;
    brain.answers['hq.outcome'] = pageUp;
    brain.answers['world.referee'] = () => ({ ...ruled(), possible: false, outcome: 'No such page exists.' });
    const thread = giveOrder(DEEP, 'Make a page about our garden')!;
    await flush(3000);
    approve(thread.id);
    await flush(8 * DAY);
    const { order, messages } = getThread(thread.id)!;
    expect(order).toMatchObject({ stage: 'failed', result: 'Not done: No such page exists.' });
    expect(messages.some(({ text }) => text === 'Done.')).toBe(false);
  });

  it('are tried again when that was promised, and only then', async () => {
    brain.answers['hq.assign'] = planned;
    brain.answers['hq.outcome'] = pageUp;
    let tries = 0;
    brain.answers['world.referee'] = () =>
      ++tries < 3 ? { ...ruled(), possible: false, outcome: 'The site is down for an hour.' } : ruled();
    brain.answers['hq.told'] = (prompt) =>
      prompt.includes('<failed>')
        ? {
            messages: ['The site is down. I try again in 3 hours.'],
            again: { hours: 3, what: 'Publishes a page' }
          }
        : { messages: ['It is up.'], again: null };
    const thread = giveOrder(DEEP, 'Make a page about our roof')!;
    await flush(3000);
    approve(thread.id);
    while (tries < 2) await flush(3 * HOUR);
    const { stage, dueAt } = getThread(thread.id)!.order!;
    expect(stage).toBe('running');
    expect(dueAt! - clock.now()).toBeGreaterThan(0);
    await flush(4 * HOUR);
    expect(getThread(thread.id)!.order).toMatchObject({ stage: 'done' });
    expect(getThread(thread.id)!.messages.at(-1)?.text).toBe('It is up.');
  });

  it('happen at the moment the boss named, the parts for later too, and can be changed until then', async () => {
    const zone = getPlayer()?.home.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const nine = clock.now() + 20 * HOUR;
    const plan = { what: 'We post it.', costUsd: 0, days: 0.02, atOnce: true, startAt: isoThere(nine, zone) };
    brain.answers['hq.assign'] = () => ({ ...planned(), plan });
    brain.answers['hq.outcome'] = () => ({
      ...pageUp(),
      later: [{ at: isoThere(nine + 3 * HOUR, zone), deed: 'Deletes the page again' }]
    });
    const deeds: string[] = [];
    brain.answers['world.referee'] = (prompt) => {
      deeds.push(/<deed>\n(.*)\n<\/deed>/.exec(prompt)![1]);
      return ruled();
    };
    const thread = giveOrder(DEEP, 'Tomorrow at nine, not before, put the page up. Take it down at noon.')!;
    await flush(10 * HOUR);
    expect(deeds).toEqual([]);
    expect(getThread(thread.id)!.order!.stage).toBe('running');
    await flush(10.5 * HOUR);
    expect(deeds).toEqual(['Publishes a page']);
    expect(getThread(thread.id)!.order!.stage).toBe('running');
    // Whoever skips the days in between finds it done.
    await flush(3 * DAY);
    expect(deeds).toEqual(['Publishes a page', 'Deletes the page again']);
    expect(getThread(thread.id)!.order!.stage).toBe('done');

    const second = giveOrder(DEEP, 'Put the page up tomorrow')!;
    brain.answers['hq.assign'] = () => ({
      ...planned(),
      plan: { ...plan, startAt: isoThere(clock.now() + 20 * HOUR, zone) }
    });
    await flush(HOUR);
    const stop = workAbilities(getFirm(DEEP)!, getThread(second.id)!).find(({ id }) => id === 'call_it_off');
    await stop!.run({});
    await flush(3 * DAY);
    expect(deeds).toHaveLength(2);
    expect(getThread(second.id)!.order!.stage).toBe('dropped');
  });

  it('are never only promised, and "that" means what was carried out last', async () => {
    const asked: string[] = [];
    const at = { what: 'We take it down.', costUsd: 0, days: 0.02, atOnce: true, startAt: null };
    brain.answers['hq.outcome'] = pageUp;
    brain.answers['world.referee'] = ruled;
    brain.answers['hq.assign'] = (prompt) => {
      asked.push(prompt);
      return { ...planned(), messages: ['On it.'], office: 'Product', plan: asked.length === 1 ? at : null };
    };
    giveOrder(DEEP, 'Make a page about our roof');
    for (let i = 0; i < 4; i++) await flush(HOUR);
    const { result } = Object.values(talks.get().byId).find(({ order }) => order?.stage === 'done')!.order!;
    brain.answers['hq.assign'] = (prompt) => {
      asked.push(prompt);
      return {
        ...planned(),
        messages: ['On it.'],
        office: 'Product',
        plan: prompt.includes('<first_answer>') ? at : null
      };
    };
    const undo = giveOrder(DEEP, 'Undo that')!;
    for (let i = 0; i < 4; i++) await flush(HOUR);
    expect(asked).toHaveLength(3);
    expect(asked[1]).toContain(result!.slice(0, 40));
    expect(getThread(undo.id)!.order!.stage).toBe('done');
    expect(getThread(undo.id)!.messages.filter(({ text }) => text === 'On it.')).toHaveLength(1);
  });

  it('are looked at once more when a page asks which one was meant, and what is done stays done', async () => {
    const asked: string[] = [];
    const stop = grantPowers('toy', () => [
      {
        id: 'toy_pin',
        when: 'ordered',
        what: 'pins',
        run: ({ text = '' }) => {
          asked.push(text);
          return text === 'the first' ? `${NOT_DONE}which one? there are Alpha and Beta` : `Pinned ${text}.`;
        }
      }
    ]);
    brain.answers['hq.assign'] = planned;
    brain.answers['hq.outcome'] = pageUp;
    const pins = (...texts: string[]) => ({
      ...ruled(),
      effects: texts.map((text) => ({ id: 'toy_pin', amount: null, text }))
    });
    brain.answers['world.referee'] = (prompt) =>
      prompt.includes('<second_try>') ? pins('Alpha') : pins('the first', 'Gamma');
    const thread = giveOrder(DEEP, 'Pin the first and Gamma')!;
    await flush(3000);
    approve(thread.id);
    await flush(8 * DAY);
    stop();
    expect(asked).toEqual(['the first', 'Gamma', 'Alpha']);
    expect(getThread(thread.id)!.order).toMatchObject({
      stage: 'done',
      result: 'Pinned Gamma. Pinned Alpha.'
    });
  });

  it('have titles that do not stop inside a quotation', () => {
    expect(titleOf('Post on X: "We are hiring. Come by." and pin it. Then tell me.')).toBe(
      'Post on X: "We are hiring. Come by." and pin it'
    );
    expect(titleOf('Put this on LinkedIn:\n\nWe are hiring.')).toBe('Put this on LinkedIn');
  });

  it('cannot be approved without the money', async () => {
    brain.answers['hq.assign'] = () => ({ ...planned(), plan: { what: 'x', costUsd: 1e9, days: 5 } });
    const thread = giveOrder(DEEP, 'Buy an island')!;
    await flush(3000);
    expect(approve(thread.id).ok).toBe(false);
    expect(getThread(thread.id)?.order?.stage).toBe('proposed');
  });

  it('can be refused', async () => {
    brain.answers['hq.assign'] = () => ({ ...planned(), refuses: true });
    edit(DEEP, (f) => {
      f.roadmap = [{ id: 'r', title: 'Lie', detail: '', from: 'x', at: clock.now(), stage: 'requested' }];
    });
    const thread = giveOrder(DEEP, 'Lie to the auditors', { roadmapId: 'r' })!;
    expect(getFirm(DEEP)!.roadmap[0].stage).toBe('planned');
    await flush(3000);
    expect(getThread(thread.id)?.order?.stage).toBe('refused');
    expect(getFirm(DEEP)!.roadmap[0]).toMatchObject({ stage: 'requested' });
  });

  it('can give the company a new name', async () => {
    brain.answers['hq.assign'] = planned;
    brain.answers['hq.outcome'] = () => ({
      result: 'Renamed.',
      report: 'Done.',
      deed: null,
      extraCostUsd: 0,
      staff: 0,
      renamedTo: 'Blue Whale',
      effects: []
    });
    const thread = giveOrder(DEEP, 'Call it Blue Whale')!;
    await flush(3000);
    approve(thread.id);
    await flush(8 * DAY);
    expect(getFirm(DEEP)!.name).toBe('Blue Whale');
    expect(getActor(DEEP)!.name).toBe('Blue Whale');
    expect(controls(DEEP)).toBe(true);
  });
});

describe('trust and safety', () => {
  beforeEach(async () => {
    brain.answers['hq.queue'] = () => ({ cases: [aCase('Ana', 'ordinary'), aCase('Rui', 'misuse')] });
    trust.set((s) => void (s.filledAt = {}));
    await fillQueue(DEEP);
  });
  const caseOf = (name: string) => {
    const account_ = Object.values(trust.get().accounts).find((a) => a.name === name)!;
    return { account: account_, item: trust.get().cases.find((c) => c.accountId === account_.id)! };
  };

  it('never keeps the words of misuse', () => {
    expect(caseOf('Ana').item.lines).toHaveLength(1);
    expect(caseOf('Rui').item.lines).toEqual([]);
  });

  it('bans with a reason, closes the case and lets nobody be banned twice', () => {
    const { account: a, item } = caseOf('Rui');
    expect(decide(a.id, 'ban', { caseId: item.id })).toBe(false);
    expect(decide(a.id, 'ban', { reason: 'Spam', caseId: item.id })).toBe(true);
    expect(getAccount(a.id)).toMatchObject({ status: 'banned', reason: 'Spam' });
    expect(trust.get().cases.find((c) => c.id === item.id)).toMatchObject({
      status: 'closed',
      decision: 'Banned'
    });
    expect(decide(a.id, 'warn', { reason: 'again' })).toBe(false);
    expect(pendingTasks('hq.banned')).toHaveLength(1);
    expect(decide(a.id, 'unban')).toBe(true);
    expect(getAccount(a.id)).toMatchObject({ status: 'active' });
    expect(getAccount(a.id)?.reason).toBeUndefined();
    expect(getAccount(a.id)?.history).toHaveLength(2);
  });

  it('lifts limits by itself', async () => {
    const { account: a } = caseOf('Ana');
    decide(a.id, 'limit', { reason: 'Too much', days: 3 });
    await flush(2 * DAY);
    expect(getAccount(a.id)?.status).toBe('limited');
    await flush(2 * DAY);
    expect(getAccount(a.id)?.status).toBe('active');
  });

  it('remembers who read private chats without a cause', async () => {
    brain.answers['hq.private'] = () => ({ cause: false, says: 'Why?', chats: [] });
    await lookInside(DEEP, 'just curious');
    expect(getFirm(DEEP)!.log[0]).toMatchObject({ sensitive: true });
    const lead = activePeople(getFirm(DEEP)!).find((p) => /Trust/.test(p.title))!;
    expect(secretsOf(lead.id).some(({ text }) => /without a cause/.test(text))).toBe(true);
  });

  it('brings new cases after the rules changed', async () => {
    const before = brain.calls.filter(({ task }) => task === 'hq.queue').length;
    await fillQueue(DEEP);
    expect(brain.calls.filter(({ task }) => task === 'hq.queue')).toHaveLength(before);
    await changePolicy(DEEP, '1. Be kind.\n2. No spam.').catch(() => undefined);
    await fillQueue(DEEP);
    expect(brain.calls.filter(({ task }) => task === 'hq.queue')).toHaveLength(before + 1);
    expect(brain.calls.at(-1)?.prompt).toContain('No spam');
  });
});

describe('people', () => {
  it('can walk out by themselves', async () => {
    const person = activePeople(getFirm(DEEP)!)[1];
    const before = levelsNow(getFirm(DEEP)!)!.headcount;
    await perform(person.id, 'quit_job', { text: 'Not for this owner.' });
    vi.setSystemTime(Date.now() + 1000);
    expect(activePeople(getFirm(DEEP)!).some(({ id }) => id === person.id)).toBe(false);
    expect(levelsNow(getFirm(DEEP)!)!.headcount).toBe(before - 1);
    expect(await perform(person.id, 'quit_job', { text: 'Again' })).toHaveProperty('refused');
  });

  it('take on what the boss tells them in the building, as a request in the console', () => {
    const one = activePeople(getFirm(DEEP)!)[0];
    const [order] = ordersInTheRoom({ ref: DEEP });
    expect(order.allow?.({ text: 'ok' })).not.toBe(true);
    const said = order.run({ text: `${getActor(one.id)!.name}: Pin the newest post on X.` });
    expect(said).toContain('is on it');
    const thread = Object.values(talks.get().byId).find((t) => t.order?.text === 'Pin the newest post on X.');
    expect(thread?.withId).toBe(one.id);
    expect(ordersInTheRoom({ ref: 'nobody' })).toEqual([]);
  });

  it('go when they are let go, with their severance out of the company', () => {
    const person = activePeople(getFirm(DEEP)!)[1];
    expect(letGo(DEEP, person.id, ' ', true)).toBe(false);
    expect(letGo(DEEP, person.id, 'Different ideas', true)).toBe(true);
    expect(getFirm(DEEP)!.ledger.at(-1)).toMatchObject({ kind: 'severance' });
  });

  it('are paid less once the boss tells everybody so', async () => {
    const before = levelsNow(getFirm(DEEP)!)!;
    const person = activePeople(getFirm(DEEP)!)[0];
    brain.answers['hq.allhands'] = () => ({ reactions: [], house: -10, pay: -30 });
    await allHands(DEEP, 'From January everybody gets 30% less.');
    vi.setSystemTime(Date.now() + 1000);
    const after = levelsNow(getFirm(DEEP)!)!;
    expect(after.payroll).toBeCloseTo(before.payroll * 0.7, -1);
    expect(after.other).toBeCloseTo(before.other, -1);
    expect(activePeople(getFirm(DEEP)!)[0].salaryCents).toBe(Math.round(person.salaryCents * 0.7));
  });
});

it('runs out of money, misses pay, and is gone after some weeks', async () => {
  affect(DEEP, { on: 'spend', by: 90_000_000_00, rampDays: 0, why: 'A bad idea' });
  const { settleFirms } = await import('./life');
  const start = clock.now();
  vi.setSystemTime(Date.now() + 100 * DAY);
  settleFirms(start, clock.now());
  expect(controls(DEEP)).toBe(false);
  expect(getFirm(DEEP)?.endReason).toMatch(/Insolvent/);
});
