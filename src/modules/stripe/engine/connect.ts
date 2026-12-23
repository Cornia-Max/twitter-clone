import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { openUrl } from '@/os/api';
import { offerConnection } from '@/world/connect';
import { plansWords, PLANS_FILE, priceVariable, readPlans } from '@/world/connect/plans';
import { openDoor } from '@/world/hands';
import { signUp } from './account';
import { sendWhatIsOnFile } from './on-file';
import { createEndpoint } from './api/account-api';
import { currentCompany } from '@/world/company';
import { playerEmail } from '@/world/comms';
import { callAsMerchant } from './api/server';
import { createPrice, createProduct, updatePrice, updateProduct } from './catalog';
import { createKey, expireKey, findKey } from './keys';
import { changeMerchant, dev, getMerchant, stripe } from './state';
import type { Connector, NeedKey, Site } from '@/contracts/connect';
import type { Unsubscribe } from '@/contracts/common';
import type { ApiKey, Price } from './types';

/* Connects a project to the player's Stripe account: a key that can do no more than the site needs, the plans of the site as
   products, and an address where Stripe reports payments. */

/** What a shop with subscriptions does at Stripe, and nothing else: no payouts, no refunds, no balance. */
const SCOPES: ApiKey['scopes'] = {
  'Checkout Sessions': 'write',
  Customers: 'write',
  Subscriptions: 'write',
  Invoices: 'read',
  Prices: 'write',
  Products: 'write',
  PaymentIntents: 'write'
};
const EVENTS = [
  'checkout.session.completed',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed'
];

const isLive = (): boolean => {
  const merchant = getMerchant();
  return merchant?.status === 'active' && !merchant.hold?.charges;
};

/** Where the site listens to Stripe. Nothing for a site that only sends people to the checkout. */
function listensAt(site: Site): string | undefined {
  // One route for everything about payments, as v0 writes it.
  if (site.file('/app/api/billing/[action]/route.ts') !== undefined) return '/api/billing/webhook';
  if (site.file('/app/api/shop/[action]/route.ts') !== undefined) return '/api/shop/webhook';
  const found = [
    '/app/api/billing/webhook/route.ts',
    '/app/api/webhooks/stripe/route.ts',
    '/app/api/webhook/route.ts',
    '/app/api/stripe/webhook/route.ts',
    '/src/app/api/webhook/route.ts',
    '/src/app/api/webhooks/stripe/route.ts',
    '/src/app/api/stripe/webhook/route.ts',
    '/api/webhook.js',
    '/api/webhook.ts',
    '/api/stripe-webhook.js',
    '/pages/api/webhook.ts',
    '/pages/api/webhooks/stripe.ts'
  ].find((path) => site.file(path) !== undefined);
  if (found) return found.replace(/^(\/src)?(\/app|\/pages)?/, '').replace(/(\/route)?\.\w+$/, '');
  return site.names.some((name) => /WEBHOOK|WHSEC/.test(name) && connector.reads(name))
    ? '/api/webhook'
    : undefined;
}

/** The price of a plan at Stripe. The same plan asked for twice is the same product; a new amount is a new price of it. */
function priceFor(
  site: Site,
  live: boolean,
  plan: { key: string; name: string; description: string },
  wanted: { key: string; amountCents: number; interval: 'month' | 'year' | 'week' | 'once' }
): Price {
  const mine = { site: site.projectId, plan: plan.key };
  const product =
    Object.values(stripe.get().products).find(
      (p) => p.live === live && p.active && p.metadata.site === mine.site && p.metadata.plan === mine.plan
    ) ??
    createProduct(live, {
      name: `${site.name} ${plan.name}`,
      description: plan.description,
      metadata: mine
    });
  if (product.name !== `${site.name} ${plan.name}`)
    updateProduct(product.id, { name: `${site.name} ${plan.name}` });
  const lookupKey = `${site.projectId}_${wanted.key}`;
  const interval = wanted.interval === 'once' ? 'one_time' : wanted.interval;
  const before = Object.values(stripe.get().prices).filter(
    (p) => p.productId === product.id && p.active && p.lookupKey === lookupKey
  );
  const same = before.find((p) => p.amountCents === wanted.amountCents && p.interval === interval);
  for (const old of before) if (old !== same) updatePrice(old.id, { active: false, lookupKey: undefined });
  const price =
    same ??
    createPrice(live, product.id, {
      amountCents: wanted.amountCents,
      interval,
      lookupKey,
      nickname: plan.name,
      metadata: mine
    });
  if (!product.defaultPriceId) updateProduct(product.id, { defaultPriceId: price.id }, true);
  return price;
}

/** What the account was set up for: other plans, another address or live instead of test payments make it out of date. */
const setupOf = (site: Site): string =>
  hash(
    `${isLive()}|${site.address}${listensAt(site) ?? ''}|${site.file(PLANS_FILE) ?? ''}${
      loosePrices(site).length ? `|${offered(isLive())[0]?.id ?? ''}` : ''
    }`
  ).toString(36);

/** Price variables in code nobody described in a plans file. */
function loosePrices(site: Site): string[] {
  const described = readPlans(site.file(PLANS_FILE)).flatMap(({ prices }) =>
    prices.map(({ key }) => priceVariable(key))
  );
  return site.names.filter(
    (name) => /PRICE/.test(name) && connector.reads(name) && !described.includes(name)
  );
}

const offered = (live: boolean): Price[] =>
  Object.values(stripe.get().prices).filter((p) => p.live === live && p.active && p.interval !== 'metered');

const connector: Connector = {
  id: 'stripe',
  name: 'Stripe',
  brand: 'stripe',
  what: 'Payments and subscriptions',
  order: 20,
  reads: (name) => /STRIPE|(^|_)PRICE_ID/.test(name),
  wanted: ({ names }) => names.some((name) => /STRIPE/.test(name)),
  keys(site) {
    const names = site.names.filter((name) => connector.reads(name));
    const plans = readPlans(site.file(PLANS_FILE));
    const keys: NeedKey[] = [
      {
        name: names.find((name) => /SECRET_KEY|API_KEY/.test(name)) ?? 'STRIPE_SECRET_KEY',
        label: 'Secret key',
        example: 'sk_test_…',
        secret: true,
        where: 'https://dashboard.stripe.com/apikeys'
      }
    ];
    const publishable = names.find((name) => /PUBLISHABLE/.test(name));
    if (publishable)
      keys.push({
        name: publishable,
        label: 'Publishable key',
        example: 'pk_test_…',
        secret: false,
        where: 'https://dashboard.stripe.com/apikeys'
      });
    const webhook = names.find((name) => /WEBHOOK|WHSEC/.test(name));
    if (webhook)
      keys.push({
        name: webhook,
        label: 'Webhook signing secret',
        example: 'whsec_…',
        secret: true,
        optional: true,
        where: 'https://dashboard.stripe.com/webhooks'
      });
    for (const { name, prices } of plans)
      for (const price of prices)
        keys.push({
          name: priceVariable(price.key),
          label: `Price of ${name}${prices.length > 1 ? ` (${price.interval === 'once' ? 'once' : `${price.interval}ly`})` : ''}`,
          example: 'price_…',
          secret: false,
          optional: true,
          where: 'https://dashboard.stripe.com/products'
        });
    for (const name of loosePrices(site))
      keys.push({
        name,
        label: 'Price',
        example: 'price_…',
        secret: false,
        where: 'https://dashboard.stripe.com/products'
      });
    return keys;
  },
  problem(name, value) {
    if (/WEBHOOK|WHSEC/.test(name))
      return /^whsec_\w{16,}$/.test(value) ? null : 'A signing secret begins with whsec_.';
    if (/PRICE/.test(name)) return /^price_\w{8,}$/.test(value) ? null : 'A price id begins with price_.';
    if (/PUBLISHABLE/.test(name))
      return /^pk_(test|live)_\w{20,}$/.test(value)
        ? null
        : 'A publishable key begins with pk_test_ or pk_live_.';
    if (/^pk_/.test(value)) return 'That is the publishable key. This field needs the secret one, sk_…';
    if (!/^(sk|rk)_(test|live)_/.test(value)) return 'A secret key begins with sk_test_ or sk_live_.';
    const key = findKey(value);
    if (key === 'expired') return 'Stripe says this key has expired.';
    return key ? null : 'Stripe does not know this key. Copy it again, with every character.';
  },
  account() {
    const merchant = getMerchant();
    if (!merchant) return null;
    if (isLive()) return { name: merchant.name, why: 'your company account, it takes live payments' };
    return {
      name: merchant.name,
      why: 'your only Stripe account',
      limit: merchant.hold?.charges
        ? 'Stripe holds payments of this account, so the site takes test payments only.'
        : 'Test mode: Stripe takes real payments once your account is activated.'
    };
  },
  open: {
    text: 'You have no Stripe account yet.',
    label: 'Open a Stripe account',
    run: () => openUrl('https://dashboard.stripe.com/register', { preferApp: true }),
    async make(site) {
      const mine = playerEmail();
      if (!mine) throw new Error('You need an email address first.');
      await signUp({ email: mine.email, name: currentCompany()?.name ?? mine.name });
      // Buyers read this name above the price. The name of the site means more to them than "Alex's business".
      if (site && !currentCompany()) changeMerchant((m) => void (m.name = site.name));
    }
  },
  activate: (site) => Promise.resolve(sendWhatIsOnFile(site)),
  async attach(site, earlier) {
    const live = isLive();
    const plans = readPlans(site.file(PLANS_FILE));
    const names = connector.keys(site).map(({ name }) => name);
    const nameOf = (test: RegExp, fallback: string): string =>
      names.find((name) => test.test(name)) ?? fallback;
    const refs: Record<string, string> = { mode: live ? 'live' : 'test', setup: setupOf(site) };
    const env: Record<string, string> = {};

    const old = earlier?.refs.key ? dev.get().keys[earlier.refs.key] : undefined;
    const key =
      old && old.live === live && !old.expiresAt
        ? old
        : createKey(live, 'restricted', `${site.name} (${new URL(site.address).host})`, SCOPES);
    if (old && old !== key && !old.expiresAt) expireKey(old.id);
    refs.key = key.id;
    env[nameOf(/SECRET_KEY|API_KEY/, 'STRIPE_SECRET_KEY')] = key.token;

    const publishable = names.find((name) => /PUBLISHABLE/.test(name));
    const pair = Object.values(dev.get().keys).find((k) => k.live === live && k.kind === 'publishable');
    if (publishable && pair) env[publishable] = pair.token;

    for (const plan of plans)
      for (const price of plan.prices) env[priceVariable(price.key)] = priceFor(site, live, plan, price).id;
    // Code that nobody described: the prices it asks for are the ones the account already has.
    const prices = offered(live);
    for (const name of loosePrices(site)) {
      if (!prices.length || prices.some(({ id }) => id === site.env[name])) continue;
      const wants = name.toLowerCase().split('_').slice(2);
      env[name] = (
        prices.find((p) =>
          wants.some((word) => stripe.get().products[p.productId]?.name.toLowerCase().includes(word))
        ) ?? prices[0]
      ).id;
    }

    const path = listensAt(site);
    if (path) {
      const url = `${site.address}${path}`;
      const endpoint =
        Object.values(dev.get().endpoints).find((e) => e.live === live && e.url === url) ??
        createEndpoint(live, { url, events: EVENTS, description: `${site.name}, connected by Vercel` });
      refs.endpoint = endpoint.id;
      env[nameOf(/WEBHOOK|WHSEC/, 'STRIPE_WEBHOOK_SECRET')] = endpoint.secret;
    } else if (earlier?.refs.endpoint) dev.set((s) => void delete s.endpoints[earlier.refs.endpoint]);
    return { env, detail: plansWords(plans), refs };
  },
  stale: (site, { refs }) => refs.setup !== setupOf(site),
  async check(site) {
    const net = tryService('net');
    const [, secret] =
      Object.entries(site.env).find(([name]) => /STRIPE.*(SECRET_KEY|API_KEY)/.test(name)) ?? [];
    if (!net || !secret) throw new Error('There is no Stripe key in the project.');
    const answer = await net.fetch({
      url: 'https://api.stripe.com/v1/prices?limit=3',
      method: 'GET',
      headers: { authorization: `Bearer ${secret}` },
      body: null,
      origin: 'app'
    });
    if (answer.status !== 200)
      throw new Error(
        (JSON.parse(answer.body) as { error?: { message?: string } }).error?.message ?? 'Stripe said no.'
      );
    const amount = readPlans(site.file(PLANS_FILE)).flatMap(({ prices }) => prices)[0]?.amountCents;
    if (!amount) return 'Stripe answers to the key';
    // Always with Stripe's test card in test mode: a check never moves money.
    const paid = await callAsMerchant(
      false,
      'POST',
      '/v1/payment_intents',
      new URLSearchParams({
        amount: String(amount),
        currency: 'usd',
        payment_method: 'pm_card_visa',
        confirm: 'true',
        description: `${site.name}: connection test`,
        'automatic_payment_methods[enabled]': 'true',
        'automatic_payment_methods[allow_redirects]': 'never'
      }).toString()
    );
    const { status, error } = JSON.parse(paid.body) as { status?: string; error?: { message?: string } };
    if (status !== 'succeeded') throw new Error(error?.message ?? 'The test payment did not go through.');
    return 'test payment went through';
  },
  detach({ refs }) {
    if (refs.key && dev.get().keys[refs.key]) expireKey(refs.key);
    if (refs.endpoint) dev.set((s) => void delete s.endpoints[refs.endpoint]);
  }
};

const SHAPE = /\b(?:(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9]{16,})\b/g;

export const startConnect = (): Unsubscribe[] => [
  offerConnection(connector),
  // Keys never reach Claude, wherever they turn up.
  openDoor({
    service: 'stripe',
    keysIn: (text) =>
      /[sr]k_(live|test)_|whsec_/.test(text)
        ? [...new Set(text.match(SHAPE) ?? [])].map((secret) => {
            const key = findKey(secret);
            const known =
              !!key || Object.values(dev.get().endpoints).some((endpoint) => endpoint.secret === secret);
            return {
              secret,
              shown: `${/^(whsec_|\w+?_(?:live|test)_)/.exec(secret)![0]}…${secret.slice(-4)}`,
              works: known && key !== 'expired',
              what: known
                ? `a key of the Stripe account ${getMerchant()?.name}`
                : 'a key Stripe does not know',
              ...(!known && { unknown: true })
            };
          })
        : [],
    rights: (_actor, keys) => keys.map(({ shown }) => `${shown}, a key for the Stripe API`)
  })
];
