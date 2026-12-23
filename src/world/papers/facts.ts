import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { playerSites } from '@/world/account-desk/look';
import { companies, currentCompany } from '@/world/company';
import { playerEmail } from '@/world/comms';
import { money, usd } from '@/world/money';
import { getPlayer, playerName } from '@/world/player';
import { roleIn } from '@/world/inname';
import { formOf, isAbroad, sheetFor } from '@/world/companies';
import { abroadFacts } from './abroad-kinds';
import { longDay } from './dates';
import { isOrganisation, organisationFacts, organisationOf } from './organisation';
import { answerTo, known } from './state';
import type {} from '@/contracts/register';
import type { Company } from '@/contracts/company';
import type { Id } from '@/contracts/common';
import type { MoneyAccount, Txn } from '@/contracts/money';

/** What is true about a company and its owner in this world, from wherever it is kept. Papers and answers use only this. */

export { longDay } from './dates';

/** 'Alex Rivera, Kingston' without empty places. */
const joined = (parts: (string | false | undefined)[]): string => {
  const seen = new Set<string>();
  return parts.filter((p): p is string => !!p && !seen.has(p) && !!seen.add(p)).join(', ');
};

/** The invented street and number of this world, as soon as the map has given the player's home one. */
export function homeAddress(): string {
  const me = getPlayer();
  if (!me) return '';
  const place = tryService('outside')?.home?.();
  const street = place && place.city === me.home.city ? place.address : undefined;
  return joined([street, me.home.city, me.home.region, me.home.country]);
}

/** Where the company sits. Whoever only gave the town works from home. */
export function businessAddress(company: Company): string {
  const given = company.address?.trim() ?? '';
  // Where the player lives is no address of an organisation they run.
  if (isOrganisation(company)) return given || (company.domain ?? '');
  const home = getPlayer()?.home;
  if (/\d/.test(given) || (given && home && !given.toLowerCase().includes(home.city.toLowerCase())))
    return given;
  return homeAddress() || given;
}

export interface Owner {
  name: string;
  percent: number;
  isPlayer: boolean;
  /** 'January 2, 1990', when it is known. */
  born?: string;
  address?: string;
}

export const birthdayText = (iso: string): string => {
  const at = Date.parse(`${iso}T12:00:00Z`);
  return Number.isNaN(at)
    ? iso
    : new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(at);
};

export const ownerQuestion = (name: string): string => `Date of birth and home address of ${name}`;

export function ownersOf(company: Company): Owner[] {
  const held = company.holders.filter(({ shares, class: kind }) => shares > 0 && kind !== 'option');
  const all = held.reduce((sum, { shares }) => sum + shares, 0) || 1;
  const me = getPlayer();
  return held.map(({ name, shares }) => {
    const isPlayer = name === playerName();
    // One answer holds both: 'March 3, 1988, 12 Hope Road, Kingston'.
    const told = isPlayer ? undefined : answerTo(company.id, ownerQuestion(name));
    const date = told && /^(.*?\b(?:19|20)\d\d\b(?:-\d\d-\d\d)?)[\s,;:]*(.*)$/s.exec(told);
    return {
      name,
      percent: Math.round((shares / all) * 1000) / 10,
      isPlayer,
      born: isPlayer ? (me?.birthday ? birthdayText(me.birthday) : undefined) : (date?.[1] ?? told),
      address: isPlayer ? homeAddress() : date?.[2] || undefined
    };
  });
}

/** Whoever runs it and may bind it alone. */
export function signerOf(company: Company): { name: string; title: string } {
  const me = playerName();
  const role = isOrganisation(company) ? roleIn(company.id) : null;
  if (role) return { name: me, title: role.title };
  const sheet = sheetFor(company);
  if (sheet && formOf(sheet, company.form).type !== 'LLC') return { name: me, title: 'Director' };
  return {
    name: me,
    title:
      company.type === 'LLC'
        ? company.holders.length > 1
          ? 'Managing Member'
          : 'Sole Member and Manager'
        : company.type === 'Sole Proprietorship'
          ? 'Owner'
          : 'President and Chief Executive Officer'
  };
}

const key = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\b(llc|inc|corp|corporation|ltd|limited|co)\b\.?/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
export const accountsOfCompany = (company: Company): MoneyAccount[] =>
  Object.values(money.get().accounts).filter(
    ({ owner, holder, status }) =>
      owner === 'business' && status !== 'closed' && key(holder) === key(company.legalName)
  );
/** Where money of the company can be sent to. */
export const bankOf = (company: Company): MoneyAccount | undefined =>
  accountsOfCompany(company).find(({ kind }) => kind === 'checking') ??
  accountsOfCompany(company).find(({ kind }) => kind === 'savings');

/**
 * The accounts one bank can confirm: those of the company, or the owner's own as long as the company has none. Whoever
 * gets the letter sees whose money it is.
 */
export function fundsOf(company: Company): { accounts: MoneyAccount[]; ofOwner: boolean } | undefined {
  const all = Object.values(money.get().accounts).filter(
    ({ kind, status, balanceCents }) =>
      ['checking', 'savings'].includes(kind) && status !== 'closed' && balanceCents > 0
  );
  const own = accountsOfCompany(company).filter(({ id }) => all.some((account) => account.id === id));
  const usable = own.length ? own : all.filter(({ owner }) => owner === 'personal');
  const most = [...usable].sort((a, b) => b.balanceCents - a.balanceCents)[0];
  if (!most) return undefined;
  return {
    accounts: usable.filter(
      ({ institution, holder }) => institution === most.institution && holder === most.holder
    ),
    ofOwner: !own.length
  };
}

export const bankName = (account: MoneyAccount): string =>
  ({ chase: 'JPMorgan Chase Bank, N.A.', mercury: 'Mercury' })[account.institution] ??
  // Banks of other countries write their name into the name of the account.
  / business account$/.exec(account.name)?.input.replace(/ business account$/, '') ??
  account.institution[0].toUpperCase() + account.institution.slice(1);

export interface Books {
  from: number;
  to: number;
  income: { label: string; cents: number }[];
  costs: { label: string; cents: number }[];
  /** Paid in by owners and investors, and loans: no income. */
  paidIn: number;
  assets: { label: string; cents: number }[];
  debts: { label: string; cents: number }[];
}
const INCOME = new Set<Txn['category']>(['income', 'sales', 'payout', 'interest', 'refund', 'donation']);
const COST_NAMES: Partial<Record<Txn['category'], string>> = {
  compute: 'Computing capacity',
  hosting: 'Hosting',
  domains: 'Domains',
  payroll: 'Payroll',
  software: 'Software',
  fees: 'Bank and payment fees',
  taxes: 'Taxes',
  legal: 'Legal and registration',
  marketing: 'Marketing',
  utilities: 'Rent and utilities',
  hardware: 'Hardware',
  interest: 'Interest'
};
const INCOME_NAMES: Partial<Record<Txn['category'], string>> = {
  sales: 'Sales',
  payout: 'Sales through payment processors',
  interest: 'Interest',
  refund: 'Refunds received'
};

/** The company's own books: what really went through its accounts. */
export function booksOf(company: Company): Books {
  const accounts = accountsOfCompany(company);
  const ids = new Set(accounts.map(({ id }) => id));
  const to = clock.now();
  const from = Math.max(company.incorporatedAt ?? company.filedAt, to - 365 * DAY);
  const income: Record<string, number> = {};
  const costs: Record<string, number> = {};
  let paidIn = 0;
  for (const txn of money.get().txns) {
    if (!ids.has(txn.accountId) || txn.status === 'declined' || txn.at < from || txn.at > to) continue;
    if (['transfer', 'investment', 'loan'].includes(txn.category)) paidIn += txn.amountCents;
    else if (txn.amountCents > 0 && INCOME.has(txn.category)) {
      const label = INCOME_NAMES[txn.category] ?? 'Other income';
      income[label] = (income[label] ?? 0) + txn.amountCents;
    } else {
      const label = COST_NAMES[txn.category] ?? 'Other costs';
      costs[label] = (costs[label] ?? 0) - txn.amountCents;
    }
  }
  const lines = (from_: Record<string, number>): Books['income'] =>
    Object.entries(from_)
      .map(([label, cents]) => ({ label, cents }))
      .sort((a, b) => b.cents - a.cents);
  const named = (account: MoneyAccount): string => `${account.name} (...${account.number.slice(-4)})`;
  return {
    from,
    to,
    income: lines(income),
    costs: lines(costs),
    paidIn,
    assets: accounts
      .filter(({ balanceCents }) => balanceCents > 0)
      .map((a) => ({ label: named(a), cents: a.balanceCents })),
    debts: accounts
      .filter(({ balanceCents }) => balanceCents < 0)
      .map((a) => ({ label: named(a), cents: -a.balanceCents }))
  };
}
export const sumOf = (lines: { cents: number }[]): number => lines.reduce((sum, { cents }) => sum + cents, 0);

export interface Fact {
  /** What it is, as an asker would call it. */
  label: string;
  value: string;
}

/** Everything that may be told to somebody who asks. Never a password, key or token, and never a card. */
export function factsOf(company: Company): Fact[] {
  if (isOrganisation(company)) return listed([...organisationFacts(company), ...answersOf(company.id)]);
  const register = tryService('register');
  const owners = ownersOf(company);
  const signer = signerOf(company);
  const bank = bankOf(company);
  const funds = fundsOf(company);
  const books = booksOf(company);
  const hub = tryService('hub');
  const models = hub
    ?.repos({ mine: true })
    .filter(({ private: hidden }) => !hidden)
    .slice(0, 6);
  const x = tryService('social')?.companyAccount(company.id);
  const staff =
    companies.get().currentId === company.id
      ? Object.values(companies.get().employees).filter(({ status }) => status === 'active')
      : [];
  // The one that is online says more than a name that was only registered.
  const [site = company.domain] = playerSites();
  const facts: [string, string | false | undefined][] = [
    ['Legal name', company.legalName],
    ...(isAbroad(company)
      ? abroadFacts(company)
      : ([
          ['Type', `${company.type}, State of ${company.state}`],
          ['Delaware file number', company.fileNumber],
          ['EIN (tax number)', company.ein],
          ['Registered office, as on the certificate', register?.registeredOffice?.(company.id)],
          ['Registered agent', register?.registeredAgent(company.id)]
        ] satisfies [string, string | false | undefined][])),
    ['Status', company.status === 'active' ? 'active, in good standing' : company.status],
    ['Formed on', !!company.incorporatedAt && longDay(company.incorporatedAt)],
    ['Business and billing address', businessAddress(company)],
    [
      'Owners',
      owners
        .map(
          (o) =>
            `${o.name} ${o.percent}%${o.born ? `, born ${o.born}` : ''}${o.address ? `, lives at ${o.address}` : ''}`
        )
        .join('; ')
    ],
    ['May sign alone', `${signer.name}, ${signer.title}`],
    ['Phone', getPlayer()?.phone],
    ['Email', playerEmail()?.email ?? currentAccount('google')?.email],
    ['Website', site ? `https://${site}` : 'none yet'],
    ['X account', x && `@${x.handle}`],
    ['What the company does', company.description],
    ['Models on Hugging Face', models?.length ? models.map(({ id }) => id).join(', ') : undefined],
    [
      'Employees',
      staff.length
        ? `${staff.length}: ${staff
            .slice(0, 8)
            .map(({ title }) => title)
            .join(', ')}`
        : 'none yet, run by its owner'
    ],
    [
      'Bank of the company',
      bank
        ? `${bankName(bank)}, account ending in ${bank.number.slice(-4)}, balance ${usd(bank.balanceCents)}`
        : 'none opened yet'
    ],
    [
      'Money of the owner',
      !bank &&
        funds?.ofOwner &&
        `${usd(sumOf(funds.accounts.map(({ balanceCents: cents }) => ({ cents }))))} at ${bankName(funds.accounts[0])}, in the name of ${funds.accounts[0].holder}`
    ],
    [
      'For payments to the company',
      bank && `${bankName(bank)}, routing ${bank.routing}, account ${bank.number}, holder ${bank.holder}`
    ],
    ['Income so far', `${usd(sumOf(books.income))} since ${longDay(books.from)}`],
    ...answersOf(company.id)
  ];
  return listed(facts);
}
const answersOf = (id: Id): [string, string][] => known(id).map(({ question, answer }) => [question, answer]);
const listed = (facts: [string, string | false | undefined][]): Fact[] =>
  facts.flatMap(([label, value]) => (value ? [{ label, value: value.replace(/\s+/g, ' ') }] : []));

/** The company somebody most likely means: the one named in the text, else the one the player acts for. */
export function companyFor(text = ''): Company | undefined {
  const all = Object.values(companies.get().items).filter(({ status }) => status !== 'dissolved');
  const said = text.toLowerCase();
  const named = all
    .filter(({ legalName, name }) =>
      [legalName, name].some((n) => n.length > 2 && said.includes(n.toLowerCase()))
    )
    .sort((a, b) => b.legalName.length - a.legalName.length)[0];
  return named ?? currentCompany() ?? all[0];
}
/** Also an organisation the player runs without having founded it. */
export const companyById = (id: Id): Company | undefined => companies.get().items[id] ?? organisationOf(id);
