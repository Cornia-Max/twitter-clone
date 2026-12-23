import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { mirror } from '@/mirror';
import { signAgreement } from '@/world/agreements';
import { mail } from '@/world/comms';
import { belongingTo, holdingOf, holdings, setHolding } from '@/world/holdings';
import { roleIn } from '@/world/inname';
import { liquidCents, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { NOT_DONE, powersOf } from '@/world/powers';
import { getActor, rememberActor } from '@/world/actors';
import { player } from '@/world/player';
import { seats } from '@/world/seats';
import { startMarket } from '../engine';
import { newYorkTime } from '../engine/calendar';
import { boardAgreed } from './buyer';
import { offerByMail, priceIn, readsAsOffer, shareIn, wantsToBuy } from './by-mail';
import { dollars } from './orders';
import { confidentiality, ndaLapsed } from './papers';
import { showFunds } from './powers';
import { situationOf } from './situation';
import { deals, getPursuit, pursuitOf, startPursuit } from './state';
import { agree, askForContract, askOwnBoard, openTalks, payPrice } from './steps';
import { addLine, officeOf, promise, promises, wrongVoice } from './talk';
import type { Power } from '@/world/powers';
import type { Email } from '@/contracts/comms';
import type { HqService } from '@/contracts/hq';
import type { Id } from '@/contracts/common';

const M = 100_000_000; // a million dollars in cents
/** What Claude puts together about the company of somebody who writes. */
const FILE = {
  name: 'x',
  headline: 'Tools for foresters',
  description: 'Maps of forests.',
  type: 'SaaS',
  country: 'Norway',
  foundedYear: 2021,
  team: 6,
  techStack: [],
  revenueUsd: 900_000,
  profitUsd: 100_000,
  growthPercent: 2,
  customers: 40,
  askUsd: 1,
  reason: 'Tired',
  competitors: '',
  realRevenueShare: 1,
  problems: [],
  lowestUsd: 3_000_000,
  founderName: 'x',
  founderPicture: 'man',
  founderRole: 'blunt'
};
const org = (domain: string): Id => orgActor(findOrg(domain)!).id;
let now: number;
let books: number;
let verdict: { decision: string; statement: string; condition: null; upToUsd?: number };
let think: Promise<void> | undefined;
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
  think = undefined;
  mail.set((s) => void (s.items = []));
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
    staff: () => [],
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
      await think;
      return {
        finance: 'We can pay it.',
        legal: 'Nothing stands in the way.',
        upToUsd: null,
        ...verdict
      } as never;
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

  it('stays over when the chair is lost while an approval is being decided', async () => {
    const id = await buy(60 * M);
    let answer = (): void => undefined;
    think = new Promise((done) => void (answer = done));
    await pass(3);
    expect(getPursuit(id)!.stage).toBe('approvals');
    setHolding({ ...holdingOf(org('anthropic.com'))!, share: 0, control: false });
    answer();
    await pass(30);
    expect(getPursuit(id)).toMatchObject({ stage: 'over' });
  });
});

describe('the own board, asked before anybody signs', () => {
  const talks = async (cents: number): Promise<Id> => {
    const p = startPursuit({
      companyId: org('cohere.com'),
      share: 1,
      bidCents: cents,
      buyerId: org('anthropic.com')
    });
    openTalks(p.id, 'Talks');
    await pass(1);
    askOwnBoard(p.id);
    expect(getPursuit(p.id)!.board).toMatchObject({ status: 'waiting', cents });
    await pass(2);
    return p.id;
  };

  it('lets the seller see its yes, and is not asked a second time', async () => {
    const id = await talks(60 * M);
    expect(getPursuit(id)!.board).toMatchObject({ status: 'approved', finance: 'We can pay it.' });
    expect(situationOf(getPursuit(id)!)).toContain(
      "The buyer's own board has agreed in writing to $60,000,000"
    );
    showFunds(id);
    agree(id, 60 * M);
    await pass(1);
    signAgreement(getPursuit(id)!.letterId!, 'Alex Rivera');
    await pass(30);
    askForContract(id);
    await pass(2);
    const votes = asked.length;
    signAgreement(getPursuit(id)!.contractId!, 'Alex Rivera');
    expect(getPursuit(id)!.approvals[0]).toMatchObject({ kind: 'own', status: 'approved' });
    await settle(id);
    expect(getPursuit(id)!.stage).toBe('closing');
    expect(asked.slice(votes).some((prompt) => prompt.includes('asks for a resolution'))).toBe(false);
  });

  it('keeps to the price it named', async () => {
    verdict = { decision: 'conditions', statement: 'Not a dollar more.', condition: null, upToUsd: 50e6 };
    const id = await talks(60 * M);
    const p = getPursuit(id)!;
    expect(boardAgreed(p, 50 * M)).toBe(true);
    expect(boardAgreed(p, 60 * M)).toBe(false);
    expect(situationOf(p)).not.toContain('50,000,000');
    expect(situationOf(p)).toContain('does not cover $60,000,000');
    // A lower offer within that limit has its yes at once, without giving the limit away.
    const lower = situationOf({ ...p, bidCents: 45 * M });
    expect(lower).toContain('has agreed in writing to $45,000,000');
    expect(lower).not.toContain('50,000,000');
    // Under what the head may decide alone nobody can ask for the board.
    expect(situationOf({ ...p, board: undefined, bidCents: 10 * M })).toContain('no board has to agree');
  });

  it('is not needed for what the head may decide alone', () => {
    const p = startPursuit({
      companyId: org('cohere.com'),
      share: 1,
      bidCents: M,
      buyerId: org('anthropic.com')
    });
    askOwnBoard(p.id);
    expect(getPursuit(p.id)!.board).toBeUndefined();
  });
});

describe('whose turn it is', () => {
  it('can sign a confidentiality agreement that ran out while they were away', async () => {
    const p = startPursuit({ companyId: org('cohere.com'), share: 1, buyerId: org('anthropic.com') });
    openTalks(p.id, 'Talks');
    confidentiality(getPursuit(p.id)!);
    const offers = (): boolean =>
      powersOf(getActor(org('cohere.com'))!, 'talk').some(({ id }) => id === 'send_nda');
    expect(offers()).toBe(false);
    await pass(11);
    expect(situationOf(getPursuit(p.id)!)).toContain('ran out unsigned');
    expect(offers()).toBe(true);
    signAgreement(confidentiality(getPursuit(p.id)!), 'Alex Rivera');
    expect(ndaLapsed(getPursuit(p.id)!)).toBe(false);
    expect(situationOf(getPursuit(p.id)!)).toContain('the buyer has signed it');
  });

  it('never takes its own missing answer for the silence of the buyer', async () => {
    const p = startPursuit({ companyId: org('cohere.com'), share: 1, buyerId: org('anthropic.com') });
    openTalks(p.id, 'Talks');
    addLine(p.id, { from: 'them', text: 'We take it to the board and come back to you.' });
    promise(p.id, 'the decision of the board', 6);
    await pass(12);
    expect(getPursuit(p.id)).toMatchObject({ stage: 'talks', silence: 0 });
  });

  it('knows a promise from a question', () => {
    expect(promises('We will discuss this internally and get back to you by Friday.')).toBe(true);
    expect(promises('We can come back to you with an answer. How would you pay?')).toBe(false);
    expect(promises('Our price is $90 million.')).toBe(false);
  });

  it('notices a letter that the buyer would have written', () => {
    expect(
      wrongVoice('Dear Cohere team,\n\nWe want to buy you.\n\nAlex Rivera', 'Cohere', 'Alex Rivera')
    ).toBe(true);
    expect(wrongVoice('Hi Alex,\n\nThank you.\n\nCorporate Development', 'Cohere', 'Alex Rivera')).toBe(
      false
    );
    expect(wrongVoice('Alex, no.', 'Cohere', 'Alex Rivera')).toBe(false);
  });
});

describe('an offer by mail', () => {
  const letter = (to: string, subject: string, text: string): Email =>
    ({
      id: 'm1',
      threadId: 't1',
      from: { name: 'Alex Rivera', email: 'a@b.c' },
      to: [{ name: '', email: to }],
      subject,
      text,
      provenance: 'player',
      folder: 'sent',
      at: now
    }) as never;

  it('is told from an order', () => {
    const names = ['Cohere', 'cohere.com'];
    for (const yes of [
      'We want to acquire Cohere for $6 billion.',
      'Proposal to buy 30% of Cohere',
      'Anthropic would like to buy your company.',
      'We are interested in the acquisition of Cohere, all of it.'
    ])
      expect(wantsToBuy(yes, names), yes).toBe(true);
    for (const no of [
      'We want to buy Cohere API credits.',
      'We would like to purchase the Cohere Enterprise plan for your company.',
      "How do I buy your company's product?",
      'We do not want to acquire Cohere.',
      'I bought it last year.'
    ])
      expect(wantsToBuy(no, names), no).toBe(false);
  });

  it('reads price and part', () => {
    expect(priceIn('We offer $6.5 billion in cash.')).toBe(6500 * M);
    expect(priceIn('We offer $6bn and could pay $7bn.')).toBeUndefined();
    expect(shareIn('a 30% stake')).toBe(0.3);
    expect(shareIn('all of it')).toBe(1);
  });

  it('knows an offer for a company nobody has met yet', () => {
    const says = (text: string): boolean =>
      readsAsOffer(letter('partnerships@stability.ai', 'Hello', text), 'partnerships@stability.ai');
    expect(says('We would like to acquire Stability AI, all of it, for $900 million.')).toBe(true);
    expect(says('We would like to buy a licence from Stability AI.')).toBe(false);
  });

  it('opens a deal in the conversation it was written in', async () => {
    expect(
      offerByMail(
        letter('support@cohere.com', 'Offer', 'We want to acquire Cohere for $6 billion.'),
        'support@cohere.com'
      )
    ).toBe(true);
    const p = pursuitOf(org('cohere.com'))!;
    expect(p).toMatchObject({ bidCents: 6000 * M, share: 1, thread: { id: 't1', subject: 'Offer' } });
    expect(
      offerByMail(letter('support@cohere.com', 'Hello', 'Is your API down?'), 'support@cohere.com')
    ).toBe(true);
    expect(
      offerByMail(
        { ...letter('info@mistral.ai', 'Hi', 'Is your API down?'), threadId: 't2' },
        'info@mistral.ai'
      )
    ).toBe(false);
  });
});

describe('an order to the staff', () => {
  const told = async (text: string): Promise<string> => {
    const power = powersOf(getActor(org('anthropic.com'))!).find(({ id }) => id === 'offer_for_company')!;
    return String(await power.run({ text } as never));
  };

  it('writes to the owners in the name of the company', async () => {
    expect(await told('Cohere\nletter: Anthropic would like to buy Cohere.\nprice: $6 billion')).toContain(
      'needs the yes of the board'
    );
    expect(pursuitOf(org('cohere.com'))).toMatchObject({
      bidCents: 6000 * M,
      buyer: { companyId: org('anthropic.com') }
    });
    expect(await told('Cohere\nprice: 7bn')).toMatch(NOT_DONE);
    expect(await told('Anthropic')).toMatch(NOT_DONE);
  });

  it('reads what people write for a price', () => {
    expect(dollars('$6 billion')).toBe(6e9);
    expect(dollars('250,000 dollars')).toBe(250_000);
    expect(dollars('1.5m')).toBe(1.5e6);
    expect(dollars('none named')).toBeUndefined();
  });
});

it('a founder who writes can put the own company up, and talks go on in that conversation', async () => {
  const yann = rememberActor({
    id: 'p:yann',
    kind: 'persona',
    name: 'Yann Le Goff',
    real: false,
    simulatable: true,
    handles: { email: 'yann@nordik.example.com' },
    occupation: 'Founder, Nordik Labs',
    bio: '',
    interests: [],
    voice: 'short',
    reach: 10,
    traits: {},
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  } as never);
  const power = (): Power | undefined => powersOf(yann, 'talk').find(({ id }) => id === 'open_sale');
  expect(power()?.allow?.({ text: 'Nordik Labs' } as never)).not.toBe(true);
  const json = vi.mocked(brain.json).getMockImplementation()!;
  vi.mocked(brain.json).mockImplementation(async (request) =>
    request.task === 'market.listings' ? (FILE as never) : json(request)
  );
  await power()!.run({ text: 'Nordik Labs', amount: 4_000_000 } as never, { at: now });
  await pass(1);
  const p = pursuitOf('p:yann')!;
  expect(p).toMatchObject({ name: 'Nordik Labs', direct: true, askCents: 4 * M });
  expect(power()).toBeUndefined();
});

describe('without a website', () => {
  it('a listed company still answers by mail, through the desk of the adviser', () => {
    const p = startPursuit({ companyId: 'stock:ZZZQ', share: 1, buyerId: org('anthropic.com') });
    expect(officeOf(p).email).toMatch(/^desk\+.+@fairbairnvale\.com$/);
  });
});
