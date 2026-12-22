import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actors, findActor } from '@/world/actors';
import { createAccount, liftRestriction, restrictAccount, switchAccount } from '@/world/accounts';
import { cancelSubscription, money, subscribe } from '@/world/money';
import { setMethodOnFile } from '@/world/methods';
import {
  APPEALS,
  currentGoogle,
  gmail,
  GOOGLE,
  googleAccounts,
  planOf,
  seatsOf,
  WORKSPACE_PLANS
} from './state';
import { accountAt, receive } from './receive';
import type { PaySource } from '@/contracts/money';
import type { Cents, Id, Unsubscribe } from '@/contracts/common';
import type { Workspace, WorkspacePlan } from './types';

const TRIAL = 14 * DAY;

/** What the registrar's zone has to contain for Gmail. */
export const MX_RECORD = { type: 'MX', name: '@', priority: 1, value: 'smtp.google.com' } as const;

/** Whether public DNS already sends this domain's mail to Google. */
export const mxPointsToGoogle = (domain: string): boolean =>
  (tryService('web')?.dig(domain, 'MX') ?? []).some(({ value }) =>
    /(^|[\s.])google(mail)?\.com\.?$/i.test(value.trim())
  );

/** Where the records of the domain are edited. */
export function dnsPage(domain: string): { registrar: string; url: string } | undefined {
  const registrar = tryService('web')
    ?.domains()
    .find(({ name }) => name === domain)?.registrar;
  if (registrar && /namecheap/i.test(registrar))
    return {
      registrar: 'Namecheap',
      url: `https://ap.www.namecheap.com/Domains/DomainControlPanel/${domain}/advancedns`
    };
  if (registrar && /cloudflare/i.test(registrar))
    return { registrar: 'Cloudflare', url: 'https://dash.cloudflare.com/' };
}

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
  const address = `${name}@${domain}`;
  if (accountAt(address) || findActor('email', address)) return 'This username is taken. Try another.';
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
  const before = currentGoogle();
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
  // The phone stays with the account it had; the new mailbox cannot be opened before the domain points to it.
  if (before) switchAccount(before.id);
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

const planName = (workspace: Workspace): string => {
  const seats = seatsOf(workspace);
  return `${planOf(workspace).name}, ${seats} ${seats === 1 ? 'user' : 'users'} (${workspace.domain})`;
};
export const monthlyCents = (workspace: Workspace): Cents =>
  planOf(workspace).monthlyCents * seatsOf(workspace);

/** Paying again after the plan ran out opens the account with the same mailbox. */
export function renewWorkspace(id: Id, source: PaySource): { ok: true } | { ok: false; error: string } {
  const workspace = gmail.get().workspaces[id];
  if (!workspace) return { ok: false, error: 'This subscription no longer exists.' };
  const paid = subscribe({
    merchant: 'Google Workspace',
    plan: planName(workspace),
    amountCents: monthlyCents(workspace),
    interval: 'month',
    source,
    category: 'software',
    ref: `workspace:${id}`
  });
  if (!paid.ok) return { ok: false, error: paid.message };
  gmail.set((s) => void (s.workspaces[id].subscriptionId = paid.subscription.id));
  setMethodOnFile('google', source);
  liftRestriction(workspace.accountId);
  return { ok: true };
}

/** Another card or account pays from now on. What is overdue is tried again at once. */
export function payWorkspaceWith(id: Id, source: PaySource): void {
  const workspace = gmail.get().workspaces[id];
  const subscription = workspace && subscriptionOf(workspace);
  if (!subscription) return;
  money.set((s) => void (s.subscriptions[subscription.id].source = source));
  setMethodOnFile('google', source);
  if (subscription.status === 'past_due')
    schedule('money.renew', { subscriptionId: subscription.id }, { in: 0, key: `renew:${subscription.id}` });
}

/** The next bill follows the plan and the number of users. */
function updateBill(id: Id): void {
  const workspace = gmail.get().workspaces[id];
  money.set((s) => {
    const subscription = s.subscriptions[workspace.subscriptionId];
    if (!subscription) return;
    subscription.amountCents = monthlyCents(workspace);
    subscription.plan = planName(workspace);
  });
}
export function changePlan(id: Id, plan: WorkspacePlan['id']): void {
  gmail.set((s) => void (s.workspaces[id].plan = plan));
  updateBill(id);
}

/** A mailbox for somebody who works for the player. */
export function addUser(id: Id, actorId: Id, username: string): string | null {
  const { domain } = gmail.get().workspaces[id];
  const problem = companyUserProblem(username, domain);
  if (problem) return problem;
  const email = `${username.trim().toLowerCase()}@${domain}`;
  actors.set((s) => {
    const actor = s.byId[actorId];
    if (actor) actor.handles.email = email;
  });
  gmail.set((s) => {
    const workspace = s.workspaces[id];
    workspace.staff = [...(workspace.staff ?? []).filter((other) => other !== actorId), actorId];
  });
  updateBill(id);
  return null;
}
export function removeUser(id: Id, actorId: Id): void {
  const { domain } = gmail.get().workspaces[id];
  actors.set((s) => {
    const { handles } = s.byId[actorId] ?? {};
    if (handles?.email?.endsWith(`@${domain}`)) delete handles.email;
  });
  gmail.set((s) => {
    s.workspaces[id].staff = s.workspaces[id].staff?.filter((other) => other !== actorId);
  });
  updateBill(id);
}

export function addAlias(id: Id, username: string): string | null {
  const { domain, aliases = [] } = gmail.get().workspaces[id];
  const problem = companyUserProblem(username, domain);
  if (problem) return problem;
  if (aliases.length >= 30) return 'A user can have at most 30 alternate email addresses.';
  gmail.set((s) => {
    s.workspaces[id].aliases = [...aliases, `${username.trim().toLowerCase()}@${domain}`];
  });
  return null;
}
export const removeAlias = (id: Id, email: string): void =>
  gmail.set((s) => {
    s.workspaces[id].aliases = s.workspaces[id].aliases?.filter((other) => other !== email);
  });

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
