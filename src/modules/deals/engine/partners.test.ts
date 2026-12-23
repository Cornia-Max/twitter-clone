import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { accountsState, createAccount } from '@/world/accounts';
import { actorCard, actors, converse, getActor, rememberActor } from '@/world/actors';
import { agreements, offerAgreement } from '@/world/agreements';
import { deliverEmail, mail } from '@/world/comms';
import { openAccount } from '@/world/money';
import { partners as talks, talkWith } from '@/world/partners';
import { persona } from '@/world/personas';
import { powersOf } from '@/world/powers';
import { settings } from '@/world/settings';
import { partners } from './partners';
import { startDeals } from './start';
import { deals } from './state';
import type { Actor } from '@/contracts/actors';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));
const web = vi.hoisted(() => vi.fn());
vi.mock('@/mirror', () => ({
  mirror: {
    faviconUrl: () => '',
    domain: async () => null,
    wikiSearch: async () => [],
    webSearch: web
  }
}));

interface Request {
  task: string;
  prompt: string;
}
let mind: Record<string, (request: Request) => unknown>;
const callsOf = (task: string): Request[] =>
  json.mock.calls.map(([request]) => request as Request).filter((request) => request.task === task);

/** Some seconds go by: what was decided happens. */
const settle = async (): Promise<void> => {
  clock.advance(10_000);
  for (let i = 0; i < 6; i++) {
    runDueTasks(clock.now());
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const reply = (messages: string[], actions: unknown[] = []) => ({
  decision: messages.length ? 'reply' : 'ignore',
  delayMinutes: 0,
  messages,
  reaction: null,
  memory: null,
  sentimentDelta: 0,
  conduct: 'fine',
  actions
});
const VIEW = {
  who: 'Miss Pat, the owner, alone',
  worth: 'Ten loaves more a day.',
  thinking: 'Flour is dear. Lunch orders would help.'
};

let baker: Actor;
let stop: (() => void)[] = [];

beforeEach(async () => {
  for (const slice of [agreements, mail, accountsState, actors, deals, talks]) slice.reset();
  json.mockReset();
  mind = { 'partners.view': () => VIEW };
  json.mockImplementation(async (request: Request) => {
    const answer = mind[request.task];
    if (!answer) throw new Error(`unexpected call: ${request.task}`);
    return answer(request);
  });
  provide('social', { me: () => undefined, companyAccount: () => undefined } as never);
  await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
  baker = rememberActor({
    ...persona('baker'),
    name: 'Pat Brown',
    handles: { email: 'pat.brown@gmail.com' }
  });
  stop = startDeals();
});
afterEach(() => stop.forEach((off) => off()));

const ask = (text: string, at = clock.now()) =>
  converse({ actorId: baker.id, channel: 'email', transcript: [{ from: 'player', text, at }] });

describe('partners', () => {
  it('sends the words of the player as a mail of their own and lists it as waiting', async () => {
    const text = 'I would like to sell your bread to the offices I work with.';
    expect(await partners.propose({ actorId: baker.id, way: 'email', text })).toEqual({ ok: true });
    const [sent] = mail.get().items;
    expect(sent).toMatchObject({ folder: 'sent', text, to: [{ email: 'pat.brown@gmail.com' }] });
    expect(partners.rows()).toMatchObject([{ actorId: baker.id, state: 'talks', stage: 'waiting' }]);
  });

  it('takes the proposal back when it could not be sent', async () => {
    accountsState.reset();
    const result = await partners.propose({ actorId: baker.id, way: 'email', text: 'Let us work together' });
    expect(result.ok).toBe(false);
    expect(talkWith(baker.id)).toBeUndefined();
  });

  it('never lets a real private person answer', async () => {
    rememberActor({ ...baker, id: 'x:somebody', real: true, simulatable: false });
    expect(partners.ways('x:somebody')).toEqual([]);
    expect((await partners.propose({ actorId: 'x:somebody', way: 'x', text: 'Be my partner' })).ok).toBe(
      false
    );
  });

  it('has them think once, and answer from that view in every app', async () => {
    mind['converse.email'] = () => reply(['How many loaves a day?']);
    mind['converse.x_dm'] = () => reply(['As I said, how many?']);
    await ask('Shall we be partners? I bring your bread to offices.');
    await converse({
      actorId: baker.id,
      channel: 'x_dm',
      transcript: [{ from: 'player', text: 'And?', at: clock.now() }]
    });
    expect(callsOf('partners.view')).toHaveLength(1);
    expect(callsOf('converse.email')[0].prompt).toContain('Flour is dear');
    expect(callsOf('converse.x_dm')[0].prompt).toContain('Flour is dear');
    expect(actorCard(getActor(baker.id)!)).toContain('Miss Pat');
  });

  it('costs nothing extra while nobody speaks of working together', async () => {
    mind['converse.email'] = () => reply(['Hello']);
    await ask('What time do you open?');
    expect(callsOf('partners.view')).toHaveLength(0);
    expect(partners.rows()).toEqual([]);
  });

  it('ends the talks with their reason when they turn it down, and starts again when asked again', async () => {
    mind['converse.email'] = () =>
      reply(['No, sorry.'], [{ id: 'turn_down_partnership', amount: null, text: 'No time for deliveries' }]);
    await ask('Shall we be partners?');
    await settle();
    await settle();
    expect(partners.rows()[0]).toMatchObject({
      state: 'ended',
      stage: 'no',
      why: 'No time for deliveries'
    });
    mind['converse.email'] = () => reply(['Tell me more.']);
    await ask('Partnership again: I would collect the bread myself.', clock.now() + 1);
    expect(talkWith(baker.id)?.over).toBeUndefined();
  });

  it('lets somebody inside look at what was sent, and comes back by itself with a new view', async () => {
    mind['converse.email'] = () =>
      reply(
        ['My husband tastes it tonight.'],
        [{ id: 'look_into_it', amount: null, text: 'The husband tastes the jam' }]
      );
    mind['partners.inside'] = () => ({
      who: 'Pat and Roy',
      worth: 'Two dollars a jar.',
      thinking: 'The jam is good.',
      says: 'Roy ate half the jar. Two dollars each and we do it.',
      delivered: [],
      settles: null
    });
    await ask('Shall we be partners? I left a jar of my jam at the counter.');
    await settle();
    expect(partners.rows()[0].last?.text).toContain('tastes');
    clock.advance(DAY);
    await settle();
    const [back] = mail.get().items;
    expect(back).toMatchObject({
      actorId: baker.id,
      provenance: 'fictional',
      text: expect.stringContaining('half the jar')
    });
    expect(talkWith(baker.id)?.view?.text).toBe('Two dollars a jar. The jam is good.');
    expect(partners.rows()[0]).toMatchObject({
      stage: 'answered',
      last: { text: expect.stringContaining('half the jar') }
    });
  });

  it('comes back when they said they would, even if they forgot to say who looks at it', async () => {
    mind['converse.email'] = () => reply(['Roy is still checking the price of flour. I will let you know.']);
    mind['partners.inside'] = () => ({
      ...VIEW,
      says: 'Flour went up. Two fifty a loaf.',
      delivered: [],
      settles: null
    });
    await ask('Shall we be partners? Twenty loaves a day.');
    clock.advance(DAY);
    await settle();
    expect(callsOf('partners.inside')).toHaveLength(1);
    expect(partners.rows()[0].last?.text).toBe('Flour went up. Two fifty a loaf.');
    clock.advance(9 * DAY);
    await settle();
    expect(callsOf('partners.inside')).toHaveLength(1);
  });

  it('answers once at instant speed, and no answer puts the player off', async () => {
    settings.set((d) => Object.assign(d, { hurry: true, replyAfter: 0 }));
    mind['converse.email'] = () => reply(['Two fifty a loaf, from Monday. Yes?']);
    await ask('Shall we be partners? Twenty loaves a day.');
    await settle();
    expect(powersOf(getActor(baker.id)!, 'talk').map(({ id }) => id)).not.toContain('look_into_it');
    expect(callsOf('converse.email')[0].prompt).toContain('say what came of it');
    expect(callsOf('partners.inside')).toHaveLength(0);

    mind['converse.email'] = () => reply(['Roy will check the oven and we let you know.']);
    const says = ['We will come back to you soon.', 'The oven bakes forty. Two fifty, from Monday.'];
    mind['partners.inside'] = () => ({ ...VIEW, says: says.shift(), delivered: [], settles: null });
    await ask('Can you make forty?', clock.now() + 1);
    clock.advance(DAY);
    await settle();
    await settle();
    expect(callsOf('partners.inside')).toHaveLength(2);
    expect(partners.rows()[0].last?.text).toContain('bakes forty');
    // Nothing new was sent: nobody looks again and nobody writes again.
    clock.advance(9 * DAY);
    await settle();
    expect(callsOf('partners.inside')).toHaveLength(2);
    settings.reset();
  });

  it('asks for a decision after a few messages', async () => {
    mind['converse.email'] = () => reply(['And how big is your van?']);
    const transcript = ['Shall we be partners?', 'Two loaves.', 'A big van.'].map((text, i) => ({
      from: 'player' as const,
      text,
      at: clock.now() + i
    }));
    for (const n of [1, 2, 3])
      await converse({ actorId: baker.id, channel: 'email', transcript: transcript.slice(0, n) });
    await converse({
      actorId: baker.id,
      channel: 'email',
      transcript: [...transcript, { from: 'player', text: 'Well?', at: clock.now() + 9 }]
    });
    expect(callsOf('converse.email')[0].prompt).not.toContain('nothing is decided');
    expect(callsOf('converse.email')[3].prompt).toContain('This answer decides it');
  });

  it('does not let them announce a contract without sending one', async () => {
    const answers = [
      'Agreed. The corrected contract is being sent to you now.',
      'One thing is missing: which days do you deliver?'
    ];
    mind['converse.email'] = () => reply([answers.shift()!]);
    const { messages } = await ask('Shall we be partners? Please send me the contract.');
    expect(callsOf('converse.email')[1].prompt).toContain('sending none');
    expect(messages).toEqual(['One thing is missing: which days do you deliver?']);
  });

  it('does not let them say that a contract was sent when none was', async () => {
    const answers = ['The agreement was sent through DocuSign on Monday. Please look there.', 'Here it is.'];
    mind['converse.email'] = () => reply([answers.shift()!]);
    const { messages } = await ask('Let us be partners. Where is the contract?');
    expect(callsOf('converse.email')[1].prompt).toContain('none lies with the player');
    expect(messages).toEqual(['Here it is.']);
  });

  it('does not let them ask for the money before there is a contract', async () => {
    const answers = [
      'We agree. The contract follows once the money has cleared.',
      'We agree, and here it is.'
    ];
    mind['converse.email'] = () => reply([answers.shift()!]);
    const { messages } = await ask('Let us be partners. I pay on signing.');
    expect(callsOf('converse.email')[1].prompt).toContain('before there is a contract');
    expect(messages).toEqual(['We agree, and here it is.']);
  });

  it('takes a deposit from the account and settles what waited for it', async () => {
    const account = openAccount({
      institution: 'Chase',
      kind: 'checking',
      name: 'Checking',
      balanceCents: 100_00
    });
    const source = { accountId: account.id };
    await partners.propose({ actorId: baker.id, way: 'email', text: 'Partners? Twenty loaves a day.' });
    expect(partners.sendMoney(baker.id, 500_00, source).ok).toBe(false);
    expect(partners.sendMoney(baker.id, 60_00, source)).toEqual({ ok: true });
    mind['partners.inside'] = () => ({
      ...VIEW,
      says: 'It is in. See you at nine.',
      delivered: [],
      settles: 'Pat bakes twenty loaves every weekday, Alex pays cash at nine.'
    });
    mind['deals.handshake'] = () => ({ agreed: false, title: '', text: '', obligations: [] });
    clock.advance(HOUR);
    await settle();
    await settle();
    expect(callsOf('partners.inside')[0].prompt).toContain('$60');
    expect(callsOf('deals.handshake')[0].prompt).toContain('twenty loaves every weekday');
    expect(Object.values(agreements.get().items)).toHaveLength(0);
  });

  it('turns a yes on both sides into a handshake with duties and no envelope', async () => {
    mind['converse.email'] = () =>
      reply(
        ['Deal.'],
        [{ id: 'shake_hands', amount: null, text: 'Alex brings lunch orders, Pat gives 10 percent off' }]
      );
    const duty = {
      afterDuty: null,
      repeat: 'once',
      times: null,
      usd: null,
      provider: null,
      gpu: null,
      quantity: null,
      percent: null,
      what: null,
      dueDays: 7
    };
    mind['deals.handshake'] = () => ({
      agreed: true,
      title: 'Lunch orders',
      text: 'Alex brings lunch orders. Pat gives ten percent off.',
      kind: 'partnership',
      obligations: [
        { ...duty, by: 'player', text: 'Bring the first lunch orders', check: 'other' },
        { ...duty, by: 'them', text: 'Give ten percent off lunch orders', check: 'other' }
      ],
      termDays: null,
      noticeDays: null,
      cureDays: 7,
      damagesPlayerUsd: 900,
      damagesThemUsd: 0,
      confidential: false
    });
    await ask('Yes, ten percent off is fine. Let us be partners.');
    await settle();
    await settle();
    expect(Object.values(agreements.get().items)).toHaveLength(1);
    const [agreement] = Object.values(agreements.get().items);
    expect(agreement).toMatchObject({ handshake: true, status: 'signed', kind: 'partnership' });
    expect(agreement.penaltyCents).toBeUndefined();
    await ask('And how is it going?', clock.now() + 1);
    expect(callsOf('converse.email').at(-1)?.prompt).toMatch(
      /on record[\s\S]*Bring the first lunch orders, open/
    );
    expect(agreement.obligations).toHaveLength(2);
    expect(mail.get().items.some(({ from }) => /docusign/i.test(from.email))).toBe(false);
    expect(deals.get().envelopes).toEqual({});
    expect(partners.rows()[0]).toMatchObject({
      state: 'now',
      youOwe: { text: 'Bring the first lunch orders' },
      theyOwe: { text: 'Give ten percent off lunch orders' }
    });
  });

  it('does not shake on what lies there as a contract already', async () => {
    await partners.propose({ actorId: baker.id, way: 'email', text: 'Partners?' });
    const shake = () => powersOf(getActor(baker.id)!, 'talk').find(({ id }) => id === 'shake_hands')!;
    const deal = { text: 'Alex posts once, Pat pays 130 dollars for it' };
    expect(shake().allow!(deal)).toBe(true);
    offerAgreement({
      kind: 'sponsorship',
      title: 'One post',
      counterpartyId: baker.id,
      counterpartyName: baker.name,
      sentBy: 'counterparty',
      text: 'One post for $130.',
      obligations: [],
      owner: 'deals'
    });
    expect(shake().allow!(deal)).toContain('already');
  });

  it('offers a handshake to people and small shops only, and nothing without a proposal', async () => {
    const giant = rememberActor({
      ...baker,
      id: 'org:giant.com',
      kind: 'org',
      reach: 900_000,
      handles: { email: 'giant.com' }
    });
    const has = (actor: Actor): string[] => powersOf(actor, 'talk').map(({ id }) => id);
    expect(has(baker)).not.toContain('shake_hands');
    await partners.propose({ actorId: baker.id, way: 'email', text: 'Partners?' });
    await partners.propose({ actorId: giant.id, way: 'email', text: 'Partners? Really.' });
    expect(has(getActor(baker.id)!)).toContain('shake_hands');
    expect(has(giant)).not.toContain('shake_hands');
    expect(has(giant)).toContain('turn_down_partnership');
  });

  it('lists what others propose by themselves', () => {
    deliverEmail({
      from: { name: baker.name, email: 'pat.brown@gmail.com' },
      actorId: baker.id,
      subject: 'An idea',
      text: 'I saw your post. Would you like to work together on a stall at the market?',
      category: 'primary',
      provenance: 'fictional',
      at: clock.now()
    });
    expect(partners.rows()).toMatchObject([{ actorId: baker.id, by: 'them', stage: 'answered' }]);
  });

  it('writes to a star at the site that is theirs, not at whatever has their name', async () => {
    const star = rememberActor({
      ...persona('star'),
      id: 'x_star',
      kind: 'public_figure',
      name: 'Star Man',
      real: true,
      handles: { x: 'starman' }
    });
    web.mockResolvedValue([
      { url: 'https://starman.com/', title: 'Salesforce training', snippet: 'We teach teams.', site: '' },
      { url: 'https://starman.store/', title: 'The shop of Star Man', snippet: 'Shirts.', site: '' }
    ]);
    const [hit] = await partners.find('Star Man');
    expect(await hit.pick()).toBe(star.id);
    expect(getActor(star.id)?.handles.email).toBe('business@starman.store');
  });
});
