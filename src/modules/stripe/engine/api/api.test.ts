import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { fastForward } from '@/kernel/world';
import { provide } from '@/kernel/services';
import { createAccount } from '@/world/accounts';
import { issueCard, money, openAccount } from '@/world/money';
import { activate, openMerchant } from '../account';
import { balance, settlePayouts } from '../ledger';
import { settle, startStripe } from '..';
import { chargeCard } from '../charge';
import { checkoutPage, pay } from '../buyers';
import { collect } from '../collect';
import { completeSession } from '../checkout';
import { createKey, keysOf } from '../keys';
import { changeMerchant, dev, flows, getMerchant, stripe } from '../state';
import { sign } from '../signature';
import { decodeForm } from './form';
import { handleApi } from './server';
import type { SimRequest, SimResponse } from '@/contracts/web';

vi.mock('@/mirror', () => ({ mirror: { raw: () => Promise.resolve(null) } }));

const hooks: SimRequest[] = [];
let bankId = '';
let cardId = '';

beforeAll(async () => {
  provide('net', {
    handle: () => () => {},
    isUp: () => true,
    fetch: async (request) => {
      hooks.push(request as SimRequest);
      return { status: hooks.length === 1 ? 500 : 200, headers: {}, body: '{"received":true}' };
    }
  });
  startStripe();
  bankId = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Checking',
    balanceCents: 1_000_000
  }).id;
  cardId = issueCard({ accountId: bankId, kind: 'debit', label: 'Debit' }).id;
});

beforeEach(async () => {
  stripe.set((s) => void (s.merchant = null));
  await createAccount({ service: 'stripe', displayName: 'Ann', email: 'ann@example.com' });
  openMerchant({ email: 'ann@example.com', name: 'Ann Lee' });
  changeMerchant((m) => {
    m.activation = { bankAccountId: bankId, legalName: 'Harbor', statementDescriptor: 'HARBOR' };
    m.status = 'review';
  });
  activate();
  hooks.length = 0;
});

interface Body {
  [key: string]: Body;
}
async function call(
  method: string,
  path: string,
  body = '',
  { live = false, key, headers = {} }: { live?: boolean; key?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: Body; raw: SimResponse }> {
  const token = key ?? keysOf(live).find((k) => k.kind === 'secret')!.token;
  const raw = await handleApi({
    url: `https://api.stripe.com/v1/${path}`,
    method,
    headers: { authorization: `Bearer ${token}`, ...headers },
    body: body || null,
    origin: 'terminal'
  });
  return { status: raw.status, body: JSON.parse(raw.body) as Body, raw };
}

describe('request encoding', () => {
  it('reads nested parameters and lists', () => {
    expect(
      decodeForm('line_items[0][price]=p&line_items[0][quantity]=2&expand[]=a&expand[]=b&metadata[order]=7')
    ).toEqual({
      line_items: [{ price: 'p', quantity: '2' }],
      expand: ['a', 'b'],
      metadata: { order: '7' }
    });
    expect(decodeForm('__proto__[x]=1')).toEqual({});
  });
});

describe('authentication', () => {
  it('answers like Stripe without a key, with a wrong one and with basic auth', async () => {
    const none = await handleApi({
      url: 'https://api.stripe.com/v1/balance',
      method: 'GET',
      headers: {},
      body: null,
      origin: 'terminal'
    });
    expect(none.status).toBe(401);
    expect(JSON.parse(none.body).error.message).toMatch(/^You did not provide an API key/);
    const wrong = await call('GET', 'balance', '', { key: 'sk_test_nope1234567890abcdef' });
    expect(wrong.body.error).toMatchObject({
      type: 'invalid_request_error',
      message: expect.stringContaining('Invalid API Key provided: sk_test_')
    });
    const secret = keysOf(false).find((k) => k.kind === 'secret')!.token;
    const basic = await call('GET', 'balance', '', {
      headers: { authorization: `Basic ${btoa(`${secret}:`)}` }
    });
    expect(basic.body).toMatchObject({ object: 'balance', livemode: false });
  });
  it('limits publishable and restricted keys', async () => {
    const pk = keysOf(false).find((k) => k.kind === 'publishable')!.token;
    expect((await call('GET', 'customers', '', { key: pk })).body.error.code).toBe('secret_key_required');
    const rk = createKey(false, 'restricted', 'Reports', { Customers: 'read' }).token;
    expect((await call('GET', 'customers', '', { key: rk })).status).toBe(200);
    expect((await call('POST', 'customers', 'name=x', { key: rk })).status).toBe(403);
  });
});

describe('resources', () => {
  it('creates, pages, expands and reports missing objects', async () => {
    const ids: string[] = [];
    for (const name of ['a', 'b', 'c']) {
      clock.advance(5);
      ids.push(String((await call('POST', 'customers', `name=${name}&email=${name}@example.com`)).body.id));
    }
    expect(ids[0]).toMatch(/^cus_\w{14}$/);
    const first = await call('GET', 'customers?limit=2');
    expect(first.body).toMatchObject({ object: 'list', has_more: true, url: '/v1/customers' });
    const rest = await call('GET', `customers?limit=2&starting_after=${first.body.data[1].id}`);
    expect(rest.body.data[0].id).toBe(ids[0]);
    const missing = await call('GET', 'customers/cus_nope');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toMatchObject({
      code: 'resource_missing',
      param: 'id',
      message: "No such customer: 'cus_nope'"
    });
    const found = await call('GET', `customers/search?query=${encodeURIComponent("email:'b@example.com'")}`);
    expect(found.body.data).toHaveLength(1);
    const product = await call(
      'POST',
      'products',
      'name=Pro&default_price_data[currency]=usd&default_price_data[unit_amount]=2000&default_price_data[recurring][interval]=month&expand[]=default_price'
    );
    expect(product.body.default_price).toMatchObject({
      object: 'price',
      unit_amount: 2000,
      recurring: { interval: 'month' },
      type: 'recurring'
    });
    expect((await call('GET', 'nothing')).body.error.message).toMatch(
      /^Unrecognized request URL \(GET: \/v1\/nothing\)/
    );
  });

  it('charges test cards and declines the ones that decline', async () => {
    const ok = await call(
      'POST',
      'payment_intents',
      'amount=2000&currency=usd&payment_method=pm_card_visa&confirm=true&metadata[a]=1'
    );
    expect(ok.body).toMatchObject({
      object: 'payment_intent',
      status: 'succeeded',
      amount_received: 2000,
      livemode: false,
      metadata: { a: '1' }
    });
    const no = await call(
      'POST',
      'payment_intents',
      'amount=2000&currency=usd&payment_method=pm_card_chargeDeclinedInsufficientFunds&confirm=true'
    );
    expect(no.status).toBe(402);
    expect(no.body.error).toMatchObject({
      type: 'card_error',
      code: 'card_declined',
      decline_code: 'insufficient_funds',
      payment_intent: { status: 'requires_payment_method' }
    });
    expect((await call('POST', 'payment_intents', 'amount=20&currency=usd')).body.error.code).toBe(
      'amount_too_small'
    );
    const refund = await call('POST', 'refunds', `payment_intent=${ok.body.id}&amount=500`);
    expect(refund.body).toMatchObject({ object: 'refund', amount: 500, status: 'succeeded' });
    expect(
      (await call('POST', 'refunds', `payment_intent=${ok.body.id}&amount=5000`)).body.error.message
    ).toMatch(/greater than unrefunded amount/);
  });

  it('replays idempotent requests and refuses changed ones', async () => {
    const headers = { 'Idempotency-Key': 'k1' };
    const one = await call('POST', 'customers', 'name=x', { headers });
    const two = await call('POST', 'customers', 'name=x', { headers });
    expect(two.body.id).toBe(one.body.id);
    expect(two.raw.headers['idempotent-replayed']).toBe('true');
    expect((await call('POST', 'customers', 'name=y', { headers })).body.error.type).toBe(
      'idempotency_error'
    );
  });

  it('asks where the goods go, and tells the shop', async () => {
    const order = (countries: string): string =>
      `mode=payment&success_url=https://a.dev/ok&line_items[0][price_data][currency]=usd&line_items[0][price_data][unit_amount]=1400&line_items[0][price_data][product_data][name]=Tape&line_items[0][quantity]=2&${countries}`;
    const { body } = await call(
      'POST',
      'checkout/sessions',
      order(
        'shipping_address_collection[allowed_countries][0]=US&shipping_address_collection[allowed_countries][1]=CA'
      )
    );
    expect(body).toMatchObject({
      shipping_address_collection: { allowed_countries: ['US', 'CA'] },
      collected_information: null
    });
    completeSession(String(body.id), {
      name: 'Bo',
      email: 'bo@example.com',
      card: { brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030, country: 'US', funding: 'credit' },
      shipping: {
        name: 'Bo Lind',
        address: { line1: '12 Mill Road', city: 'Madison', state: 'WI', zip: '53703', country: 'US' }
      }
    });
    expect((await call('GET', `checkout/sessions/${body.id}`)).body).toMatchObject({
      amount_total: 2800,
      collected_information: {
        shipping_details: { name: 'Bo Lind', address: { line1: '12 Mill Road', postal_code: '53703' } }
      }
    });
    expect(
      (
        await call(
          'POST',
          'checkout/sessions',
          order('shipping_address_collection[allowed_countries][0]=Texas')
        )
      ).body.error.param
    ).toBe('shipping_address_collection[allowed_countries]');
  });

  it('runs a checkout session to the end', async () => {
    const session = await call(
      'POST',
      'checkout/sessions',
      'mode=subscription&success_url=https://a.dev/ok&line_items[0][price_data][currency]=usd&line_items[0][price_data][unit_amount]=900&line_items[0][price_data][recurring][interval]=month&line_items[0][price_data][product_data][name]=Plan&line_items[0][quantity]=1'
    );
    expect(session.body).toMatchObject({
      object: 'checkout.session',
      status: 'open',
      amount_total: 900,
      payment_status: 'unpaid',
      url: expect.stringContaining('https://checkout.stripe.com/c/pay/cs_test_')
    });
    const done = completeSession(String(session.body.id), {
      name: 'Bo',
      email: 'bo@example.com',
      card: { brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030, country: 'US', funding: 'credit' }
    });
    expect(done.ok).toBe(true);
    const after = await call('GET', `checkout/sessions/${session.body.id}?expand[]=subscription`);
    expect(after.body).toMatchObject({
      status: 'complete',
      payment_status: 'paid',
      subscription: { status: 'active' }
    });
    expect((await call('POST', 'checkout/sessions', 'mode=payment')).body.error).toMatchObject({
      code: 'parameter_missing',
      param: 'line_items'
    });
  });
});

describe('live money', () => {
  it('charges the card, keeps the fee and pays the bank', async () => {
    const made = await call(
      'POST',
      'payment_methods',
      (() => {
        const card = money.get().cards[cardId];
        return `type=card&card[number]=${card.pan}&card[exp_month]=${card.expMonth}&card[exp_year]=${card.expYear}&card[cvc]=${card.cvc}`;
      })(),
      { live: true }
    );
    expect(made.body.card.last4).toBe(money.get().cards[cardId].last4);
    const before = money.get().accounts[bankId].balanceCents;
    const paid = await call(
      'POST',
      'payment_intents',
      `amount=10000&currency=usd&payment_method=${made.body.id}&confirm=true`,
      { live: true }
    );
    expect(paid.body.status).toBe('succeeded');
    expect(before - money.get().accounts[bankId].balanceCents).toBe(10_000);
    expect(balance(true)).toMatchObject({ totalCents: 9_680, availableCents: 0, pendingCents: 9_680 });
    const merchant = getMerchant()!;
    expect(money.get().accounts[merchant.moneyAccountId!].balanceCents).toBe(9_680);
    await fastForward(15 * DAY);
    settlePayouts(clock.now());
    expect(money.get().accounts[merchant.moneyAccountId!].balanceCents).toBe(0);
    expect(money.get().accounts[bankId].balanceCents).toBe(before - 10_000 + 9_680);
  });

  it('never lets a real card number through or a test card into live mode', async () => {
    const real = await call(
      'POST',
      'payment_methods',
      'type=card&card[number]=4539578763621486&card[exp_month]=1&card[exp_year]=2030&card[cvc]=123',
      { live: true }
    );
    expect(real.status).toBe(400);
    expect(JSON.stringify(dev.get().logs)).not.toContain('4539578763621486');
    const test = await call(
      'POST',
      'payment_methods',
      'type=card&card[number]=4242424242424242&card[exp_month]=1&card[exp_year]=2030&card[cvc]=123',
      { live: true }
    );
    expect(test.body.error.decline_code).toBe('live_mode_test_card');
  });

  it('books a batch of website sales once and renews them later', async () => {
    const product = await call(
      'POST',
      'products',
      'name=Pro&default_price_data[currency]=usd&default_price_data[unit_amount]=2000&default_price_data[recurring][interval]=month',
      { live: true }
    );
    const price = String(product.body.default_price);
    const at = clock.now();
    const sale = { amountCents: 6_000, payments: 3, description: 'Pro', ref: `web:p1:${price}:${at}`, at };
    const sum = balance(true).totalCents;
    expect(collect(sale)).toBe(true);
    expect(collect(sale)).toBe(true);
    expect(balance(true).totalCents - sum).toBeGreaterThan(5_600);
    expect(balance(true).totalCents - sum).toBeLessThan(5_800);
    const mine = () => Object.values(flows.get().subscriptions).filter((s) => s.priceId === price);
    expect(mine().map((s) => s.status)).toEqual(['active', 'active', 'active']);
    clock.advance(32 * DAY);
    settle(clock.now());
    const after = mine();
    expect(after).toHaveLength(3);
    for (const { status, periodEnd } of after)
      expect(status === 'active' ? periodEnd > clock.now() : ['past_due', 'canceled'].includes(status)).toBe(
        true
      );
  });

  it('lets people pay on a payment page with their own card, but not in test mode', async () => {
    const session = async (live: boolean): Promise<string> => {
      const made = await call(
        'POST',
        'checkout/sessions',
        'mode=subscription&success_url=https://a.dev/ok?s={CHECKOUT_SESSION_ID}&metadata[plan]=pro&line_items[0][price_data][currency]=usd&line_items[0][price_data][unit_amount]=900&line_items[0][price_data][recurring][interval]=month&line_items[0][price_data][product_data][name]=Plan&line_items[0][quantity]=1',
        { live }
      );
      return String(made.body.url);
    };
    const buyer = { seed: 'somebody', name: 'Ada Byrne', email: 'ada@example.com', via: 'google.com' };
    const url = await session(true);
    expect(checkoutPage(url)).toMatchObject({
      live: true,
      amountCents: 900,
      interval: 'month',
      name: 'Plan'
    });
    const paid = pay(url, buyer, clock.now());
    expect(paid).toMatchObject({ ok: true, amountCents: 900 });
    expect(paid.returnUrl).toMatch(/^https:\/\/a\.dev\/ok\?s=cs_live_/);
    expect(Object.values(flows.get().customers).find(({ seed }) => seed === 'somebody')).toMatchObject({
      name: 'Ada Byrne',
      via: 'google.com',
      thinksAt: expect.any(Number)
    });
    expect(pay(url, buyer, clock.now()).ok).toBe(false);
    expect(pay(await session(false), buyer, clock.now()).message).toMatch(/test mode/);
  });

  it('refuses sales before activation', () => {
    changeMerchant((m) => void (m.status = 'review'));
    expect(
      collect({ amountCents: 100, payments: 1, description: 'x', ref: 'web:a:b:1', at: clock.now() })
    ).toBe(false);
  });
});

describe('webhooks', () => {
  it('signs events and tries again after a failure', async () => {
    const made = await call(
      'POST',
      'webhook_endpoints',
      'url=https://shop.dev/api/hook&enabled_events[]=customer.created'
    );
    expect(made.body.secret).toMatch(/^whsec_/);
    expect(
      (await call('POST', 'webhook_endpoints', 'url=http://localhost:3000/x&enabled_events[]=*')).body.error
        .message
    ).toMatch(/publicly accessible/);
    await call('POST', 'customers', 'name=Hook');
    await vi.waitFor(() => expect(dev.get().deliveries).toHaveLength(1));
    const [request] = hooks;
    const header = request.headers['stripe-signature'];
    const t = Number(/t=(\d+)/.exec(header)?.[1]);
    expect(header).toBe(await sign(request.body!, String(made.body.secret), t));
    expect(JSON.parse(request.body!)).toMatchObject({
      object: 'event',
      type: 'customer.created',
      data: { object: { name: 'Hook' } }
    });
    expect(dev.get().deliveries[0]).toMatchObject({ status: 500, attempt: 1 });
    await fastForward(10 * 60_000);
    await vi.waitFor(() => expect(dev.get().deliveries).toHaveLength(2));
    expect(dev.get().deliveries[0]).toMatchObject({ status: 200, attempt: 2, nextAt: undefined });
  });
});

describe('payments typed in by the merchant', () => {
  const card = {
    brand: 'visa',
    last4: '4242',
    expMonth: 12,
    expYear: 2034,
    country: 'US',
    funding: 'debit'
  } as const;
  it('need no customer, and a tap costs less than a typed number', () => {
    const typed = chargeCard({ live: true, amountCents: 10_000, description: '', card, source: { cardId } });
    const tapped = chargeCard({
      live: true,
      amountCents: 10_000,
      description: '',
      card,
      source: { cardId },
      inPerson: true
    });
    expect(typed).toMatchObject({ status: 'succeeded', name: '', email: '', feeCents: 320 });
    expect(tapped.feeCents).toBe(275);
  });
});
