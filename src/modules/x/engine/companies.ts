import { bus } from '@/kernel/bus';
import { DAY, MINUTE } from '@/kernel/clock';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { accountsOf, currentAccount, joinAccount, leaveAccount, switchAccount } from '@/world/accounts';
import { getActor } from '@/world/actors';
import { controls, holdings } from '@/world/holdings';
import {
  accountOfActor,
  accountOfCompany,
  checkHandle,
  findAccount,
  isBrought,
  openPlayerAccount,
  patchAccount,
  playerAccounts,
  suggestHandles,
  updateProfile
} from './accounts';
import { followHeads } from './head';
import { newId } from '@/kernel/ids';
import { actions, emptyActions, emptyRelations, relations } from './state';
import { lookup } from './sync';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { StoredAccount } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.company': { companyId: Id };
  }
}

/*
 * Accounts of companies the player runs. X lists them next to the personal one, and whatever is posted from them is met
 * like any other post. When the company goes, its account goes with it.
 */

/** The account of a bought company joins the player's own. */
function bring(account: StoredAccount, companyId: Id): void {
  joinAccount({
    id: account.id,
    service: 'x',
    displayName: account.name,
    username: account.handle,
    avatarUrl: account.avatarUrl,
    data: { companyId }
  });
  relations.set((s) => void (s.byAccount[account.id] ??= emptyRelations()));
  actions.set((s) => void (s.byAccount[account.id] ??= emptyActions()));
  patchAccount(account.id, (a) => {
    Object.assign(a, { isPlayer: true, companyId, asRead: a.asRead ?? a.followers });
  });
  followHeads();
}

/** False while X has not said which account is meant. */
async function takeOver(companyId: Id): Promise<boolean> {
  const actor = getActor(companyId);
  if (!actor || accountOfCompany(companyId) || !controls(companyId)) return true;
  const { x: handle } = actor.handles;
  // A real company has the account it has in reality, or none. An invented one has whatever this world gave it.
  if (actor.real && !handle) return true;
  const account =
    actor.real && handle ? ((await lookup(handle)) ?? findAccount(handle)) : accountOfActor(actor);
  if (account && !account.isPlayer && controls(companyId)) bring(account, companyId);
  return !!account;
}

/** X is slow now and then, or denies an account that exists. So it is asked again for some days. */
const claim = (companyId: Id): Id =>
  schedule('x.company', { companyId }, { in: 0, key: `x.company:${companyId}` });

/** Its new owner has it now. An account the player opened themselves stays theirs. */
function letGo(account: StoredAccount): void {
  if (!isBrought(account)) return patchAccount(account.id, (a) => void delete a.companyId);
  leaveAccount(account.id);
  patchAccount(account.id, (a) => {
    delete a.isPlayer;
    delete a.companyId;
  });
}

/** Which of their accounts speaks for a company the player founded. */
export function companyAccount(companyId: Id, accountId?: Id | null): StoredAccount | undefined {
  const now = accountOfCompany(companyId);
  if (accountId === undefined || accountId === now?.id) return now;
  if (now && isBrought(now)) return now;
  if (now) letGo(now);
  if (accountId && playerAccounts().some(({ id, companyId: taken }) => id === accountId && !taken))
    patchAccount(accountId, (a) => void (a.companyId = companyId));
  return accountOfCompany(companyId);
}

/** What a founder tries first: the name itself, then what others add when it is gone. */
async function freeHandle(name: string): Promise<string> {
  const base = name.normalize('NFKD').replace(/[^A-Za-z0-9_]+/g, '');
  const wishes = [base, `${base}HQ`, `get${base}`, `${base}_co`, `try${base}`, `${base}App`];
  for (const wish of wishes)
    if (wish.length <= 15 && (await checkHandle(wish).catch(() => ({ ok: false }))).ok) return wish;
  return suggestHandles(name, 1)[0];
}

const opening = new Map<Id, Promise<StoredAccount | undefined>>();
export function openCompanyAccount(input: {
  companyId: Id;
  name: string;
  bio?: string;
  avatarUrl?: string;
}): Promise<StoredAccount | undefined> {
  const known = accountOfCompany(input.companyId);
  if (known) return Promise.resolve(known);
  const running = opening.get(input.companyId);
  if (running) return running;
  const work = freeHandle(input.name)
    .then((username) => {
      const again = accountOfCompany(input.companyId);
      if (again) return again;
      const id = newId('acc');
      joinAccount({
        id,
        service: 'x',
        displayName: input.name.slice(0, 50),
        username,
        avatarUrl: input.avatarUrl,
        data: { bio: (input.bio ?? '').slice(0, 160) }
      });
      openPlayerAccount(accountsOf('x').find((login) => login.id === id)!);
      patchAccount(id, (a) => void (a.companyId = input.companyId));
      // Without an account of their own this is the one that X opens with.
      if (!currentAccount('x')) switchAccount(id);
      return accountOfCompany(input.companyId);
    })
    .finally(() => opening.delete(input.companyId));
  opening.set(input.companyId, work);
  return work;
}

/** A new logo or name shows on X too, unless the account was given another one there. */
function follow({ company, previous }: { company: Company; previous?: Company }): void {
  const account = previous && accountOfCompany(company.id);
  if (!account || isBrought(account)) return;
  const patch: Parameters<typeof updateProfile>[0] = {};
  if (
    company.logoUrl &&
    company.logoUrl !== previous.logoUrl &&
    account.avatarUrl === (previous.logoUrl ?? '')
  )
    patch.avatarUrl = company.logoUrl;
  if (company.name !== previous.name && account.name === previous.name) patch.name = company.name;
  if (Object.keys(patch).length) updateProfile(patch, account.id);
}

export function startCompanies(): Unsubscribe[] {
  for (const { companyId, control } of Object.values(holdings.get().items))
    if (control && !accountOfCompany(companyId)) claim(companyId);
  for (const account of playerAccounts())
    if (isBrought(account) && !controls(account.companyId!)) letGo(account);
  return [
    onTask('x.company', async ({ companyId }, task) => {
      const waited = waitedFor(task);
      if (!(await takeOver(companyId)) && waited < 3 * DAY) return { retryIn: Math.max(MINUTE, waited / 2) };
    }),
    bus.on('company.changed', follow),
    bus.on('holding.changed', ({ holding: { companyId, control } }) => {
      const account = accountOfCompany(companyId);
      if (control) {
        if (!account) claim(companyId);
        return;
      }
      cancelTask(`x.company:${companyId}`);
      if (account && isBrought(account)) letGo(account);
    })
  ];
}
