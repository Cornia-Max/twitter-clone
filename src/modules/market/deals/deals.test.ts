import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { cancelTask, pendingTasks, runDueTasks } from '@/kernel/scheduler';
import type { TaskMap } from '@/kernel/scheduler';
import { mirror } from '@/mirror';
import { act, actors, getActor, rememberActor } from '@/world/actors';
import { agreements, getAgreement, signAgreement } from '@/world/agreements';
import { companies, saveCompany } from '@/world/company';
import { headlines } from '@/world/headlines';
import { holdingOf, holdings } from '@/world/holdings';
import { money, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { player } from '@/world/player';
import { powersOf } from '@/world/powers';
import { secrets } from '@/world/settings';
import { book } from '../engine/book';
import { startMarket } from '../engine';
import { jumps } from '../engine/jumps';
import { newYorkTime } from '../engine/calendar';
import { listings, toListing } from './listings';
import { closeSale, makeOffer, offers, openForSale, openOffer, sendContract } from './own';
import { bid } from './rivals';
import { partOf } from './rules';
import { situationOf } from './situation';
import { deals, getPursuit, lastWith, pursuitOf, startPursuit } from './state';
import { acceptFinance, agree, askForContract, launchTender, openTalks, payPrice, walkAway } from './steps';
import { showFunds } from './powers';
import { promise, say } from './talk';
import { worths } from './worth';
import type { Company } from '@/contracts/company';
import type { Id } from '@/contracts/common';

let now: number;
let account: Id;
let verdict: { decision: string; statement: string; condition: string | null };
let answers: Record<string, unknown>;

const B = 100_000_000_000; // a billion dollars in cents

async function pass(ms: number, steps = 1): Promise<void> {
  for (let i = 0; i < steps; i++) {
    now += ms / steps;
    for (let round = 0; round < 12; round++) {
      runDueTasks(now);
      for (let k = 0; k < 12; k++) await Promise.resolve();
      await new Promise((done) => setTimeout(done, 0));
    }
  }
}
const cash = (): number => money.get().accounts[account].balanceCents;
const org = (domain: string): Id => orgActor(findOrg(domain)!).id;
const powerOf = (id: Id, power: string) => powersOf(getActor(id)!, 'talk').find((p) => p.id === power);

// What is saved is read before the first question goes out, as on the phone. Later it would wipe what a test has just made.
beforeAll(() => actors.ready);
beforeEach(() => {
  for (const s of [
    actors,
    agreements,
    companies,
    headlines,
    holdings,
    money,
    book,
    jumps,
    listings,
    offers,
    deals,
    worths,
    secrets
  ])
    s.reset();
  for (const type of [
    'market.answer',
    'market.deliver',
    'market.check',
    'market.findings',
    'market.diligence',
    'market.approval',
    'market.tender',
    'market.board',
    'market.paper',
    'market.due',
    'market.worth',
    'market.repay',
    'market.buyers',
    'market.offerEnds',
    'market.shop',
    'agreements.due',
    'agreements.cure',
    'agreements.claim',
    'agreements.judgment',
    'agreements.end',
    'agreements.expire'
  ] satisfies (keyof TaskMap)[])
    for (const { id } of pendingTasks(type)) cancelTask(id);
  now = newYorkTime(2026, 12, 22, 11 * 60);
  vi.spyOn(clock, 'now').mockImplementation(() => now);
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '1998-04-12',
      phone: '',
      carrier: '',
      home: {
        lat: 0,
        lon: 0,
        city: 'San Francisco',
        region: 'California',
        country: 'United States',
        countryCode: 'US',
        timezone: 'America/Los_Angeles'
      },
      startingCapitalCents: 0,
      createdAt: 0,
      setupComplete: true
    };
  });
  account = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Checking',
    balanceCents: 100 * B
  }).id;
  verdict = { decision: 'approve', statement: 'Fine.', condition: null };
  answers = {
    'market.value': {
      valuationUsd: 10e9,
      basis: 'last round',
      controller: 'the founders',
      stance: 'not for sale'
    },
    'market.diligence': {
      findings: [
        { title: 'Lawsuit', detail: 'Open claim.', document: 'Legal.pdf', severity: 'medium', costUsd: 1e6 }
      ]
    }
  };
  vi.spyOn(brain, 'json').mockImplementation(async ({ task }: { task: string }) => {
    if (task === 'market.approval') return verdict as never;
    if (task in answers) return answers[task] as never;
    throw new BrainError('no_key', task);
  });
  for (const call of ['webSearch', 'quotes'] as const) vi.spyOn(mirror, call).mockResolvedValue([]);
  vi.spyOn(mirror, 'tickers').mockResolvedValue([]);
  for (const call of ['wikiSummary', 'priceHistory', 'listedCompany'] as const)
    vi.spyOn(mirror, call).mockResolvedValue(null);
  startMarket();
});
afterEach(() => {
  vi.restoreAllMocks();
  bus.clear();
});

async function talkTo(domain: string, share = 1): Promise<Id> {
  const p = startPursuit({ companyId: org(domain), share });
  openTalks(p.id, 'Talks');
  await pass(HOUR);
  return p.id;
}
async function until(id: Id, stage: string): Promise<void> {
  for (let i = 0; i < 120 && getPursuit(id)!.stage !== stage; i++) await pass(DAY);
  expect(getPursuit(id)!.stage).toBe(stage);
}
async function untilSigned(id: Id, cents: number): Promise<void> {
  agree(id, cents);
  await pass(DAY, 2);
  signAgreement(getPursuit(id)!.letterId!, 'Alex Rivera');
  await pass(30 * DAY, 30);
  expect(getPursuit(id)!.findings).toHaveLength(1);
  expect(askForContract(id)).toBeNull();
  await pass(2 * DAY, 2);
  signAgreement(getPursuit(id)!.contractId!, 'Alex Rivera');
}

describe('who may say yes, and to what', () => {
  it('refuses prices under value, unseen money and units that belong to somebody else', async () => {
    const id = await talkTo('anthropic.com');
    const p = getPursuit(id)!;
    const agreePower = () => powerOf(p.companyId, 'agree_price')!;
    expect(p.worthCents).toBe(10 * B);
    expect(agreePower().allow!({ amount: 4e9 })).toMatch(/never accept/);
    expect(agreePower().allow!({ amount: 11e9 })).toMatch(/money is there/);
    showFunds(id);
    expect(agreePower().allow!({ amount: 11e9 })).toBe(true);
    const unit = await talkTo('deepmind.google');
    showFunds(unit);
    expect(powerOf(org('deepmind.google'), 'agree_price')!.allow!({ amount: 900e9 })).toMatch(/belongs to/);
  });

  it('cannot agree before anyone knows the value', async () => {
    delete answers['market.value'];
    const id = await talkTo('mistral.ai');
    showFunds(id);
    expect(powerOf(org('mistral.ai'), 'agree_price')!.allow!({ amount: 900e9 })).toMatch(/worked out/);
  });

  it('lets the inbox pass an offer on, and the owners remember a refusal', async () => {
    const id = org('deepseek.com');
    expect(powerOf(id, 'pass_on_offer')!.allow!({ amount: 100 })).toMatch(/text/);
    await act(id, 'pass_on_offer', { amount: 100, text: 'Somebody offers 12 billion for everything.' });
    expect(pursuitOf(id)).toMatchObject({ stage: 'opening', share: 1 });
    expect(powerOf(id, 'pass_on_offer')).toBeUndefined();
    await act(id, 'end_talks', { text: 'We are not for sale.' });
    expect(lastWith(id)?.stage).toBe('over');
    expect(powerOf(id, 'pass_on_offer')!.what).toContain('We are not for sale.');
    const again = startPursuit({ companyId: id, share: 1 });
    expect(situationOf(again)).toContain('We are not for sale.');
  });
});

describe('somebody else wants it', () => {
  it('bids more than the player, hears of a higher bid, and lets it go when that is too much', async () => {
    const says = (offerUsd: number): void =>
      void (answers['market.shop'] = {
        name: 'Harrow Partners',
        about: 'A fund that buys small labs.',
        worthUsd: 9.8e9,
        against: 'Their cash is tied up.',
        offerUsd
      });
    const id = await talkTo('mistral.ai');
    bid(id, 8 * B);
    says(9e9);
    await act(getPursuit(id)!.companyId, 'shop_around');
    await pass(4 * DAY, 4);
    expect(getPursuit(id)!.rivals).toMatchObject([{ name: 'Harrow Partners', cents: 9 * B }]);
    expect(getActor(getPursuit(id)!.rivals[0].actorId)).toMatchObject({ real: false });
    expect(situationOf(getPursuit(id)!)).toContain('Harrow Partners');

    says(9.6e9);
    bid(id, 9.5 * B);
    await pass(2 * DAY, 2);
    expect(getPursuit(id)!.rivals).toMatchObject([{ cents: 9.6 * B }]);

    says(0);
    bid(id, 11 * B);
    await pass(2 * DAY, 2);
    expect(getPursuit(id)!.rivals).toEqual([]);
    expect(getPursuit(id)!.log.some(({ text }) => text === 'Harrow Partners is out')).toBe(true);
  });
});

describe('a desk of a listed company', () => {
  it('passes an offer on to the company behind the ticker', async () => {
    vi.spyOn(mirror, 'tickers').mockResolvedValue([
      { symbol: 'GPRO', name: 'GoPro, Inc.', exchange: 'NASDAQ', etf: false }
    ]);
    rememberActor({
      ...orgActor(findOrg('mistral.ai')!),
      id: 'org:gopro.com',
      name: 'GoPro, Inc. Investor Relations',
      website: 'https://gopro.com',
      handles: { email: 'gopro.com' }
    });
    await act('org:gopro.com', 'pass_on_offer', { amount: 100, text: 'Somebody wants all of it.' });
    expect(pursuitOf('stock:GPRO')).toMatchObject({ name: 'GoPro', ticker: 'GPRO', domain: 'gopro.com' });
  });
});

describe('the conversation', () => {
  it('throws an unsent answer away when the buyer writes again', async () => {
    const id = await talkTo('anthropic.com');
    const prompts: string[] = [];
    vi.spyOn(brain, 'json').mockImplementation(async (request) => {
      if (!request.task.startsWith('converse')) throw new BrainError('no_key', request.task);
      prompts.push(JSON.stringify(request));
      return {
        decision: 'reply',
        delayMinutes: 600,
        messages: [`answer ${prompts.length}`],
        reaction: null,
        memory: null,
        sentimentDelta: 0,
        conduct: 'fine',
        actions: []
      } as never;
    });
    say(id, 'i pay 82');
    await pass(HOUR);
    say(id, 'ok then 88');
    await pass(3 * DAY, 12);
    const said = getPursuit(id)!.messages.filter(({ from }) => from === 'them');
    expect(said.map(({ text }) => text)).toEqual(['answer 2']);
    expect(prompts[1]).toContain('answer 1');
  });

  /** They answer with `texts`, one after the other. A gate holds the first one back while it is being written. */
  const written = (texts: string[], gate?: Promise<void>): string[] => {
    const prompts: string[] = [];
    vi.spyOn(brain, 'json').mockImplementation(async (request) => {
      if (!request.task.startsWith('converse')) throw new BrainError('no_key', request.task);
      prompts.push(JSON.stringify(request));
      const text = texts[Math.min(prompts.length, texts.length) - 1];
      if (prompts.length === 1) await gate;
      return {
        decision: 'reply',
        delayMinutes: 0,
        messages: [text],
        reaction: null,
        memory: null,
        sentimentDelta: 0,
        conduct: 'fine',
        actions: []
      } as never;
    });
    return prompts;
  };
  const heard = (id: string): string[] =>
    getPursuit(id)!
      .messages.filter(({ from }) => from === 'them')
      .map(({ text }) => text);

  it('sends no letter that asks for what came while it was being written', async () => {
    const id = await talkTo('anthropic.com');
    let open = (): void => undefined;
    const prompts = written(
      ['Send us proof of the money.', 'We have it.'],
      new Promise((done) => (open = done))
    );
    say(id, 'What do you need?');
    await pass(MINUTE);
    say(id, 'Here is the letter of the bank.');
    open();
    await pass(2 * HOUR, 12);
    expect(heard(id)).toEqual(['We have it.']);
    expect(prompts[1]).toContain('Send us proof of the money.');
  });

  it('brings the answer on the day it was promised for', async () => {
    const id = await talkTo('anthropic.com');
    const prompts = written(['We will come back to you within three days.', 'The owners want $90 million.']);
    promise(id, 'the answer of the owners', 2);
    await pass(3 * DAY, 12);
    expect(heard(id)).toEqual(['The owners want $90 million.']);
    expect(prompts).toHaveLength(2);
  });
});

describe('a takeover from start to end', () => {
  it('moves the money once and hands over control', async () => {
    const id = await talkTo('anthropic.com');
    const before = cash();
    await untilSigned(id, 12 * B);
    expect(getPursuit(id)!.approvals.map(({ kind }) => kind)).toEqual(['board', 'holders', 'competition']);
    expect(payPrice(id, account)).toMatchObject({ ok: false, reason: 'not_ready' });
    expect(holdingOf(org('anthropic.com'))).toBeUndefined();
    await until(id, 'closing');
    expect(payPrice(id, account).ok).toBe(true);
    expect(before - cash()).toBe(12 * B);
    expect(holdingOf(org('anthropic.com'))).toMatchObject({ share: 1, control: true, costCents: 12 * B });
    expect(getPursuit(id)!.stage).toBe('owned');
    expect(headlines.get().items[0].title).toContain('completes purchase of Anthropic');
    expect(payPrice(id, account).ok).toBe(false);
    expect(before - cash()).toBe(12 * B);
  });

  it('ends when one authority says no, and costs nothing', async () => {
    const id = await talkTo('deepseek.com');
    const before = cash();
    verdict = { decision: 'reject', statement: 'This technology stays here.', condition: null };
    await untilSigned(id, 12 * B);
    expect(getPursuit(id)!.approvals.some(({ kind }) => kind === 'investment')).toBe(true);
    await pass(20 * DAY, 20);
    expect(getPursuit(id)!.ended?.reason).toContain('This technology stays here.');
    expect(getAgreement(getPursuit(id)!.contractId!)?.status).toBe('terminated');
    expect(cash()).toBe(before);
    expect(holdingOf(org('deepseek.com'))).toBeUndefined();
  });

  it('charges the fee when the buyer signs and does not pay', async () => {
    const id = await talkTo('cohere.com', 0.1);
    await untilSigned(id, 1.2 * B);
    await until(id, 'closing');
    await pass(14 * DAY, 14);
    expect(getAgreement(getPursuit(id)!.contractId!)?.claim?.amountCents).toBeGreaterThan(0);
    expect(getPursuit(id)!.stage).toBe('over');
    expect(holdingOf(org('cohere.com'))).toBeUndefined();
  });

  it('can be left until the contract is signed', async () => {
    const id = await talkTo('cohere.com', 0.1);
    await untilSigned(id, 1.2 * B);
    walkAway(id);
    expect(getPursuit(id)!.stage).toBe('approvals');
    const other = await talkTo('mistral.ai', 0.1);
    walkAway(other);
    expect(getPursuit(other)!.stage).toBe('over');
  });

  it('uses the money of backers, gives them their part and starts the loan', async () => {
    const id = await talkTo('cohere.com', 0.8);
    await untilSigned(id, 10 * B);
    const sequoia = org('sequoiacap.com');
    const bank = org('goldmansachs.com');
    expect(await act(sequoia, 'invest_in_purchase', { amount: 2e9, text: '10' })).toBeNull();
    expect(await act(sequoia, 'invest_in_purchase', { amount: 2e9, text: '25' })).toContain('25%');
    expect(await act(bank, 'lend_for_purchase', { amount: 9e9, text: '9' })).toBeNull();
    expect(await act(bank, 'lend_for_purchase', { amount: 3e9, text: '9' })).toContain('loan');
    for (const { id: fid } of getPursuit(id)!.finance) acceptFinance(id, fid);
    await until(id, 'closing');
    const before = cash();
    expect(payPrice(id, account).ok).toBe(true);
    expect(before - cash()).toBe(5 * B);
    expect(holdingOf(org('cohere.com'))?.share).toBeCloseTo(0.6);
    const loan = Object.values(agreements.get().items).find(({ kind }) => kind === 'loan')!;
    await pass(65 * DAY, 65);
    expect(getAgreement(loan.id)!.obligations[0].done).toBe(2);
    expect(cash()).toBeLessThan(before - 5 * B - 2 * 0.06 * B);
  });
});

describe('small companies', () => {
  const fresh = {
    name: 'Tidelog',
    headline: 'Tide tables for harbour pilots',
    description: 'x',
    type: 'SaaS',
    country: 'Portugal',
    foundedYear: 2019,
    team: 2,
    techStack: ['Rails'],
    revenueUsd: 120_000,
    profitUsd: 60_000,
    growthPercent: 2,
    customers: 90,
    askUsd: 200_000,
    reason: 'x',
    competitors: 'x',
    realRevenueShare: 0.7,
    problems: ['One client makes half the revenue'],
    lowestUsd: 150_000,
    founderName: 'Mara Lindqvist',
    founderPicture: 'woman' as const,
    founderRole: 'solo founder, blunt'
  };

  it('is sold by its founder, with what is really in the books', async () => {
    const listing = toListing(fresh, now);
    listings.set((s) => void (s.items[listing.id] = listing));
    const p = startPursuit({
      companyId: listing.founder.id,
      share: 1,
      listingId: listing.id,
      name: listing.name
    });
    await act(listing.founder.id, 'grant_access');
    await pass(HOUR);
    expect(listings.get().items[listing.id].access).toBe('granted');
    expect(powerOf(listing.founder.id, 'agree_price')!.allow!({ amount: 90_000 })).toMatch(/never accept/);
    expect(await act(listing.founder.id, 'agree_price', { amount: 170_000 })).toContain('$170,000');
    await pass(3 * HOUR, 3);
    signAgreement(getPursuit(p.id)!.letterId!, 'Alex');
    await pass(3 * DAY, 6);
    secrets.set((x) => void (x.anthropicKey = 'test'));
    say(p.id, 'deal');
    say(p.id, '10k more in june if they renew');
    answers['market.terms'] = { terms: [{ text: 'The buyer pays $10,000 more.', dueInDays: 60 }] };
    askForContract(p.id);
    await pass(3 * HOUR, 3);
    signAgreement(getPursuit(p.id)!.contractId!, 'Alex');
    expect(getPursuit(p.id)!.stage).toBe('closing');
    expect(payPrice(p.id, account).ok).toBe(true);
    const holding = Object.values(holdings.get().items)[0];
    expect(holding).toMatchObject({ name: 'Tidelog', control: true, costCents: 17_000_000 });
    expect(holding.business?.revenueCents).toBe(Math.round((120_000 * 0.7 * 100) / 12));
    expect(listings.get().items[listing.id].status).toBe('sold');
    expect(getAgreement(getPursuit(p.id)!.contractId!)?.text).toContain('The buyer pays $10,000 more.');
    await pass(58 * DAY, 5);
    expect(pendingTasks('market.answer').some(({ payload }) => payload.about?.includes('$10,000'))).toBe(
      false
    );
    await pass(3 * DAY, 3);
    expect(pendingTasks('market.answer').some(({ payload }) => payload.about?.includes('$10,000'))).toBe(
      true
    );
  });

  it('never gives the founder a name the model made up', () => {
    const listing = toListing(fresh, now);
    expect(listing.founder.name).toMatch(/^\S+ \S/);
    expect(getActor(listing.founder.id)?.real).toBe(false);
  });
});

describe('tender offers', () => {
  beforeEach(() => {
    vi.mocked(mirror.quotes).mockImplementation(async () => [
      {
        symbol: 'INTC',
        name: 'Intel',
        exchange: 'NASDAQ',
        currency: 'USD',
        kind: 'stock',
        price: 10,
        regular: 10,
        previousClose: 10,
        at: now,
        day: []
      }
    ]);
    vi.mocked(mirror.listedCompany).mockResolvedValue({ symbol: 'INTC', sharesOutstanding: 1_000_000_000 });
    answers['market.board'] = { recommendation: 'against', statement: 'Too low.', rival: null };
  });
  const prepare = async (): Promise<Id> => {
    const { companyFacts } = await import('../engine/register');
    const { freshQuote } = await import('../engine/book');
    await companyFacts('INTC');
    await freshQuote('INTC');
    return org('intel.com');
  };

  it('needs the money first', async () => {
    const id = await prepare();
    expect(launchTender({ companyId: id, share: 1, perShare: 500 })).toMatchObject({ ok: false });
  });
  it('lapses without a premium', async () => {
    const id = await prepare();
    expect(launchTender({ companyId: id, share: 1, perShare: 10.5 }).ok).toBe(true);
    await pass(35 * DAY, 35);
    expect(lastWith(id)?.ended?.reason).toContain('lapsed');
    expect(cash()).toBe(100 * B);
  });
  it('buys what was tendered after the authorities agreed', async () => {
    const id = await prepare();
    launchTender({ companyId: id, share: 1, perShare: 18 });
    await pass(35 * DAY, 35);
    expect(lastWith(id)?.stage).toBe('approvals');
    await pass(31 * DAY, 31);
    const p = lastWith(id)!;
    expect(p.stage).toBe('closing');
    expect(payPrice(p.id, account).ok).toBe(true);
    expect(100 * B - cash()).toBe(p.agreedCents);
    expect(holdingOf(id)?.control).toBe(true);
    expect(holdingOf(id)?.share).toBeCloseTo(p.share);
  });
});

describe('offers for the player', () => {
  const company: Company = {
    id: 'c1',
    name: 'Lumen',
    legalName: 'Lumen, Inc.',
    type: 'C Corporation',
    state: 'Delaware',
    status: 'active',
    sector: 'ai',
    description: '',
    filedAt: 0,
    sharesAuthorized: 10_000_000,
    holders: [
      { name: 'Alex Rivera', shares: 8_000_000, class: 'common' },
      { name: 'Seed Fund', shares: 2_000_000, class: 'preferred', investedCents: 100_000_000 }
    ],
    valuationCents: 500_000_000
  };
  const buyer = () => getActor(org('microsoft.com') ?? '')!;

  it('checks what is asked for', () => {
    saveCompany(company, 'incorporated');
    const offer = powersOf(buyer(), 'alone').find(({ id }) => id === 'offer_for_company')!;
    expect(offer.allow!({ amount: 3e6, text: 'Dear Alex' })).toMatch(/percent/);
    expect(offer.allow!({ amount: 3e6, text: '90%: Dear Alex, we want it.' })).toMatch(/80%/);
    expect(offer.allow!({ amount: 1e9, text: '100%: Dear Alex, we want it.' })).toMatch(/nobody would pay/);
    expect(offer.allow!({ amount: 3e6, text: '100%: Dear Alex, we want it.' })).toBe(true);
  });

  it('pays the player for their part, keeps some back and moves the shares', async () => {
    saveCompany(company, 'incorporated');
    makeOffer(buyer(), { amount: 3e6, text: '100%: Dear Alex, we want it.' });
    makeOffer(buyer(), { amount: 4e6, text: '100%: Dear Alex, more money.' });
    const offer = openOffer(buyer().id)!;
    expect(offer.history.map(({ cents }) => cents)).toEqual([300_000_000, 400_000_000]);
    sendContract(offer);
    const agreementId = openOffer(buyer().id)!.agreementId!;
    const before = cash();
    signAgreement(agreementId, 'Alex Rivera');
    await pass(3 * DAY, 3);
    expect(cash() - before).toBe(320_000_000 * 0.85);
    const { holders } = companies.get().items.c1;
    expect(partOf(holders, buyer().name)).toBe(1);
    expect(holders.reduce((sum, h) => sum + h.shares, 0)).toBe(10_000_000);
    await pass(364 * DAY, 60);
    expect(cash() - before).toBe(320_000_000);
  });

  it('is offered for sale: strangers write, but nobody pays nonsense', async () => {
    saveCompany(company);
    const letter = 'I have savings and time. Your numbers look thin, so this is what I can do.';
    const from = (buyer: Record<string, unknown> | null): void => void (answers['market.buyers'] = { buyer });
    from(null);
    openForSale('Growing slowly, honest books.', 400_000_000);
    await pass(6 * HOUR);
    expect(offers.get().items).toHaveLength(0);
    const private_ = { company: null, occupation: 'retired dentist', percent: 100, letter };
    from({ ...private_, offerUsd: 900e6 });
    await pass(DAY + HOUR);
    expect(offers.get().items).toHaveLength(0);
    from({ ...private_, offerUsd: 1.9e6 });
    await pass(DAY + HOUR);
    const [offer] = offers.get().items;
    expect(offer).toMatchObject({ cents: 190_000_000, share: 1, status: 'open', words: letter });
    expect(getActor(offer.actorId)?.occupation).toBe('retired dentist');
    closeSale();
    await pass(5 * DAY, 5);
    expect(offers.get().items).toHaveLength(1);
  });
});
