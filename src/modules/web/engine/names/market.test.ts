import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { createAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { setMethodOnFile } from '@/world/methods';
import { money, openAccount } from '@/world/money';
import { acquireDomain, checkDomain, ownedDomain, route, startDomains } from '../domains';
import { net } from '../net';
import { web } from '../state';
import { allowIp, apiSettings, startApi, switchApi } from './api';
import {
  auctionOf,
  join,
  leaderOf,
  leastBid,
  openAuctions,
  placeBid,
  priceNow,
  raise,
  startAuctions,
  stepAt
} from './auctions';
import { startContact, verifyContact } from './contact';
import { hacksOf } from './ideas';
import { startMoves } from './moves';
import { redirectTo, startRedirects, stopRedirect } from './redirects';
import { answerSuitor, sellName, startSales, unlist } from './sales';
import { names } from './state';
import type { ConverseRequest, ConverseResult } from '@/contracts/actors';
import type { Auction } from './state';

const say = vi.hoisted(() => vi.fn<(request: ConverseRequest) => Promise<ConverseResult>>());
const cast = vi.hoisted(() => vi.fn());
vi.mock('@/mirror', () => ({
  mirror: {
    domain: (name: string) => Promise.resolve({ registered: name !== 'free.com' }),
    raw: () => Promise.resolve(null)
  }
}));
vi.mock('@/brain', async (original) => ({ ...(await original<object>()), brain: { json: cast } }));
vi.mock('@/world/actors', async (original) => ({ ...(await original<object>()), converse: say }));

let source: { accountId: string };
const balance = (): number => money.get().accounts[source.accountId].balanceCents;
const pass = async (ms: number, step = ms): Promise<void> => {
  for (let left = ms; left > 0; left -= step) {
    clock.advance(Math.min(step, left));
    for (let i = 0; i < 5; i++) {
      runDueTasks(clock.now());
      await new Promise((done) => setTimeout(done, 0));
    }
  }
};
const own = (name: string): string => acquireDomain(name, { autoRenew: false, privacy: true }).id;

startDomains();
startMoves();
startAuctions();
startSales();
startRedirects();
startApi();
startContact();

beforeEach(() => {
  names.set((s) =>
    Object.assign(s, { holders: {}, talks: {}, moves: {}, gone: {}, auctions: {}, sales: {}, redirects: {} })
  );
  web.set((s) => Object.assign(s, { domains: {}, stale: {}, projects: {} }));
  source = {
    accountId: openAccount({
      institution: 'Bank',
      name: 'Test',
      kind: 'checking',
      balanceCents: 500_000_000
    }).id
  };
  cast.mockReset().mockResolvedValue({ bidders: [], buyers: [] });
  say.mockReset();
});

const lot = (more: Partial<Auction> = {}): Auction => ({
  name: 'silver.com',
  startsAt: 0,
  endsAt: DAY,
  startCents: 5000,
  worthCents: 100_000,
  bids: [],
  limits: {},
  rivals: [],
  ...more
});

describe('the law of the auction', () => {
  it('bids one step above the second, up to the limit', () => {
    let a = raise(lot(), 'a', 50_000, 1);
    expect(priceNow(a)).toBe(5000);
    a = raise(a, 'b', 20_000, 2);
    expect(leaderOf(a)).toBe('a');
    expect(priceNow(a)).toBe(20_000 + stepAt(20_000));
    a = raise(a, 'b', 80_000, 3);
    expect(leaderOf(a)).toBe('b');
    expect(priceNow(a)).toBe(50_000 + stepAt(50_000));
    // Nobody bids against themselves.
    expect(priceNow(raise(a, 'b', 900_000, 4))).toBe(priceNow(a));
    // Between equal limits the earlier one leads.
    expect(leaderOf(raise(a, 'c', 80_000, 5))).toBe('b');
  });

  it('moves the end when a bid comes in the last five minutes', () => {
    expect(raise(lot(), 'a', 9000, DAY - MINUTE).endsAt).toBe(DAY + 4 * MINUTE);
    expect(raise(lot(), 'a', 9000, DAY - HOUR).endsAt).toBe(DAY);
  });

  it('has the same auctions for everybody, with prices that only go up', () => {
    const now = clock.now();
    const all = openAuctions(now);
    expect(all.length).toBeGreaterThan(30);
    expect(all).toEqual(openAuctions(now));
    for (const { bids, endsAt } of all) {
      expect(endsAt).toBeGreaterThan(now);
      expect(bids.map(({ cents }) => cents)).toEqual(bids.map(({ cents }) => cents).sort((a, b) => a - b));
    }
    for (const later of openAuctions(now + DAY)) {
      const before = all.find(({ name }) => name === later.name);
      if (before) expect(priceNow(later)).toBeGreaterThanOrEqual(priceNow(before));
    }
  });
});

describe('bidding', () => {
  const pick = (): Auction => openAuctions(clock.now()).find(({ endsAt }) => endsAt - clock.now() > 2 * DAY)!;

  it('needs access, money and enough', () => {
    const { name } = pick();
    for (const id of Object.keys(money.get().subscriptions))
      money.set((s) => void delete s.subscriptions[id]);
    expect(placeBid(name, 100_000_000, source)).toContain('access');
    expect(join(source)).toBeNull();
    expect(placeBid(name, 1, source)).toContain('least');
    expect(placeBid(name, 900_000_000_000, source)).toContain('not enough');
  });

  it('wins, pays and gets the name', async () => {
    const { name, endsAt } = pick();
    expect(placeBid(name, 90_000_000, source)).toBeNull();
    expect(leaderOf(auctionOf(name, clock.now())!)).toBe('me');
    const before = balance();
    await pass(endsAt - clock.now() + HOUR, 2 * HOUR);
    const done = auctionOf(name, clock.now())!;
    expect(done.result).toBe('won');
    expect(balance()).toBe(before - priceNow(done));
    await pass(DAY);
    expect(ownedDomain(name)).toBeDefined();
  });

  it('loses against somebody who can pay more, and costs nothing', async () => {
    cast.mockResolvedValue({ bidders: [{ who: 'A shop.', limit_usd: 1e9, manner: 'steady' }] });
    const { name, endsAt } = pick();
    const least = leastBid(auctionOf(name, clock.now())!);
    expect(placeBid(name, least + 1000, source)).toBeNull();
    const before = balance();
    await pass(endsAt - clock.now() + 2 * HOUR, HOUR);
    expect(auctionOf(name, clock.now())!.result).toBe('lost');
    expect(balance()).toBe(before);
    expect(ownedDomain(name)).toBeUndefined();
  });
});

describe('selling', () => {
  const buyer = (limit: number, opens = limit, hours = 5): object => ({
    who: 'Runs a bakery.',
    occupation: 'baker',
    voice: 'kind',
    limit_usd: limit,
    opens_usd: opens,
    message: 'We would love it.',
    after_hours: hours,
    manner: 'steady'
  });

  it('sells at the price on the label and pays out without the commission', async () => {
    const domainId = own('breadhouse.com');
    cast.mockResolvedValue({ buyers: [buyer(3000)] });
    const before = balance();
    expect(sellName({ domainId, kind: 'price', cents: 200_000, accountId: source.accountId })).toBeNull();
    await pass(6 * HOUR, HOUR);
    expect(names.get().sales['breadhouse.com']).toMatchObject({ stage: 'sold', soldCents: 200_000 });
    expect(ownedDomain('breadhouse.com')).toBeUndefined();
    expect((await checkDomain('breadhouse.com')).available).toBe(false);
    await pass(2 * DAY);
    expect(balance()).toBe(before + 180_000);
  });

  it('bargains with somebody who offers less', async () => {
    await createAccount({ service: 'google', displayName: 'Me', email: 'me@gmail.com' });
    const domainId = own('breadhouse.com');
    cast.mockResolvedValue({ buyers: [buyer(1500, 400)] });
    sellName({ domainId, kind: 'offers', accountId: source.accountId });
    await pass(6 * HOUR, HOUR);
    expect(mail.get().items.some(({ subject }) => subject.startsWith('Offer for breadhouse.com'))).toBe(true);
    const { id } = names.get().sales['breadhouse.com'].suitors[0];
    expect(answerSuitor('breadhouse.com', id, 'It is worth more.', 120_000)).toBeNull();
    say.mockResolvedValue({
      decision: 'reply',
      delayMs: HOUR,
      messages: ['Alright.'],
      actions: [{ abilityId: 'pay_price', args: {} }]
    });
    await pass(4 * HOUR, HOUR);
    expect(names.get().sales['breadhouse.com']).toMatchObject({ stage: 'sold', soldCents: 120_000 });
  });

  it('sells by auction to whoever bids most', async () => {
    const domainId = own('breadhouse.com');
    cast.mockResolvedValue({ buyers: [buyer(900), buyer(600)] });
    sellName({ domainId, kind: 'auction', cents: 1000, days: 3, accountId: source.accountId });
    await pass(3 * DAY + 6 * HOUR, HOUR);
    const { stage, soldCents = 0 } = names.get().sales['breadhouse.com'];
    expect(stage).toBe('sold');
    expect(soldCents).toBeGreaterThan(55_000);
    expect(soldCents).toBeLessThanOrEqual(90_000);
  });

  it('keeps a name nobody wants, and lets it be taken back', async () => {
    const domainId = own('zxqv-4711.com');
    sellName({ domainId, kind: 'auction', cents: 1000, days: 1, accountId: source.accountId });
    await pass(DAY + HOUR);
    expect(names.get().sales['zxqv-4711.com'].stage).toBe('ended');
    expect(ownedDomain('zxqv-4711.com')).toBeDefined();
    sellName({ domainId, kind: 'price', cents: 1000, accountId: source.accountId });
    expect(unlist('zxqv-4711.com')).toBeNull();
    expect(names.get().sales['zxqv-4711.com'].stage).toBe('ended');
  });
});

describe('redirects and the API', () => {
  it('sends a domain on to another address', async () => {
    own('corxmail.com');
    expect(redirectTo('corxmail.com', 'not an address', true)).toBeTruthy();
    expect(redirectTo('corxmail.com', 'corxmail.com', true)).toContain('itself');
    expect(redirectTo('corxmail.com', 'example.org/shop', true)).toBeNull();
    await pass(2 * DAY);
    const ask = (): ReturnType<typeof net.fetch> =>
      net.fetch({ url: 'http://corxmail.com/', method: 'GET', headers: {}, body: null, origin: 'terminal' });
    expect(await ask()).toMatchObject({ status: 301, headers: { location: 'https://example.org/shop' } });
    stopRedirect('corxmail.com');
    await pass(2 * DAY);
    await expect(ask()).rejects.toThrow();
  });

  it('answers programs in XML, and only the right ones', async () => {
    await createAccount({ service: 'namecheap', displayName: 'Me', username: 'me', email: 'me@gmail.com' });
    setMethodOnFile('namecheap', source);
    own('corxmail.com');
    const call = async (command: string, more = '', key = apiSettings().key): Promise<string> =>
      (
        await net.fetch({
          url: `https://api.namecheap.com/xml.response?ApiUser=me&ApiKey=${key}&UserName=me&ClientIp=203.0.113.7&Command=${command}${more}`,
          method: 'GET',
          headers: {},
          body: null,
          origin: 'terminal'
        })
      ).body;
    expect(await call('namecheap.domains.getList', '', 'x')).toContain('Error Number="1011102"');
    switchApi(true);
    expect(await call('namecheap.domains.getList')).toContain('Invalid request IP: 203.0.113.7');
    expect(allowIp('300.1.1.1', true)).toBeTruthy();
    expect(allowIp('203.0.113.7', true)).toBeNull();
    expect(await call('namecheap.domains.getList')).toContain('Name="corxmail.com"');
    expect(await call('namecheap.domains.check', '&DomainList=free.com,taken.com')).toMatch(
      /Domain="free.com" Available="true"[\s\S]*Domain="taken.com" Available="false"/
    );
    expect(await call('namecheap.domains.create', '&DomainName=free.com&Years=1')).toContain(
      'Registered="true"'
    );
    expect(ownedDomain('free.com')).toBeDefined();
    expect(
      await call(
        'namecheap.domains.dns.setHosts',
        '&SLD=corxmail&TLD=com&HostName1=@&RecordType1=A&Address1=203.0.113.9&TTL1=300&HostName2=@&RecordType2=MX&Address2=mx.example.com&MXPref2=5'
      )
    ).toContain('IsSuccess="true"');
    expect(ownedDomain('corxmail.com')!.dns.map(({ type, value }) => `${type} ${value}`)).toEqual([
      'A 203.0.113.9',
      'MX 5 mx.example.com'
    ]);
    expect(await call('namecheap.domains.dns.getHosts', '&SLD=corxmail&TLD=com')).toContain('MXPref="5"');
    expect(await call('namecheap.domains.getInfo', '&DomainName=other.com')).toContain('2019166');
    expect(await call('namecheap.nothing')).toContain('Status="ERROR"');
  });

  it('takes names off the net while the address of the owner is not confirmed', async () => {
    names.set((s) => void (s.contact = null));
    await createAccount({ service: 'namecheap', displayName: 'Me', username: 'me2', email: 'me2@gmail.com' });
    own('corxmail.com');
    redirectTo('corxmail.com', 'example.org', true);
    await pass(DAY);
    const link = mail
      .get()
      .items.map(({ text }) => /verify\/\?code=(\w+)/.exec(text)?.[1])
      .find(Boolean)!;
    expect(route('corxmail.com')!.addresses).toHaveLength(1);
    await pass(15 * DAY);
    expect(route('corxmail.com')!.addresses).toEqual([]);
    expect(verifyContact('wrong')).toBeTruthy();
    expect(verifyContact(link)).toBeNull();
    expect(route('corxmail.com')!.addresses).toHaveLength(1);
    // Asked once per address, not once per name.
    own('corxmail.net');
    expect(names.get().contact).toMatchObject({ email: 'me2@gmail.com', done: true });
  });

  it('finds endings that finish a word', () => {
    expect(hacksOf('openai')).toContain('open.ai');
    expect(hacksOf('ai')).toEqual([]);
  });
});
