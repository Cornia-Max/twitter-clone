import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { createAccount, liftRestriction, restrictAccount } from '@/world/accounts';
import { cancelSubscription, money, subscribe } from '@/world/money';
import { setMethodOnFile } from '@/world/methods';
import { gmail, GOOGLE, googleAccounts, planOf, WORKSPACE_PLANS } from './state';
import { APPEALS } from './correspondence';
import { accountAt, receive } from './receive';
import type { PaySource } from '@/contracts/money';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Workspace, WorkspacePlan } from './types';

const TRIAL = 14 * DAY;

/** What the registrar's zone has to contain for Gmail. */
export const MX_RECORD = { type: 'MX', name: '@', priority: 1, value: 'smtp.google.com' } as const;

/** Whether public DNS already sends this domain's mail to Google. */
export const mxPointsToGoogle = (domain: string): boolean =>
  (tryService('web')?.dig(domain, 'MX') ?? []).some(({ value }) =>
    /(^|[\s.])google(mail)?\.com\.?$/i.test(value.trim())
  );

/** Domains of the player that have no Workspace yet. */
export const eligibleDomains = (): string[] =>
  (tryService('web')?.domains() ?? [])
    .filter(
      ({ name, releasedAt }) =>
        !releasedAt && !Object.values(gmail.get().workspaces).some((w) => w.domain === name)
    )
    .map(({ name }) => name);

/** What is wrong with the chosen user name at the company's domain. */
export function companyUserProblem(username: string, domain: string): string | null {
  const name = username.trim().toLowerCase();
  if (!name) return 'Enter a username';
  if (!/^[a-z0-9._'-]{1,64}$/.test(name) || /^\.|\.$|\.\./.test(name))
    return "Usernames can contain letters (a-z), numbers (0-9), dashes (-), underscores (_), apostrophes ('), and periods (.).";
  if (/^(abuse|postmaster)$/.test(name)) return 'This username is reserved. Try another.';
  if (accountAt(`${name}@${domain}`)) return 'This username is taken. Try another.';
  return null;
}

export async function startWorkspace(input: {
  organisation: string;
  domain: string;
  username: string;
  firstName: string;
  lastName: string;
  password: string;
  plan: WorkspacePlan['id'];
  source: PaySource;
}): Promise<{ ok: true; workspace: Workspace } | { ok: false; error: string }> {
  const plan = WORKSPACE_PLANS.find(({ id }) => id === input.plan)!;
  const domain = input.domain.toLowerCase();
  if (!eligibleDomains().includes(domain))
    return { ok: false, error: `${domain} is already in use or is not yours.` };
  const id = newId('ws');
  const paid = subscribe({
    merchant: 'Google Workspace',
    plan: `${plan.name}, 1 user (${domain})`,
    amountCents: plan.monthlyCents,
    interval: 'month',
    source: input.source,
    category: 'software',
    ref: `workspace:${id}`,
    trialUntil: clock.now() + TRIAL
  });
  if (!paid.ok) return { ok: false, error: paid.message };
  setMethodOnFile('google', input.source);
  const email = `${input.username.trim().toLowerCase()}@${domain}`;
  const account = await createAccount({
    service: GOOGLE,
    displayName: `${input.firstName} ${input.lastName}`.trim(),
    email,
    password: input.password,
    data: {
      firstName: input.firstName,
      lastName: input.lastName,
      organisation: input.organisation,
      workspaceId: id
    }
  });
  const workspace: Workspace = {
    id,
    domain,
    organisation: input.organisation,
    plan: plan.id,
    adminEmail: email,
    accountId: account.id,
    subscriptionId: paid.subscription.id,
    createdAt: clock.now()
  };
  gmail.set((s) => void (s.workspaces[id] = workspace));
  if (mxPointsToGoogle(domain)) activateGmail(id);
  return { ok: true, workspace };
}

/** "Activate Gmail" in the setup: works once the MX record is visible in public DNS. */
export function activateGmail(id: Id): boolean {
  const workspace = gmail.get().workspaces[id];
  if (!workspace) return false;
  if (workspace.gmailActiveAt) return true;
  if (!mxPointsToGoogle(workspace.domain)) return false;
  gmail.set((s) => void (s.workspaces[id].gmailActiveAt = clock.now()));
  const account = googleAccounts().find((a) => a.id === workspace.accountId);
  if (account?.email)
    receive({
      from: { name: 'Google Workspace', email: 'workspace-noreply@google.com' },
      brand: 'google',
      to: { name: account.displayName, email: account.email },
      subject: `Gmail is now active for ${workspace.domain}`,
      text: `Hi ${account.displayName.split(' ')[0]},\n\nMail sent to addresses at ${workspace.domain} is now delivered to Gmail.\n\nYour administrator address: ${workspace.adminEmail}\nPlan: ${planOf(workspace).name}\nFree trial until: ${new Date(workspace.createdAt + TRIAL).toLocaleDateString('en-US', { dateStyle: 'long' })}\n\nYou can manage users and billing in the Admin console: https://admin.google.com\n\nThe Google Workspace Team`,
      category: 'updates'
    });
  return true;
}

export function cancelWorkspace(id: Id): void {
  const workspace = gmail.get().workspaces[id];
  if (workspace) cancelSubscription(workspace.subscriptionId);
}
/** Paying again after the plan ran out opens the account with the same mailbox. */
export function renewWorkspace(id: Id, source: PaySource): { ok: true } | { ok: false; error: string } {
  const workspace = gmail.get().workspaces[id];
  if (!workspace) return { ok: false, error: 'This subscription no longer exists.' };
  const plan = planOf(workspace);
  const paid = subscribe({
    merchant: 'Google Workspace',
    plan: `${plan.name}, 1 user (${workspace.domain})`,
    amountCents: plan.monthlyCents,
    interval: 'month',
    source,
    category: 'software',
    ref: `workspace:${id}`
  });
  if (!paid.ok) return { ok: false, error: paid.message };
  gmail.set((s) => void (s.workspaces[id].subscriptionId = paid.subscription.id));
  liftRestriction(workspace.accountId);
  return { ok: true };
}
export const subscriptionOf = (workspace: Workspace) => money.get().subscriptions[workspace.subscriptionId];

export const startWorkspaces = (): Unsubscribe =>
  bus.on('money.subscription', ({ subscription, event }) => {
    const workspace = Object.values(gmail.get().workspaces).find((w) => w.subscriptionId === subscription.id);
    if (!workspace) return;
    const account = googleAccounts().find(({ id }) => id === workspace.accountId);
    if (event === 'canceled' && account)
      restrictAccount(account.id, {
        kind: 'suspended',
        reason: `The Google Workspace subscription for ${workspace.domain} has ended. Pay for a plan in the Admin console to use this account again.`,
        label: 'Google Workspace',
        contact: APPEALS
      });
    if (event === 'failed' && account?.email)
      receive({
        from: { name: 'Google Payments', email: 'payments-noreply@google.com' },
        brand: 'google',
        to: { name: account.displayName, email: account.email },
        subject: `Action required: your payment for ${workspace.domain} was declined`,
        text: `Your payment of $${(subscription.amountCents / 100).toFixed(2)} for ${subscription.plan} was declined.\n\nWe will try again on ${new Date(subscription.nextAt).toLocaleDateString('en-US', { dateStyle: 'long' })}. To avoid suspension of your account, update your payment method in the Admin console: https://admin.google.com/billing\n\nThe Google Workspace Team`,
        category: 'updates',
        important: true
      });
  });
