import { clock, DAY } from '@/kernel/clock';
import { availableCents, credit, debit, issueCard, money, openAccount } from '@/world/money';
import { bank } from './state';
import type { MoneyAccount, PaymentCard, Txn, TxnCategory } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';

export const DEPOSIT_KINDS = ['checking', 'savings'] as const;
export const isDeposit = (account: MoneyAccount): boolean =>
  account.kind === 'checking' || account.kind === 'savings';

export const accountOf = (id: Id | undefined): MoneyAccount | undefined =>
  id ? money.get().accounts[id] : undefined;

/** Accounts the player has at one bank, closed ones left out, in the order the app lists them. */
export function accountsAt(institution: string, state = money.get()): MoneyAccount[] {
  const order = ['checking', 'savings', 'credit', 'loan', 'wallet'];
  return Object.values(state.accounts)
    .filter((a) => a.institution === institution && a.status !== 'closed')
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.openedAt - b.openedAt);
}
export const chaseAccounts = (state = money.get()): MoneyAccount[] => accountsAt('chase', state);

/** '(...4555)' as Chase writes it. */
export const ending = (account: Pick<MoneyAccount, 'number'>): string => `(...${account.number.slice(-4)})`;
export const nameOf = (account: MoneyAccount): string => bank.get().nicknames[account.id] ?? account.name;
export const labelOf = (account: MoneyAccount): string =>
  `${nameOf(account).toUpperCase()} ${ending(account)}`;

export const cardsOf = (accountId: Id, state = money.get()): PaymentCard[] =>
  Object.values(state.cards)
    .filter((card) => card.accountId === accountId)
    .sort((a, b) => a.createdAt - b.createdAt);

/** Worlds from before a credit card account went by the number on its card: one card must not show two numbers. */
export function numberCredit(): void {
  for (const account of Object.values(money.get().accounts)) {
    if (account.kind !== 'credit' || account.institution !== 'chase') continue;
    const cards = cardsOf(account.id);
    const card = cards.findLast((c) => !c.frozen) ?? cards.at(-1);
    if (card && !cards.some(({ pan }) => pan === account.number))
      setAccount(account.id, { number: card.pan });
  }
}

export const txnsOf = (accountId: Id, state = money.get()): Txn[] =>
  state.txns.filter((t) => t.accountId === accountId).sort((a, b) => b.at - a.at);

/** Money that is gone but not final yet. */
export const pendingCents = (accountId: Id, state = money.get()): Cents =>
  state.txns.reduce(
    (sum, t) => (t.accountId === accountId && t.status === 'pending' ? sum + t.amountCents : sum),
    0
  );

/** What the account held at a moment in the past: today's balance without everything that came later. */
export function balanceAt(accountId: Id, at: Ms, state = money.get()): Cents {
  const account = state.accounts[accountId];
  if (!account) return 0;
  let balance = account.balanceCents;
  for (const t of state.txns)
    if (t.accountId === accountId && t.at > at && t.status !== 'declined') balance -= t.amountCents;
  return balance;
}

/** Closing balance of every day from the day of `from` up to `to`, by steps of a day. */
export function dailyBalances(accountId: Id, from: Ms, to: Ms, state = money.get()): Cents[] {
  const days = Math.max(1, Math.round((to - from) / DAY));
  const moves = state.txns
    .filter((t) => t.accountId === accountId && t.status !== 'declined' && t.at > from)
    .sort((a, b) => a.at - b.at);
  let balance = balanceAt(accountId, from, state);
  let next = 0;
  return Array.from({ length: days }, (_, i) => {
    const end = Math.min(to, from + (i + 1) * DAY);
    while (next < moves.length && moves[next].at <= end) balance += moves[next++].amountCents;
    return balance;
  });
}

export interface Move {
  amountCents: Cents;
  merchant: string;
  memo?: string;
  category: TxnCategory;
  ref?: string;
  at?: Ms;
}
/** Bookings the bank makes by itself. */
export const take = (accountId: Id, move: Move): Txn | null => debit({ accountId, ...move });
export const give = (accountId: Id, move: Move): Txn | null => credit({ accountId, ...move });

export const setAccount = (id: Id, patch: Partial<MoneyAccount>): void =>
  money.set((s) => {
    if (s.accounts[id]) Object.assign(s.accounts[id], patch);
  });

export const setCard = (id: Id, patch: Partial<PaymentCard>): void =>
  money.set((s) => {
    if (s.cards[id]) Object.assign(s.cards[id], patch);
  });

/** Accounts money can be sent from, with what is in them. */
export const fundingAccounts = (institution?: string, state = money.get()): MoneyAccount[] =>
  Object.values(state.accounts)
    .filter((a) => isDeposit(a) && a.status === 'active' && (!institution || a.institution === institution))
    .sort((a, b) => a.openedAt - b.openedAt);

/** The account the player would name first when somebody wants money from them. */
export const mainAccount = (owner?: MoneyAccount['owner']): MoneyAccount | undefined => {
  const all = fundingAccounts();
  const own = owner ? all.filter((a) => a.owner === owner) : all;
  return (own.length ? own : all).sort((a, b) => availableCents(b) - availableCents(a))[0];
};

/* ---------------------------------------------------- products --------------------------------------------------- */

export interface CardProduct {
  id: string;
  name: string;
  tagline: string;
  annualFeeCents: Cents;
  /** Purchase APR range, in basis points. */
  apr: [number, number];
  minimumScore: number;
  /** Cash back in basis points of a purchase. */
  rewardBps: number;
  network: PaymentCard['network'];
  business?: boolean;
  colours: [string, string];
}

/** Chase cards with their public terms. */
export const CARD_PRODUCTS: CardProduct[] = [
  {
    id: 'freedom-unlimited',
    name: 'Freedom Unlimited',
    tagline: 'Unlimited 1.5% cash back or more on all purchases',
    annualFeeCents: 0,
    apr: [1849, 2799],
    minimumScore: 670,
    rewardBps: 150,
    network: 'visa',
    colours: ['#0b3a6f', '#2f8fd0']
  },
  {
    id: 'sapphire-preferred',
    name: 'Sapphire Preferred',
    tagline: '1 point per dollar, worth more on travel booked through Chase',
    annualFeeCents: 9_500,
    apr: [1924, 2749],
    minimumScore: 700,
    rewardBps: 100,
    network: 'visa',
    colours: ['#0f2747', '#27568f']
  },
  {
    id: 'slate',
    name: 'Slate',
    tagline: 'A simple card with no annual fee',
    annualFeeCents: 0,
    apr: [1824, 2849],
    minimumScore: 640,
    rewardBps: 0,
    network: 'visa',
    colours: ['#4a5560', '#8995a1']
  },
  {
    id: 'ink-business-unlimited',
    name: 'Ink Business Unlimited',
    tagline: 'Unlimited 1.5% cash back on every business purchase',
    annualFeeCents: 0,
    apr: [1774, 2374],
    minimumScore: 680,
    rewardBps: 150,
    network: 'visa',
    business: true,
    colours: ['#22252b', '#5b6472']
  }
];
export const productOf = (account: MoneyAccount): CardProduct | undefined =>
  CARD_PRODUCTS.find((p) => p.id === bank.get().cards[account.id]?.product || p.name === account.name);

export interface DepositProduct {
  id: string;
  kind: 'checking' | 'savings';
  name: string;
  owner: 'personal' | 'business';
  monthlyFeeCents: Cents;
  /** The fee is waived when the balance never falls below this... */
  waiverDailyCents?: Cents;
  /** ...or when this much arrived electronically. */
  waiverDepositsCents?: Cents;
  rateBps: number;
  /** Payments that would overdraw it are simply declined. */
  noOverdraft?: boolean;
  about: string;
}
export const DEPOSIT_PRODUCTS: DepositProduct[] = [
  {
    id: 'total-checking',
    kind: 'checking',
    name: 'Total Checking',
    owner: 'personal',
    monthlyFeeCents: 1_500,
    waiverDailyCents: 150_000,
    waiverDepositsCents: 50_000,
    rateBps: 0,
    about: 'Our most popular checking account for everyday banking.'
  },
  {
    id: 'secure-banking',
    kind: 'checking',
    name: 'Secure Banking',
    owner: 'personal',
    monthlyFeeCents: 495,
    waiverDepositsCents: 25_000,
    rateBps: 0,
    noOverdraft: true,
    about: 'No overdraft fees. A way back to banking if you had trouble with an account before.'
  },
  {
    id: 'savings',
    kind: 'savings',
    name: 'Chase Savings',
    owner: 'personal',
    monthlyFeeCents: 500,
    waiverDailyCents: 30_000,
    rateBps: 1,
    about: 'Start saving with an account that is easy to use.'
  },
  {
    id: 'business-complete',
    kind: 'checking',
    name: 'Business Complete Checking',
    owner: 'business',
    monthlyFeeCents: 1_500,
    waiverDailyCents: 200_000,
    rateBps: 0,
    about: 'Accept payments, send money and keep the business apart from your own accounts.'
  },
  {
    id: 'business-savings',
    kind: 'savings',
    name: 'Business Total Savings',
    owner: 'business',
    monthlyFeeCents: 1_000,
    waiverDailyCents: 100_000,
    rateBps: 1,
    about: 'Put aside what your business does not need today.'
  }
];
export const depositProduct = (account: MoneyAccount): DepositProduct | undefined =>
  account.institution === 'chase' && isDeposit(account)
    ? DEPOSIT_PRODUCTS.find((p) => p.name === account.name && p.owner === account.owner)
    : undefined;

export function openDeposit(product: DepositProduct, holder?: string): MoneyAccount {
  const account = openAccount({
    kind: product.kind,
    institution: 'chase',
    name: product.name,
    owner: product.owner,
    holder,
    aprBps: product.rateBps
  });
  if (product.kind === 'checking')
    issueCard({
      accountId: account.id,
      kind: 'debit',
      label: product.owner === 'business' ? 'Chase Business Debit' : 'Chase Debit',
      holder
    });
  return account;
}

export function openCardAccount(
  product: CardProduct,
  terms: { limitCents: Cents; aprBps: number; holder?: string }
): MoneyAccount {
  const account = openAccount({
    kind: 'credit',
    institution: 'chase',
    name: product.name,
    owner: product.business ? 'business' : 'personal',
    creditLimitCents: terms.limitCents,
    aprBps: terms.aprBps,
    holder: terms.holder
  });
  issueCard({
    accountId: account.id,
    kind: 'credit',
    label: product.name,
    network: product.network,
    holder: terms.holder
  });
  bank.set((s) => void (s.cards[account.id] = { autopay: 'off', product: product.id, redeemedPoints: 0 }));
  if (product.annualFeeCents)
    take(account.id, {
      amountCents: product.annualFeeCents,
      merchant: 'ANNUAL MEMBERSHIP FEE',
      category: 'fees',
      at: clock.now()
    });
  return account;
}
