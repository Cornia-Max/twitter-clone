import bankModule from '@/modules/bank/module';
import google from '@/modules/google/module';
import outside from '@/modules/outside/module';
import web from '@/modules/web/module';
import * as accounts from '@/modules/bank/engine/accounts';
import * as cards from '@/modules/bank/engine/credit-card';
import * as collections from '@/modules/bank/engine/collections';
import * as fraud from '@/modules/bank/engine/fraud';
import * as insolvency from '@/modules/bank/engine/insolvency';
import * as loans from '@/modules/bank/engine/loans';
import * as payments from '@/modules/bank/engine/payments';
import * as paypal from '@/modules/bank/engine/paypal';
import * as people from '@/modules/bank/engine/people';
import * as taxes from '@/modules/bank/engine/taxes';
import * as course from '@/modules/bank/engine/bankruptcy/course';
import * as petition from '@/modules/bank/engine/bankruptcy/petition';
import { court } from '@/modules/bank/engine/bankruptcy/state';
import { settleBank } from '@/modules/bank/engine';
import { bank } from '@/modules/bank/engine/state';
import { keepOpen } from '@/modules/bank/ui/kit/session';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { Bench, devHandle } from '@/os/bench';
import { createAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { companies, saveCompany } from '@/world/company';
import { charge, credit, debit, money, subscribe } from '@/world/money';
import { persona } from '@/world/personas';
import { player } from '@/world/player';
import type { Txn, TxnCategory } from '@/contracts/money';

const PEOPLE = [
  ['Maya Lindqvist', 'maya.lindqvist@gmail.com'],
  ['Jordan Okafor', 'jordan.okafor@gmail.com'],
  ['Priya Raman', 'priya.raman@outlook.com'],
  ['Tom Becker', 'tom.becker@gmail.com']
];

function friends(): void {
  for (const [name, email] of PEOPLE) {
    const base = persona(`bench:${email}`);
    rememberActor({
      ...base,
      name,
      handles: { ...base.handles, email },
      relation: { ...base.relation, familiarity: 40, sentiment: 30, lastContactAt: clock.now() - DAY }
    });
  }
}

/** Ten months of an ordinary life with a small company. The numbers follow a fixed pattern. */
function life(): void {
  const now = clock.now();
  const start = now - 300 * DAY;
  const r = rng('bank-bench');
  const all = Object.values(money.get().accounts);
  const checking = all.find((a) => a.kind === 'checking')!;
  const freedom = all.find((a) => a.kind === 'credit')!;
  accounts.setAccount(checking.id, { openedAt: start, balanceCents: 1_840_000 });
  accounts.setAccount(freedom.id, { openedAt: start + 6 * DAY });
  bank.set(
    (s) => void (s.cards[freedom.id] = { autopay: 'off', product: 'freedom-unlimited', redeemedPoints: 0 })
  );
  saveCompany({
    id: 'cmp_tidewater',
    name: 'Tidewater',
    legalName: 'Tidewater Labs, Inc.',
    type: 'C Corporation',
    state: 'Delaware',
    status: 'active',
    sector: 'Software',
    description: 'Meeting notes that write themselves.',
    filedAt: start,
    incorporatedAt: start + 2 * DAY,
    fileNumber: '7419382',
    ein: '88-4019273',
    address: '548 Market Street, San Francisco, CA 94104',
    sharesAuthorized: 10_000_000,
    holders: [{ name: 'Alex Rivera', shares: 9_000_000, class: 'common' }]
  });
  const savings = accounts.openDeposit(accounts.DEPOSIT_PRODUCTS[2]);
  accounts.setAccount(savings.id, { openedAt: start + 40 * DAY, balanceCents: 2_500_000 });
  const business = accounts.openDeposit(accounts.DEPOSIT_PRODUCTS[3], 'Tidewater Labs, Inc.');
  accounts.setAccount(business.id, { openedAt: start + 9 * DAY, balanceCents: 6_400_000 });
  const [debit] = accounts.cardsOf(checking.id);
  const [plastic] = accounts.cardsOf(freedom.id);
  const [company] = accounts.cardsOf(business.id);
  const pay = (cardId: string, day: number, merchant: string, cents: number, category: TxnCategory): void =>
    void charge({
      source: { cardId },
      amountCents: cents,
      merchant,
      category,
      at: start + day * DAY + r.int(8, 20) * HOUR
    });
  const every = (days: number, first: number, run: (day: number) => void): void => {
    for (let day = first; day < 300; day += days) run(day);
  };
  every(30, 12, (day) =>
    credit({
      accountId: business.id,
      amountCents: 1_180_000 + day * 6_500 + r.int(-90_000, 90_000),
      merchant: 'Stripe',
      memo: 'Payout',
      category: 'payout',
      at: start + day * DAY + 9 * HOUR
    })
  );
  every(30, 26, (day) => pay(company.id, day, 'Amazon Web Services', 182_000 + r.int(0, 90_000), 'hosting'));
  every(30, 17, (day) => pay(company.id, day, 'RunPod', 64_000 + r.int(0, 120_000), 'compute'));
  every(30, 3, (day) => pay(company.id, day, 'GitHub', 4_200, 'software'));
  every(30, 20, (day) => pay(company.id, day, 'Figma', 4_500, 'software'));
  every(30, 8, (day) => pay(plastic.id, day, 'Netflix', 1_799, 'software'));
  every(30, 14, (day) => pay(plastic.id, day, 'Spotify', 1_199, 'software'));
  every(9, 5, (day) => pay(plastic.id, day, 'Amazon', r.int(1_400, 16_000), 'shopping'));
  every(7, 7, (day) => pay(debit.id, day, 'Whole Foods Market', r.int(2_300, 11_800), 'shopping'));
  every(11, 9, (day) => pay(plastic.id, day, 'Uber', r.int(900, 4_100), 'other'));
  every(13, 11, (day) => pay(plastic.id, day, 'DoorDash', r.int(1_900, 6_200), 'shopping'));
  every(30, 1, (day) =>
    charge({
      source: { accountId: checking.id },
      amountCents: 264_000,
      merchant: 'Mission Bay Apartments',
      memo: 'Rent',
      category: 'utilities',
      at: start + day * DAY + 9 * HOUR
    })
  );
  every(15, 14, (day) =>
    credit({
      accountId: checking.id,
      amountCents: 412_350,
      merchant: 'TIDEWATER LABS PAYROLL',
      category: 'income',
      at: start + day * DAY + 5 * HOUR
    })
  );
  money.set((s) => void s.txns.sort((a: Txn, b: Txn) => b.at - a.at));
  bank.set((s) => {
    s.cards[freedom.id].autopay = 'statement';
    s.cards[freedom.id].autopayFrom = checking.id;
  });
  settleBank(now);
  subscribe({
    merchant: 'OpenAI',
    plan: 'ChatGPT Plus',
    amountCents: 2_000,
    interval: 'month',
    source: { cardId: plastic.id },
    category: 'software'
  });
  pay(plastic.id, 299, 'Best Buy', 12_999, 'hardware');
}

/**
 * ?seed=plain only what everybody starts with · ?seed=broke a company that cannot pay any more · otherwise ten months
 * of an ordinary life with a small company.
 */
async function seed(): Promise<void> {
  Object.assign(devHandle, {
    bank: {
      bank,
      court,
      companies,
      ...accounts,
      ...cards,
      ...collections,
      ...fraud,
      ...insolvency,
      ...loans,
      ...payments,
      ...paypal,
      ...people,
      ...taxes,
      ...course,
      ...petition,
      settleBank
    }
  });
  const query = new URLSearchParams(location.search);
  if (query.has('open')) keepOpen('chase');
  const wanted = query.get('seed');
  if (wanted === 'plain' || Object.keys(money.get().accounts).length > 2) return;
  player.set((s) => {
    if (s.me) s.me.pin = '2580';
  });
  friends();
  life();
  await createAccount({
    service: 'paypal',
    displayName: 'Alex Rivera',
    email: 'alex.rivera.sim@gmail.com',
    password: 'demo-password'
  });
  const wallet = paypal.openPayPal();
  const checking = accounts.mainAccount('personal')!;
  paypal.linkMethod({ accountId: checking.id });
  bank.set(
    (s) =>
      void (s.passes = [
        {
          id: 'pass_a',
          kind: 'loyalty',
          issuer: 'Starbucks',
          title: 'Starbucks Rewards',
          number: '6147 2208 9315',
          format: 'barcode',
          colour: '#00653f',
          addedAt: clock.now() - 90 * DAY,
          starred: true
        },
        {
          id: 'pass_b',
          kind: 'gift',
          issuer: 'Best Buy',
          title: 'Gift card',
          number: '6006491827364455',
          format: 'barcode',
          balanceCents: 7_500,
          colour: '#0046be',
          addedAt: clock.now() - 20 * DAY,
          starred: true
        },
        {
          id: 'pass_c',
          kind: 'loyalty',
          issuer: 'REI',
          title: 'REI Co-op',
          number: '10294417',
          format: 'barcode',
          colour: '#3b4f2a',
          addedAt: clock.now() - 200 * DAY,
          starred: true
        }
      ])
  );
  const day = (days: number): number => clock.now() - days * DAY;
  paypal.receiveOnPayPal({
    from: 'Maya Lindqvist',
    amountCents: 24_000,
    note: 'Concert tickets',
    commercial: false,
    at: day(41)
  });
  paypal.receiveOnPayPal({
    from: 'Priya Raman',
    amountCents: 95_000,
    note: 'Landing page, final part',
    commercial: true,
    at: day(19)
  });
  for (const [merchant, cents, days, category] of [
    ['Bandcamp', 1_400, 36, 'shopping'],
    ['eBay', 8_650, 27, 'shopping'],
    ['Steam', 5_999, 12, 'shopping'],
    ['Etsy', 3_275, 6, 'shopping']
  ] as const)
    debit({ accountId: wallet.id, amountCents: cents, merchant, category, at: day(days) });
  subscribe({
    source: { accountId: wallet.id },
    merchant: 'Spotify',
    plan: 'Premium Individual',
    amountCents: 1_199,
    interval: 'month',
    category: 'software'
  });
  if (wanted !== 'broke') return;
  const now = clock.now();
  const business = accounts.fundingAccounts('chase').find((a) => a.owner === 'business')!;
  accounts.setAccount(business.id, { balanceCents: 214_000 });
  accounts.setAccount(checking.id, { balanceCents: 96_000 });
  for (const a of accounts.accountsAt('chase'))
    if (a.kind === 'savings') accounts.setAccount(a.id, { balanceCents: 41_000 });
  for (const [original, cents, days] of [
    ['Amazon Web Services', 8_640_000, 96],
    ['Meridian Office Partners', 5_420_000, 71],
    ['Halcyon Data Centers', 21_975_000, 48]
  ] as const)
    collections.sendToCollections({
      original,
      reference: `Account ${r9(original)}`,
      owner: 'business',
      amountCents: cents,
      at: now - days * DAY
    });
}
const r9 = (text: string): number => rng(text).int(100_000, 999_999);

const BankBench = (): React.JSX.Element => <Bench modules={[google, bankModule, outside, web]} seed={seed} />;
export default BankBench;
