import { clock, DAY, HOUR } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { usd } from '@/world/money';
import { currentAccount } from '@/world/accounts';
import { record } from '@/world/journal';
import { givenBack } from '@/world/levers';
import { tell } from './account';
import { judgeHold } from './review';
import { changeMerchant, flows, getMerchant } from './state';
import type { Ms } from '@/contracts/common';
import type { Dispute, Hold, Merchant, Payment } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.holdReview': { since: Ms };
  }
}

/** Patterns that make a payment company nervous. Pure, so that it can be tested. */
export function riskPattern(
  merchant: Pick<Merchant, 'activatedAt'>,
  payments: Payment[],
  disputes: Dispute[],
  now: Ms
): Pick<Hold, 'reason' | 'question'> | null {
  const live = payments.filter((p) => p.live);
  const recent = live.filter((p) => p.at > now - DAY);
  const paid = recent.filter((p) => p.status === 'succeeded');
  const earlier = live.filter((p) => p.status === 'succeeded' && p.at <= now - DAY);
  const today = paid.reduce((sum, p) => sum + p.amountCents, 0);
  const past = earlier.reduce((sum, p) => sum + p.amountCents, 0);
  const young = now - (merchant.activatedAt ?? now) < 45 * DAY;
  const largest = Math.max(0, ...paid.map((p) => p.amountCents));

  const quarter = live.filter((p) => p.status === 'succeeded' && p.at > now - 90 * DAY).length;
  const lost = disputes.filter((d) => d.live && d.openedAt > now - 90 * DAY).length;
  if (lost >= 5 && lost / Math.max(1, quarter) > 0.01)
    return {
      reason: `Your dispute rate is ${((lost / quarter) * 100).toFixed(1)}%, above the 1% that card networks allow.`,
      question:
        'What is causing these disputes, and what have you changed so that customers contact you instead of their bank?'
    };
  const failed = recent.filter((p) => p.status === 'failed' || p.status === 'blocked').length;
  if (recent.length > 80 && failed / recent.length > 0.6)
    return {
      reason: `${failed} of ${recent.length} payment attempts in 24 hours failed, a pattern typical of card testing.`,
      question: 'Is your checkout protected against automated attempts, and do you recognize these customers?'
    };
  if (young && today > 2_500_000 && today > Math.max(past * 5, 2_500_000))
    return {
      reason: `Your volume rose suddenly to ${usd(today)} in 24 hours, far above what we expected for a new account.`,
      question:
        'What led to this increase, and how and when is what customers paid for delivered? Please mention contracts or campaigns that explain it.'
    };
  if (young && largest >= 1_000_000 && !earlier.some((p) => p.amountCents > largest / 4))
    return {
      reason: `An unusually large payment of ${usd(largest)} was made to your new account.`,
      question: 'Who is this customer, and what did they pay for?'
    };
  return null;
}

export function pause(hold: Omit<Hold, 'since'>, at = clock.now()): void {
  if (getMerchant()?.status !== 'active') return;
  changeMerchant((m) => void (m.hold = { ...hold, since: at }));
  tell(
    'Payouts are paused',
    `Action required: payouts for ${getMerchant()?.name} are paused`,
    [
      hold.reason,
      '',
      hold.charges
        ? 'You cannot accept payments or receive payouts until this is resolved.'
        : 'You can keep accepting payments, but payouts to your bank account are paused until we have reviewed your account.',
      ...(hold.question ? ['', hold.question] : []),
      '',
      'Respond in your Dashboard: https://dashboard.stripe.com/account/status'
    ],
    '/account/status',
    at
  );
  record({
    text: `Stripe paused payouts of ${getMerchant()?.name}: ${hold.reason}`,
    who: ['org:stripe.com'],
    weight: 0.5
  });
}

export function release(note?: string): void {
  if (!getMerchant()?.hold) return;
  changeMerchant((m) => {
    m.hold = undefined;
    m.answers.push({ question: 'review', answer: 'released', at: clock.now() });
  });
  tell(
    'Payouts resumed',
    `Payouts for ${getMerchant()?.name} have resumed`,
    [
      note ?? 'Thank you for the information. We have finished reviewing your account.',
      '',
      'Your available balance will be paid out with the next payout.'
    ],
    '/balances'
  );
  // It may have been Stripe itself that wanted it held back: with this it no longer does.
  const account = currentAccount('stripe');
  if (account) givenBack(account.id);
}

export function answerHold(answer: string): void {
  const merchant = getMerchant();
  if (!merchant?.hold || !answer.trim()) return;
  changeMerchant((m) => {
    if (!m.hold) return;
    m.hold.answer = answer.trim().slice(0, 4000);
    m.hold.answeredAt = clock.now();
  });
  schedule(
    'stripe.holdReview',
    { since: merchant.hold.since },
    { in: chaos.float(1, 20) * HOUR, key: 'stripe.holdReview' }
  );
}

/** Looks at the last day. The same pattern is not raised again within two weeks of a cleared review. */
export function watchRisk(now: Ms = clock.now()): void {
  const merchant = getMerchant();
  if (merchant?.status !== 'active' || merchant.hold) return;
  const cleared = merchant.answers.findLast(({ question }) => question === 'review')?.at ?? 0;
  if (now - cleared < 14 * DAY) return;
  const { payments, disputes } = flows.get();
  const pattern = riskPattern(merchant, payments, disputes, now);
  if (pattern) pause({ ...pattern, payouts: true, charges: false }, now);
}

export const startRisk = (): (() => void) =>
  onTask('stripe.holdReview', async () => {
    const merchant = getMerchant();
    if (!merchant?.hold) return;
    const verdict = await judgeHold(merchant);
    if (verdict === 'later') return { retryIn: 2 * HOUR };
    if (!getMerchant()?.hold) return;
    if (verdict.outcome === 'approve') return release();
    if (verdict.outcome === 'ask')
      return pause({
        payouts: true,
        charges: false,
        reason: 'We reviewed your answer and need more information.',
        question: verdict.text
      });
    pause({ payouts: true, charges: true, reason: verdict.text });
  });
