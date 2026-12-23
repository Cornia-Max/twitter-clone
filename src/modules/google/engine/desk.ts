import { clock, DAY, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { BrainError } from '@/brain';
import { accountsState, updateAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { askDesk, carryOut, openDesk } from '@/world/desks';
import { cancelWorkspace } from './workspace';
import { APPEALS, recentEvents, google, gmail, planOf } from './state';
import { DAEMON } from './bounce';
import { getMail } from './compose';
import { splitText } from './quote';
import { COLD_LIMIT } from './correspondence';
import type { Ability } from '@/contracts/actors';
import type { Desk, DeskAction } from '@/world/desks';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';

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
/** One from before the present suspension was about an earlier one. */
export function appealOf(accountId: Id | undefined): Appeal | undefined {
  const { data, restriction } = accountsState.get().accounts[accountId ?? ''] ?? {};
  const last = data?.appeal as Appeal | undefined;
  return last && last.at >= (restriction?.since ?? 0) ? last : undefined;
}

/** An appeal nobody could read for this long goes back to the player. */
const GIVE_UP = 10 * DAY;

const facts = (account?: SimAccount): string => {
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
  const reported = gmail.get().reports.filter((report) => report.accountId === account.id);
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
    `${reported.length} messages reported by the people who got them in 90 days${reported
      .slice(-3)
      .map(
        ({ kind, mailId }) =>
          `, one for ${kind}: "${splitText(getMail(mailId)?.text ?? '(deleted)')
            .body.replace(/\s+/g, ' ')
            .slice(0, 200)}"`
      )
      .join('')}; warned ${gmail.get().warnings[account.id] ?? 0} times`,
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
  abilities: (account) => {
    if (!account) return [];
    const workspace = Object.values(gmail.get().workspaces).find((w) => w.accountId === account.id);
    const allowed = gmail.get().bulkAllowed[account.id] ?? COLD_LIMIT;
    const list: Ability[] = [
      {
        id: 'raise_sending_limit',
        what: `let the account write to more people a day who have never written to it (now ${allowed}; above that sending is paused for a day). For a real business that says who gets the mail, why they expect it and how they unsubscribe; never after reports of spam. amount: people a day, at most ${workspace ? 2000 : 500}.`,
        allow: ({ amount = 0 }) =>
          gmail.get().reports.some((report) => report.accountId === account.id)
            ? 'people have reported mail of this account'
            : amount > allowed && amount <= (workspace ? 2000 : 500)
              ? true
              : `between ${allowed + 1} and ${workspace ? 2000 : 500}`,
        run: ({ amount = COLD_LIMIT }) => {
          gmail.set((s) => void (s.bulkAllowed[account.id] = Math.round(amount)));
          return `${account.email} may write to ${Math.round(amount)} new people a day now.`;
        }
      },
      {
        id: 'more_storage',
        what: 'give storage on top of the plan, for a school, a charity, or as an apology for an outage. amount: gigabytes, 5 to 100.',
        allow: ({ amount = 0 }) => (amount >= 5 && amount <= 100 ? true : 'between 5 and 100 gigabytes'),
        run: ({ amount = 15 }) => {
          gmail.set(
            (s) =>
              void (s.extraStorageGb[account.id] = (s.extraStorageGb[account.id] ?? 0) + Math.round(amount))
          );
          return `${account.email} has ${Math.round(amount)} GB more storage.`;
        }
      }
    ];
    if (workspace)
      list.push({
        id: 'cancel_workspace',
        what: 'end the Google Workspace subscription, only when the customer clearly asks for it',
        run: () => {
          cancelWorkspace(workspace.id);
          return `The Google Workspace subscription for ${workspace.domain} was cancelled.`;
        }
      });
    return list;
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
        accountId,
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
      if (!(error instanceof BrainError)) throw error;
      const sentAt = appealOf(accountId)?.at ?? 0;
      if (error.problem !== 'refused' && clock.now() - sentAt < GIVE_UP) return { retryIn: 30 * MINUTE };
      const answer =
        'No decision was made, because your appeal could not be reviewed. Your account stays disabled. You can write a new appeal.';
      setAppeal(accountId, { at: clock.now(), text, status: 'answered', answer });
    }
  }),
  onTask('google.verdict', async ({ accountId, text, actions }) => {
    await carryOut(actions);
    const sent = appealOf(accountId)?.text ?? '';
    setAppeal(accountId, { at: clock.now(), text: sent, status: 'answered', answer: text });
  })
];
