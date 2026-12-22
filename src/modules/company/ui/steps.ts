import { getApp, openApp, openUrl } from '@/os/api';
import { tryService } from '@/kernel/services';
import { companies } from '@/world/company';
import { accountsOf, switchAccount } from '@/world/accounts';
import { money } from '@/world/money';
import { plainName, wantedDomain } from '../engine';
import type { Company } from '@/contracts/company';
import type { MoneyAccount } from '@/contracts/money';

export interface Step {
  id: 'bank' | 'domain' | 'post' | 'hire' | 'payments';
  brand: string;
  title: string;
  /** What is there once it is done. */
  detail?: string;
  done: boolean;
  open: () => void;
}

export const accountsFor = (company: Company): MoneyAccount[] =>
  Object.values(money.get().accounts).filter(
    ({ owner, holder, status }) =>
      owner === 'business' &&
      status !== 'closed' &&
      (holder === company.legalName || plainName(holder) === plainName(company.legalName))
  );

/** What most people do next. Each is ticked by what is really there, wherever it was done. */
export function stepsOf(company: Company): Step[] {
  const social = tryService('social');
  const account = social?.companyAccount(company.id);
  const own = accountsFor(company);
  const bank = own.find(({ kind }) => kind === 'checking' || kind === 'savings');
  const takings = own.find(({ institution }) => institution === 'stripe');
  const { employees, currentId } = companies.get();
  const team =
    currentId === company.id
      ? Object.values(employees).filter(({ status }) => status === 'active' || status === 'on_leave').length
      : 0;
  return [
    {
      id: 'bank',
      brand: getApp('bank')?.brand ?? 'chase',
      title: bank ? 'Business account' : 'Open a business account',
      detail: bank ? `${bank.name} ending in ${bank.number.slice(-4)}` : undefined,
      done: !!bank,
      open: () => openApp('bank', bank ? `/account/${bank.id}` : '/open/business-complete')
    },
    {
      id: 'domain',
      brand: 'chrome',
      title: company.domain ? 'Web address' : 'Get a web address',
      detail: company.domain ?? wantedDomain(company),
      done: !!company.domain,
      open: () =>
        openUrl(
          company.domain
            ? `https://${company.domain}`
            : `https://www.namecheap.com/domains/registration/results/?domain=${wantedDomain(company)}`
        )
    },
    {
      id: 'post',
      brand: 'x',
      title: account?.posts ? 'On X' : `Post as ${company.name}`,
      detail: account ? `@${account.handle}` : undefined,
      done: !!account?.posts,
      open: () =>
        void (async () => {
          const mine =
            account ??
            (await social?.openCompanyAccount({
              companyId: company.id,
              name: company.name,
              bio: company.description,
              avatarUrl: company.logoUrl
            }));
          if (!mine) return openApp('x');
          if (accountsOf('x').some(({ id }) => id === mine.id)) switchAccount(mine.id);
          openApp('x', mine.posts ? `/${mine.handle}` : '/compose/post');
        })()
    },
    {
      id: 'hire',
      brand: 'linkedin',
      title: team ? 'Your team' : 'Hire somebody',
      detail: team ? `${team} ${team === 1 ? 'person' : 'people'}` : undefined,
      done: team > 0,
      open: () => openApp('linkedin', '/hiring/new')
    },
    {
      id: 'payments',
      brand: 'stripe',
      title: takings ? 'Payments with Stripe' : 'Take payments',
      done: !!takings,
      open: () => openApp('stripe')
    }
  ];
}
