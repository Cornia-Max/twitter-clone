import { money } from '../money';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';

type Owner = MoneyAccount['owner'];

/** Money of the player that has left one of their accounts and is not in the other one yet. */
export interface Transit {
  accountId: Id;
  cents: Cents;
  arrivesAt: Ms;
  from: string;
}

const rails = new Map<string, () => Transit[]>();
/** Whoever moves money between the player's own accounts over days says what is under way. */
export function reportTransit(id: string, source: () => Transit[]): () => void {
  rails.set(id, source);
  return () => void rails.delete(id);
}

/** Cash, wherever it is kept. Prepaid credits of a service and what is owed on a card are not. */
const CASH: MoneyAccount['kind'][] = ['checking', 'savings', 'wallet', 'merchant'];
export const cashAccounts = (owner?: Owner, state = money.get()): MoneyAccount[] =>
  Object.values(state.accounts)
    .filter((a) => CASH.includes(a.kind) && a.status !== 'closed' && (!owner || a.owner === owner))
    .sort((a, b) => CASH.indexOf(a.kind) - CASH.indexOf(b.kind) || a.openedAt - b.openedAt);

export interface Cash {
  accounts: MoneyAccount[];
  underway: Transit[];
  /** In the accounts and on the way between them. */
  totalCents: Cents;
}

export function cashOf(owner?: Owner, state = money.get()): Cash {
  const accounts = cashAccounts(owner, state);
  const underway = [...rails.values()]
    .flatMap((source) => source())
    .filter(({ accountId }) => accounts.some(({ id }) => id === accountId));
  return {
    accounts,
    underway,
    totalCents:
      accounts.reduce((sum, { balanceCents }) => sum + balanceCents, 0) +
      underway.reduce((sum, { cents }) => sum + cents, 0)
  };
}

const HOME: Record<string, [appId: string, path: (id: Id) => string]> = {
  chase: ['bank', (id) => `/account/${id}`],
  paypal: ['paypal', () => '/'],
  stripe: ['stripe', () => '/balance']
};
/** The app and screen an account is looked at in. */
export const accountScreen = ({
  institution,
  id
}: Pick<MoneyAccount, 'institution' | 'id'>): { appId: string; path: string } => {
  const [appId, path] = HOME[institution] ?? HOME.chase;
  return { appId, path: path(id) };
};

const BANKS: Record<string, string> = {
  chase: 'Chase',
  paypal: 'PayPal',
  stripe: 'Stripe',
  mercury: 'Mercury',
  robinhood: 'Robinhood'
};
/** 'NCB' is in the name of the account there. */
const inItsName = (institution: string): string | undefined =>
  Object.values(money.get().accounts)
    .find(({ institution: at, name }) => at === institution && name.toLowerCase().startsWith(institution))
    ?.name.slice(0, institution.length);
export const bankName = (institution: string): string =>
  BANKS[institution] ??
  inItsName(institution) ??
  institution.charAt(0).toUpperCase() + institution.slice(1).replaceAll('-', ' ');
