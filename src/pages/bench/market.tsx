import dealsModule from '@/modules/deals/module';
import google from '@/modules/google/module';
import market from '@/modules/market/module';
import web from '@/modules/web/module';
import { clock, DAY } from '@/kernel/clock';
import { secrets } from '@/world/settings';
import { Bench } from '@/os/bench';
import { charge, credit, money } from '@/world/money';
import { createAccount, currentAccount } from '@/world/accounts';
import { getPlayer, playerName } from '@/world/player';
import { apply, broker, SERVICE } from '@/modules/market/engine/broker';
import { act } from '@/world/actors';
import { signAgreement } from '@/world/agreements';
import { listings, toListing } from '@/modules/market/deals/listings';
import { deals } from '@/modules/market/deals/state';
import { makeOffer, openForSale } from '@/modules/market/deals/own';
import { findOrg, orgActor } from '@/world/orgs';
import { saveCompany } from '@/world/company';

const BOUGHT = [
  { symbol: 'AAPL', name: 'Apple Inc.', shares: 24, price: 271.4, days: 58 },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', shares: 30, price: 178.2, days: 44 },
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', shares: 6.502918, price: 662.31, days: 23 }
];

type Fresh = Parameters<typeof toListing>[0];
const START_UPS: Fresh[] = [
  [
    'Rostera',
    'Shift planning for independent dental clinics',
    'SaaS',
    'Canada',
    2019,
    3,
    214_000,
    96_000,
    2.1,
    187,
    520_000,
    360_000,
    0.94,
    'Rostera plans shifts and holidays for small dental clinics. Clinics find it through two practice software forums and stay for about four years. Billing is monthly by card. A buyer with a sales person could go to veterinary clinics next.',
    'I started a second company and answer tickets at night.',
    'Deputy, When I Work, spreadsheets',
    ['Rails', 'Postgres', 'Stripe', 'Render']
  ],
  [
    'Kelpmark',
    'Watermark and proof galleries for wedding photographers',
    'Shopify app',
    'Portugal',
    2021,
    1,
    61_000,
    44_000,
    -0.6,
    412,
    145_000,
    95_000,
    0.8,
    'A small app that sends proofs with a watermark and takes the final order. One person, about six hours a week. Most customers come from one YouTube review.',
    'New job with a non-compete.',
    'Pixieset, Pic-Time',
    ['Remix', 'SQLite', 'Fly.io']
  ],
  [
    'Tarnhelm',
    'Voice agent that answers calls for plumbers after hours',
    'AI',
    'United States',
    2024,
    4,
    890_000,
    120_000,
    8.4,
    320,
    3_900_000,
    2_800_000,
    0.62,
    'Answers the phone when nobody is in the office, books the visit and texts the plumber. Sold through two wholesalers. Costs of speech models fall every quarter.',
    'The founders disagree about raising money.',
    'Sameday, Rosie',
    ['Python', 'Twilio', 'Postgres', 'Next.js']
  ],
  [
    'Brevine',
    'Import costs for small coffee roasters, worked out per bag',
    'SaaS',
    'Germany',
    2020,
    2,
    132_000,
    71_000,
    1.2,
    96,
    310_000,
    210_000,
    0.97,
    'Roasters type in a contract and see what a bag costs landed in their warehouse. Sold yearly. Very low churn, very small market.',
    'We both became parents.',
    'Cropster, spreadsheets',
    ['Django', 'Vue', 'Hetzner']
  ],
  [
    'Ludomarch',
    'Print-and-play board games with a monthly club',
    'Digital',
    'Poland',
    2018,
    2,
    78_000,
    39_000,
    0.3,
    1_150,
    99_000,
    70_000,
    0.9,
    'Members get a new game every month as a PDF. The catalogue of 61 games is owned outright. Traffic comes from a newsletter with 14,000 readers.',
    'Out of ideas after seven years.',
    'PNP Arcade',
    ['WordPress', 'WooCommerce', 'Mailchimp']
  ]
].map(
  ([
    name,
    headline,
    type,
    country,
    foundedYear,
    team,
    revenueUsd,
    profitUsd,
    growthPercent,
    customers,
    askUsd,
    lowestUsd,
    realRevenueShare,
    description,
    reason,
    competitors,
    techStack
  ]) => ({
    name,
    headline,
    type,
    country,
    foundedYear,
    team,
    revenueUsd,
    profitUsd,
    growthPercent,
    customers,
    askUsd,
    lowestUsd,
    realRevenueShare,
    description,
    reason,
    competitors,
    techStack,
    founderName: 'Mara Lindqvist',
    founderPicture: 'woman',
    founderRole: 'Built it alone, still does support',
    problems: ['one customer pays a fifth of the revenue']
  })
) as Fresh[];

/** `?with=listings` fills the marketplace, `buyer` is signed in there, `?with=company` gives the player a company that somebody wants. */
function extras(): void {
  Object.assign(window, {
    __market: { act, deals, listings, signAgreement, orgId: (key: string) => orgActor(findOrg(key)!).id }
  });
  const wanted = new URLSearchParams(location.search).get('with') ?? '';
  const now = clock.now();
  if (wanted.includes('listings') && !Object.keys(listings.get().items).length)
    listings.set((s) => {
      START_UPS.forEach((fresh, i) => {
        const item = toListing(fresh, now - (i * 2.3 + 0.4) * DAY);
        s.items[item.id] = item;
      });
      s.updatedAt = now;
    });
  if (wanted.includes('company') && !money.get().txns.some(({ ref }) => ref === 'seed:company')) {
    credit({
      accountId: Object.values(money.get().accounts).find((a) => a.kind === 'checking')!.id,
      amountCents: 100,
      merchant: 'Seed',
      category: 'income',
      ref: 'seed:company'
    });
    saveCompany(
      {
        id: 'cmp_seed',
        name: 'Nimbus Labs',
        legalName: 'Nimbus Labs, Inc.',
        type: 'C Corporation',
        state: 'DE',
        status: 'active',
        sector: 'AI software',
        description: 'Small language models that run on a phone.',
        filedAt: now - 200 * DAY,
        incorporatedAt: now - 195 * DAY,
        sharesAuthorized: 10_000_000,
        holders: [
          { name: playerName(), shares: 8_000_000, class: 'common' },
          { name: 'Mira Voss', shares: 1_000_000, class: 'common' }
        ],
        valuationCents: 240_000_000
      },
      'incorporated'
    );
    openForSale('Growing 9% a month with 1,900 paying users. I want to work on something else.', 300_000_000);
    makeOffer(orgActor(findOrg('salesforce.com')!), {
      amount: 1_150_000,
      text: '100%: We have followed Nimbus Labs since spring. The models are fine, the business is not there yet. We offer $1.15 million for all of it, half of what the last round said, because we would rebuild most of the serving code.'
    });
  }
}

/** `?as=new` starts without a broker; otherwise there is an account that has traded for two months. */
async function seed(): Promise<void> {
  extras();
  if (new URLSearchParams(location.search).get('with')?.includes('buyer') && !currentAccount('acquire'))
    await createAccount({
      service: 'acquire',
      displayName: playerName(),
      email: 'alex.rivera@gmail.com',
      password: 'mirrorworld-1'
    });
  // The bench's stand-in key, taken out again: what everything looks like before Claude is connected.
  if (new URLSearchParams(location.search).get('key') === 'none')
    secrets.set((s) => void (s.anthropicKey = ''));
  if (new URLSearchParams(location.search).get('as') === 'new' || broker.get().banks.length) return;
  const now = clock.now();
  const login = await createAccount({
    service: SERVICE,
    displayName: playerName(),
    email: 'alex.rivera@gmail.com',
    password: 'mirrorworld-1'
  });
  const own = apply({
    legalName: playerName(),
    phone: getPlayer()?.phone ?? '',
    birthday: '1994-04-02',
    address: '1180 Folsom St, San Francisco, CA',
    taxId: '4182',
    employment: 'Self-employed',
    experience: 'Not much',
    goal: 'Grow my savings',
    income: '$100,000 – $199,999'
  });
  const bank = Object.values(money.get().accounts).find((a) => a.kind === 'checking');
  if (!own || !bank) return;
  const opened = now - 62 * DAY;
  const at = opened + DAY;
  const cents = 2_500_000;
  broker.set((s) => {
    Object.assign(s.accounts[login.id], { status: 'active', openedAt: opened });
    s.banks = [bank.id];
    s.transfers.push({
      id: 'seed',
      kind: 'deposit',
      method: 'ach',
      bankId: bank.id,
      cents,
      feeCents: 0,
      at,
      settlesAt: at + 4 * DAY,
      status: 'completed'
    });
  });
  money.set((s) => void Object.assign(s.accounts[own.cashId], { status: 'active', openedAt: opened }));
  const deposit = { amountCents: cents, category: 'transfer' as const, at };
  charge({ ...deposit, source: { accountId: bank.id }, merchant: 'ROBINHOOD DES:Funds' });
  credit({ ...deposit, accountId: own.cashId, merchant: 'Deposit' });
  for (const { symbol, name, shares, price, days } of BOUGHT)
    buy(own.cashId, symbol, name, shares, price, now - days * DAY);
}

function buy(
  accountId: string,
  symbol: string,
  name: string,
  shares: number,
  price: number,
  at: number
): void {
  const cents = Math.round(shares * price * 100);
  const id = `seed-${symbol}`;
  charge({
    source: { accountId },
    amountCents: cents,
    merchant: `${name} (${symbol})`,
    memo: `Bought ${shares} shares at $${price}`,
    category: 'investment',
    ref: `order:${id}`,
    at
  });
  broker.set((s) => {
    s.lots.push({ id, symbol, at, shares, costCents: cents });
    s.trades.push({ id, orderId: id, symbol, side: 'buy', at, shares, cents });
    s.orders.push({
      id,
      symbol,
      name,
      side: 'buy',
      type: 'market',
      shares,
      tif: 'gfd',
      extended: false,
      state: 'filled',
      placedAt: at,
      settledAt: at,
      expiresAt: at + DAY,
      closedAt: at,
      fills: [{ at, shares, price, cents }],
      heldCents: 0
    });
  });
}

export default function MarketBench(): React.JSX.Element {
  return <Bench modules={[google, web, dealsModule, market]} seed={seed} />;
}
