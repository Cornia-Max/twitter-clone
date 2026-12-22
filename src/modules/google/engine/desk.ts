import { clock, DAY } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { BrainError } from '@/brain';
import { accountsState, liftRestriction, updateAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { askDesk, carryOut, openDesk } from '@/world/desks';
import { cancelWorkspace } from './workspace';
import { APPEALS } from './correspondence';
import { recentEvents, google, gmail, currentGoogle, planOf } from './state';
import { DAEMON } from './bounce';
import type { Desk, DeskAction } from '@/world/desks';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'google.appeal': { accountId: Id; text: string };
    'google.verdict': { accountId: Id; text: string; actions: DeskAction[] };
  }
}

/** Kept with the account, because a suspended player cannot read mail. */
export interface Appeal {
  at: Ms;
  text: string;
  status: 'review' | 'answered';
  answer?: string;
}
export const appealOf = (accountId: Id | undefined): Appeal | undefined =>
  accountsState.get().accounts[accountId ?? '']?.data?.appeal as Appeal | undefined;

const facts = (): string => {
  const account = currentGoogle();
  if (!account) return 'The writer has no Google account.';
  const now = clock.now();
  const sent = mail
    .get()
    .items.filter(
      (m) =>
        m.accountId === account.id &&
        m.provenance === 'player' &&
        now - m.at < 7 * DAY &&
        m.folder !== 'drafts'
    );
  const bounced = mail
    .get()
    .items.filter((m) => m.from.email === DAEMON.email && now - m.at < 7 * DAY).length;
  const workspace = Object.values(gmail.get().workspaces).find((w) => w.accountId === account.id);
  return [
    `account ${account.email}, created ${new Date(account.createdAt).toLocaleDateString('en-US')}`,
    account.restriction
      ? `${account.restriction.kind} since ${new Date(account.restriction.since).toLocaleString('en-US')}: ${account.restriction.reason}`
      : 'in good standing',
    `${sent.reduce((sum, m) => sum + m.to.length + (m.cc?.length ?? 0) + (m.bcc?.length ?? 0), 0)} recipients in the last 7 days, ${bounced} bounces`,
    `last subjects sent: ${
      sent
        .slice(0, 5)
        .map((m) => `"${m.subject}"`)
        .join(', ') || 'none'
    }`,
    `sending paused ${gmail.get().sendingLimits.filter((at) => now - at < 30 * DAY).length} times in 30 days`,
    `account activity: ${
      recentEvents(google.get().events[account.id] ?? [], now)
        .slice(0, 5)
        .map(({ what }) => what)
        .join('; ') || 'nothing unusual'
    }`,
    workspace &&
      `Google Workspace ${planOf(workspace).name} for ${workspace.domain}, Gmail ${workspace.gmailActiveAt ? 'active' : 'waiting for MX records'}`
  ]
    .filter(Boolean)
    .join('; ');
};

/** Accounts and Workspace only. Gemini and Cloud customers have their own desk. */
const DESK: Desk = {
  id: 'google.accounts',
  org: 'Google',
  addresses: [APPEALS, 'workspace-support@google.com', 'accounts-support@google.com'],
  role: 'the Google Accounts and Workspace policy team. Decides appeals in one to three days on the evidence, in two or three formal sentences without a personal name. Free accounts get no other support and are pointed to the Help Center. Appeals that deny what the logs show, or that are copied pleas without explanation, are rejected.',
  service: 'google',
  facts,
  abilities: () => {
    const workspace = Object.values(gmail.get().workspaces).find((w) => w.accountId === currentGoogle()?.id);
    return workspace
      ? [
          {
            id: 'cancel_workspace',
            what: 'end the Google Workspace subscription, only when the customer clearly asks for it',
            run: () => {
              cancelWorkspace(workspace.id);
              return `The Google Workspace subscription for ${workspace.domain} was cancelled.`;
            }
          }
        ]
      : [];
  }
};

const setAppeal = (accountId: Id, appeal: Appeal): void =>
  updateAccount(accountId, { data: { ...accountsState.get().accounts[accountId]?.data, appeal } });

export function appeal(accountId: Id, text: string): void {
  setAppeal(accountId, { at: clock.now(), text, status: 'review' });
  schedule('google.appeal', { accountId, text }, { in: 5000, key: `appeal:${accountId}` });
}

export const startDesk = (): Unsubscribe[] => [
  openDesk(DESK),
  onTask('google.appeal', async ({ accountId, text }) => {
    const restriction = accountsState.get().accounts[accountId]?.restriction;
    if (!restriction) return;
    try {
      const answer = await askDesk(DESK, {
        channel: 'email',
        transcript: [{ from: 'player', text, at: clock.now() }],
        situation:
          'This is an appeal through the form on the "Account disabled" page. Decide it now, once: restore the account or reject the appeal, and say which.',
        mustReply: true
      });
      schedule(
        'google.verdict',
        { accountId, text: answer.messages.join('\n\n'), actions: answer.actions },
        { in: Math.max(answer.delayMs, DAY / 6), key: `verdict:${accountId}` }
      );
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 30 * 60_000 };
      throw error;
    }
  }),
  onTask('google.verdict', async ({ accountId, text, actions }) => {
    const previous = appealOf(accountId);
    // The desk acts on the account that is signed in; an appeal is about this one.
    if (actions.some(({ abilityId }) => abilityId === 'restore_account')) liftRestriction(accountId);
    await carryOut(actions.filter(({ abilityId }) => abilityId !== 'restore_account'));
    setAppeal(accountId, { at: clock.now(), text: previous?.text ?? '', status: 'answered', answer: text });
  })
];
