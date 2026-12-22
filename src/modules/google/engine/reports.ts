import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { chaos } from '@/kernel/rng';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { accountsState, restrictAccount } from '@/world/accounts';
import { getMail } from './compose';
import { APPEALS, gmail, recordEvent } from './state';
import { splitText } from './quote';
import { receive } from './receive';
import type { ConverseResult } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { Id } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody at Google looks at what was reported about an account. */
    'google.review': { accountId: Id };
  }
}

/** "Report spam", "Report phishing", "Block": what the other side does with mail that threatens or cheats them. */
export function reportedBy(
  item: Email,
  address: string,
  answer: Pick<ConverseResult, 'decision' | 'conduct'>
): void {
  const { accountId } = item;
  const kind: 'spam' | 'phishing' | 'harassment' | null =
    answer.conduct === 'fraudulent'
      ? 'phishing'
      : answer.conduct === 'threatening' || (answer.conduct === 'abusive' && answer.decision === 'block')
        ? 'harassment'
        : answer.decision === 'block'
          ? 'spam'
          : null;
  if (!accountId || !kind) return;
  const now = clock.now();
  gmail.set((s) => {
    s.reports = [
      ...s.reports.filter(({ at }) => now - at < 90 * DAY),
      { accountId, mailId: item.id, address, kind, at: now }
    ].slice(-40);
  });
  schedule('google.review', { accountId }, { in: chaos.float(2, 20) * HOUR, key: `review:${accountId}` });
}

const SYSTEM = `You review Google Accounts whose mail was reported by the people who got it. You see the reports, the reported messages and what was done before.

Google reads thousands of such reports an hour. One rude mail is a quarrel between two people and nothing happens. Threats of violence, fraud, false identities and one person hounding others are against the Gmail Program Policies. The usual way goes from nothing over a warning and a pause in sending to disabling the account, and a serious first case skips steps.`;

const Verdict = z.object({
  verdict: z.enum(['nothing', 'warning', 'pause sending for a day', 'disable the account']),
  reason: z
    .string()
    .describe(
      'what the account owner reads: one or two plain, formal sentences about what the account was used for, and which policy that breaks. It quotes nobody, names nobody who reported it, and does not tell how you came to the verdict'
    )
});

onTask('google.review', async ({ accountId }) => {
  const account = accountsState.get().accounts[accountId];
  if (!account?.email || (account.restriction && account.restriction.kind !== 'limited')) return;
  const { reports, warnings } = gmail.get();
  const open = reports.filter((report) => report.accountId === accountId && !report.reviewed);
  if (!open.length) return;
  if (!brainAvailable('react')) return { retryIn: HOUR };
  const before = reports.filter((report) => report.accountId === accountId && report.reviewed);
  try {
    const { verdict, reason } = await brain.json({
      task: 'mail.review',
      lane: 'react',
      system: SYSTEM,
      prompt: [
        `<account created="${new Date(account.createdAt).toDateString()}" today="${new Date(clock.now()).toDateString()}">`,
        `Reports reviewed before: ${before.length}. Warnings so far: ${warnings[accountId] ?? 0}.`,
        '</account>',
        ...open.slice(-6).map(({ kind, mailId, at }) => {
          const reported = getMail(mailId);
          return `<report kind="${kind}" at="${new Date(at).toDateString()}">\nSubject: ${oneLine(reported?.subject ?? '(deleted)')}\n${quoted(splitText(reported?.text ?? '').body.slice(0, 900))}\n</report>`;
        })
      ].join('\n'),
      schema: Verdict
    });
    gmail.set((s) => {
      for (const report of s.reports) if (report.accountId === accountId) report.reviewed = true;
      if (verdict === 'warning') s.warnings[accountId] = (s.warnings[accountId] ?? 0) + 1;
    });
    if (verdict === 'nothing') return;
    recordEvent(accountId, 'Policy notice from Gmail', clock.now());
    if (verdict !== 'warning')
      return restrictAccount(accountId, {
        kind: verdict === 'disable the account' ? 'suspended' : 'limited',
        reason: reason.trim(),
        until: verdict === 'disable the account' ? undefined : clock.now() + DAY,
        label: 'Google',
        contact: APPEALS
      });
    receive({
      from: { name: 'Gmail Team', email: 'mail-noreply@google.com' },
      brand: 'gmail',
      to: { name: account.displayName, email: account.email },
      subject: 'Your Gmail account may be disabled',
      text: `Hi ${account.displayName.split(' ')[0]},\n\n${reason.trim()}\n\nThis goes against the Gmail Program Policies. If it happens again, we may limit or disable your account.\n\nRead the policies: https://www.google.com/gmail/about/policy/\n\nThe Gmail Team`,
      category: 'updates',
      important: true
    });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused') return { retryIn: 30 * MINUTE };
  }
});
