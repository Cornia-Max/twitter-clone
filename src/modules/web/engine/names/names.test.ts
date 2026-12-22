import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { createAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { money, openAccount } from '@/world/money';
import { checkDomain, ownedDomain, startDomains } from '../domains';
import { resolve } from '../resolve';
import { web } from '../state';
import { appraise, askingPrice, delegationOf, labelPrice } from './appraise';
import { startMoves } from './moves';
import { costOf, names } from './state';
import { acceptAsk, answerOwner, makeOffer, payDeal, startTalks, withdraw } from './talks';
import type { ConverseRequest, ConverseResult } from '@/contracts/actors';
import type { Talk } from './state';

const say = vi.hoisted(() => vi.fn<(request: ConverseRequest) => Promise<ConverseResult>>());
const cast = vi.hoisted(() => vi.fn());
vi.mock('@/mirror', () => ({
  mirror: {
    domain: (name: string) =>
      Promise.resolve({
        registered: name !== 'free.com',
        createdAt: Date.UTC(2004, 1, 1),
        nameservers: name === 'listed.com' ? ['ns1.hugedomains.com'] : ['ns1.example.net']
      }),
    raw: () => Promise.resolve(null)
  }
}));
vi.mock('@/brain', async (original) => ({
  ...(await original<object>()),
  brain: { json: cast }
}));
vi.mock('@/world/actors', async (original) => ({
  ...(await original<object>()),
  converse: say
}));

const holder = (more: object = {}): object => ({
  organisation: null,
  who: 'They have had it since 2004.',
  occupation: 'dentist',
  voice: 'short',
  view: 'Likes the name.',
  floor_usd: 4000,
  hope_usd: 9000,
  warmth: 50,
  temper: 50,
  suspicion: 50,
  reliable: 100,
  ...more
});
const says = (text: string, ...actions: [string, number?, string?][]): ConverseResult => ({
  decision: text || actions.length ? 'reply' : 'ignore',
  delayMs: HOUR,
  messages: text ? [text] : [],
  actions: actions.map(([abilityId, amount, words]) => ({ abilityId, args: { amount, text: words } }))
});

let source: { accountId: string };
const balance = (): number => money.get().accounts[source.accountId].balanceCents;
const pass = async (ms: number): Promise<void> => {
  clock.advance(ms);
  for (let i = 0; i < 6; i++) {
    runDueTasks(clock.now());
    await new Promise((done) => setTimeout(done, 1));
  }
};
const offer = (name = 'smith.com', cents = 100_000): Talk => {
  const talk = makeOffer(name, cents, 'Would you sell?', source);
  if (typeof talk === 'string') throw new Error(talk);
  return talk;
};
const now = (talk: Talk): Talk => names.get().talks[talk.id];

startDomains();
startTalks();
startMoves();

beforeEach(() => {
  names.set((s) => Object.assign(s, { holders: {}, talks: {}, moves: {}, credits: 0, gone: {} }));
  web.set((s) => Object.assign(s, { domains: {}, stale: {}, projects: {} }));
  source = {
    accountId: openAccount({
      institution: 'Bank',
      name: 'Test',
      kind: 'checking',
      balanceCents: 5_000_000
    }).id
  };
  cast.mockReset().mockResolvedValue(holder());
  say.mockReset();
});

describe('what a name is worth', () => {
  it('follows length, words and ending', () => {
    expect(appraise('silver.com')).toBeGreaterThan(appraise('silverbridge.com'));
    expect(appraise('corx.com')).toBeGreaterThan(appraise('corx.net') * 3);
    expect(appraise('my-long-name-4u.com')).toBeLessThan(200);
    expect(askingPrice(2731)).toBe(2695);
    expect(askingPrice(123_456)).toBe(125_000);
  });

  it('sees where a name is for sale, and always the same price', () => {
    expect(delegationOf(['ns1.afternic.com'])).toEqual({ market: 'Afternic', parked: true });
    expect(delegationOf(['ns1.bodis.com'])).toEqual({ parked: true });
    expect(delegationOf(['ns1.mydan.com.example.org'])).toEqual({ parked: false });
    expect(labelPrice('listed.com', 'HugeDomains')).toBe(labelPrice('listed.com', 'HugeDomains'));
  });

  it('is told with the search', async () => {
    expect(await checkDomain('smith.com')).toMatchObject({ available: false, taken: true });
    expect((await checkDomain('listed.com')).sale).toMatchObject({ market: 'HugeDomains' });
    expect((await checkDomain('free.com')).taken).toBeUndefined();
  });
});

describe('buying a name from its owner', () => {
  it('goes from the offer to the name in the account', async () => {
    await createAccount({ service: 'google', displayName: 'Me', email: 'me@gmail.com' });
    const talk = offer();
    expect(balance()).toBe(5_000_000 - 1995);
    say.mockResolvedValue(says('Make it 9k.', ['ask_price', 9000, '10']));
    await pass(5 * HOUR);
    await pass(2 * HOUR);
    expect(now(talk)).toMatchObject({ stage: 'open', askCents: 900_000 });
    expect(mail.get().items[0].subject).toContain('Counter-offer for smith.com');

    expect(answerOwner(talk.id, 'Too much.', 600_000)).toBeNull();
    say.mockResolvedValue(says('Fine.', ['accept_offer']));
    await pass(HOUR);
    await pass(2 * HOUR);
    expect(now(talk)).toMatchObject({ stage: 'agreed', agreedCents: 600_000 });

    expect(payDeal(talk.id, source, false, true)).toBeNull();
    expect(payDeal(talk.id, source, false, true)).toBe('There is nothing to pay.');
    expect(balance()).toBe(5_000_000 - 1995 - costOf(600_000).total);
    expect(ownedDomain('smith.com')).toBeUndefined();
    await pass(6 * DAY);
    expect(now(talk).stage).toBe('done');
    expect(ownedDomain('smith.com')).toMatchObject({ registrar: 'Namecheap' });
    expect(resolve('https://smith.com/').kind).not.toBe('external');
  });

  it('takes the price that was asked, but not after its last day', async () => {
    const talk = offer();
    say.mockResolvedValue(says('', ['ask_price', 5000, '3 days']));
    await pass(5 * HOUR);
    await pass(2 * HOUR);
    await pass(4 * DAY);
    expect(acceptAsk(talk.id)).toContain('no longer');
  });

  it('keeps the agreement open when the payment is declined and ends it when nobody pays', async () => {
    const talk = offer('smith.com', 90_000_000);
    say.mockResolvedValue(says('Deal.', ['accept_offer']));
    await pass(5 * HOUR);
    await pass(2 * HOUR);
    expect(payDeal(talk.id, source, false, true)).toContain('not enough');
    expect(now(talk).stage).toBe('agreed');
    await pass(6 * DAY);
    expect(now(talk).stage).toBe('failed');
    expect(ownedDomain('smith.com')).toBeUndefined();
  });

  it('pays back when the owner does not deliver', async () => {
    cast.mockResolvedValue(holder({ reliable: -1000 }));
    let failed = 0;
    for (const name of ['aaa.com', 'bbb.com', 'ccc.com', 'ddd.com', 'eee.com', 'fff.com']) {
      const before = balance();
      const talk = offer(name, 100_000);
      say.mockResolvedValue(says('Ok', ['accept_offer']));
      await pass(5 * HOUR);
      await pass(2 * HOUR);
      payDeal(talk.id, source, false, true);
      await pass(6 * DAY);
      if (now(talk).stage !== 'failed') continue;
      failed++;
      expect(balance()).toBe(before - 1995);
      expect(ownedDomain(name)).toBeUndefined();
    }
    expect(failed).toBeGreaterThan(0);
  });

  it('gives a credit when nobody answers', async () => {
    const talk = offer();
    say.mockResolvedValue(says(''));
    await pass(DAY);
    await pass(7 * DAY);
    expect(now(talk).stage).toBe('silent');
    const before = balance();
    offer('other.com');
    expect(balance()).toBe(before);
    expect(names.get().credits).toBe(0);
  });

  it('forgets an answer to an offer that changed in the meantime', async () => {
    const talk = offer();
    say.mockResolvedValue(says('Deal!', ['accept_offer']));
    await pass(5 * HOUR);
    expect(answerOwner(talk.id, '', 200_000)).toBeNull();
    say.mockResolvedValue(says('And now?'));
    await pass(3 * HOUR);
    expect(now(talk).stage).not.toBe('agreed');
    withdraw(talk.id);
    await pass(DAY);
    expect(now(talk).stage).toBe('withdrawn');
  });
});
