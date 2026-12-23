import { clock } from '@/kernel/clock';
import { availableCents, money, usd } from '@/world/money';
import { getBrand } from './brands';
import { NETWORK_NAME } from './card-network';
import type { AccountKind, MoneyAccount, PaymentCard, PaySource } from '@/contracts/money';
import type { Cents } from '@/contracts/common';

export interface PaymentSource {
  /** What `charge({ source })` and `setMethodOnFile` take. */
  source: PaySource;
  key: string;
  /** 'Visa •••• 4242', 'Chase checking ••6789'. */
  title: string;
  /** 'Freedom Unlimited', 'Total Checking'. */
  detail: string;
  last4: string;
  account: MoneyAccount;
  card?: PaymentCard;
  availableCents: Cents;
  /** '$1,204.50 available', '$18,000.00 credit': short enough to stand behind the name of a card on a phone. */
  balanceHint: string;
  /** Why it cannot be chosen: 'Locked', 'Expired', 'Restricted'. */
  disabled?: string;
}

const PAYS: AccountKind[] = ['checking', 'savings', 'wallet'];

export const sourceKey = (source: PaySource | null | undefined): string =>
  !source ? '' : 'cardId' in source ? source.cardId : source.accountId;
export const sameSource = (a: PaySource | null | undefined, b: PaySource | null | undefined): boolean =>
  sourceKey(a) === sourceKey(b);

export function cardExpired(card: PaymentCard, now = clock.now()): boolean {
  return new Date(card.expYear, card.expMonth, 1).getTime() <= now;
}

const hint = (account: MoneyAccount): string =>
  `${usd(Math.max(0, availableCents(account)))} ${account.creditLimitCents ? 'credit' : 'available'}`;

function describeAccount(account: MoneyAccount): PaymentSource {
  const bank = getBrand(account.institution)?.name ?? account.institution;
  return {
    source: { accountId: account.id },
    key: account.id,
    title:
      account.kind === 'wallet' ? `${bank} balance` : `${bank} ${account.kind} ••${account.number.slice(-4)}`,
    detail: account.name,
    last4: account.number.slice(-4),
    account,
    availableCents: availableCents(account),
    balanceHint: hint(account),
    disabled:
      account.status === 'frozen' ? 'Restricted' : account.status === 'pending' ? 'Pending' : undefined
  };
}

function describeCard(card: PaymentCard, account: MoneyAccount): PaymentSource {
  return {
    ...describeAccount(account),
    source: { cardId: card.id },
    key: card.id,
    title: `${NETWORK_NAME[card.network]} •••• ${card.last4}`,
    detail: card.label,
    last4: card.last4,
    card,
    disabled: card.frozen ? 'Locked' : cardExpired(card) ? 'Expired' : describeAccount(account).disabled
  };
}

/** Everything the player could pay with, cards first, oldest first. */
export function listPaymentSources(state = money.get()): PaymentSource[] {
  const open = Object.values(state.accounts).filter((account) => account.status !== 'closed');
  const cards = Object.values(state.cards)
    .filter((card) => state.accounts[card.accountId] && state.accounts[card.accountId].status !== 'closed')
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((card) => describeCard(card, state.accounts[card.accountId]));
  return [...cards, ...open.filter((account) => PAYS.includes(account.kind)).map(describeAccount)];
}

export function usePaymentSources(options: { accounts?: boolean } = {}): PaymentSource[] {
  const { accounts, cards } = money.use((s) => ({ accounts: s.accounts, cards: s.cards }));
  const all = listPaymentSources({ ...money.get(), accounts, cards });
  return options.accounts === false ? all.filter((source) => source.card) : all;
}

export const describeSource = (source: PaySource | null | undefined): PaymentSource | undefined =>
  source ? listPaymentSources().find((other) => sameSource(other.source, source)) : undefined;
