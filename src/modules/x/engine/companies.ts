import { bus } from '@/kernel/bus';
import { DAY, MINUTE } from '@/kernel/clock';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { joinAccount, leaveAccount } from '@/world/accounts';
import { getActor } from '@/world/actors';
import { controls, holdings } from '@/world/holdings';
import {
  accountOfActor,
  accountOfCompany,
  findAccount,
  isBrought,
  patchAccount,
  playerAccounts
} from './accounts';
import { actions, emptyActions, emptyRelations, relations } from './state';
import { lookup } from './sync';
import type { Id, Unsubscribe } from '@/contracts/common';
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
    Object.assign(a, { isPlayer: true, companyId, asRead: a.followers });
  });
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
    delete a.asRead;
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
    bus.on('holding.changed', ({ holding: { companyId, control, share } }) => {
      const account = accountOfCompany(companyId);
      if (control && share > 0) {
        if (!account) claim(companyId);
        return;
      }
      cancelTask(`x.company:${companyId}`);
      if (account && isBrought(account)) letGo(account);
    })
  ];
}
