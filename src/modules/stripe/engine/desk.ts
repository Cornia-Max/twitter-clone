import { clock, DAY } from '@/kernel/clock';
import { openAccountDesk } from '@/world/account-desk/registry';
import { currentAccount } from '@/world/accounts';
import { contributeBrief } from '@/world/brief';
import { openDesk } from '@/world/desks';
import { usd } from '@/world/money';
import { grantPowers } from '@/world/powers';
import { reviewSoon } from './account';
import { openDispute } from './disputes';
import { RATES } from './fees';
import { balance, book, ledgerEntry, payOut } from './ledger';
import { pause, release } from './risk';
import { changeMerchant, flows, getMerchant } from './state';
import { monthlyRecurring } from './subscriptions';
import { stripeId } from './ids';
import type { Ability, Actor } from '@/contracts/actors';
import type { Desk } from '@/world/desks';
import type { Cents } from '@/contracts/common';

/** What Stripe itself, its support, and customers can really do about the player's account. */

const totals = (days: number): { gross: Cents; count: number; failed: number } => {
  const since = clock.now() - days * DAY;
  const live = flows.get().payments.filter((p) => p.live && p.at > since);
  const paid = live.filter((p) => p.status === 'succeeded');
  return {
    gross: paid.reduce((sum, p) => sum + p.amountCents, 0),
    count: paid.length,
    failed: live.length - paid.length
  };
};

function facts(): string {
  const merchant = getMerchant();
  if (!currentAccount('stripe') || !merchant) return 'This person has no Stripe account.';
  const { gross, count, failed } = totals(30);
  const money = balance(true);
  const { disputes, payouts } = flows.get();
  const open = disputes.filter((d) => d.live && d.status === 'needs_response');
  return [
    `Account ${merchant.id} (${merchant.name}), status ${merchant.status}${merchant.question ? `, open question: ${merchant.question}` : ''}${merchant.rejection ? `, declined: ${merchant.rejection}` : ''}.`,
    merchant.hold &&
      `Payouts paused since ${new Date(merchant.hold.since).toDateString()}: ${merchant.hold.reason}`,
    `Last 30 days: ${count} payments, ${usd(gross)}; ${failed} failed.`,
    `Balance: ${usd(money.availableCents)} available, ${usd(money.pendingCents)} pending. Rate ${(merchant.percentBps ?? RATES.percentBps) / 100}% + 30 cents.`,
    payouts[0]?.live && `Last payout ${usd(payouts[0].amountCents)}, ${payouts[0].status}.`,
    open.length && `${open.length} disputes waiting for evidence.`
  ]
    .filter(Boolean)
    .join('\n');
}

const abilities = (): Ability[] => {
  const merchant = getMerchant();
  if (!merchant) return [];
  const { gross } = totals(30);
  const list: Ability[] = [
    {
      id: 'give_fee_credit',
      what: `put a fee credit on the balance as goodwill after a real mistake or outage of Stripe. amount: dollars, at most ${Math.max(20, Math.round(gross / 100 / 100))}. Rare.`,
      allow: ({ amount = 0 }) =>
        merchant.status !== 'active'
          ? 'the account is not active'
          : amount > 0 && amount <= Math.max(20, gross / 10_000) + 1
            ? true
            : 'too much',
      run: ({ amount = 0 }) => {
        const cents = Math.round(amount * 100);
        book(
          [
            ledgerEntry({
              live: true,
              type: 'adjustment',
              amountCents: cents,
              feeCents: 0,
              at: clock.now(),
              sourceId: stripeId('adj_'),
              description: 'Fee credit from Stripe'
            })
          ],
          'Fee credit from Stripe'
        );
        return `Stripe credited ${usd(cents)} of fees.`;
      }
    }
  ];
  if (merchant.status === 'review' || merchant.status === 'question')
    list.push({
      id: 'speed_up_review',
      what: 'ask the risk team to look at the application now instead of later. Support cannot approve it itself.',
      run: () => {
        if (merchant.status === 'review') reviewSoon();
        return 'The review of the account was moved to the front of the queue.';
      }
    });
  if (merchant.status === 'rejected')
    list.push({
      id: 'reopen_application',
      what: 'reopen a declined application, only when the player explains convincingly why the reason does not apply.',
      run: () => {
        changeMerchant((m) => {
          m.status = 'review';
          m.rejection = undefined;
        });
        reviewSoon(20);
        return 'The declined application is being reviewed again.';
      }
    });
  if (merchant.hold)
    list.push({
      id: 'release_payouts',
      what: 'release paused payouts. Only when the player answered what was asked and it adds up.',
      run: () => {
        release();
        return 'Payouts were released.';
      }
    });
  if (merchant.status === 'active' && !merchant.hold && balance(true).availableCents > 100)
    list.push({
      id: 'send_payout_now',
      what: 'send the available balance to the bank today, outside of the schedule.',
      run: () => {
        const sent = payOut(true, balance(true).availableCents, 'standard');
        return sent.ok ? `A payout of ${usd(sent.payout.amountCents)} was created.` : sent.message;
      }
    });
  if (merchant.status === 'active' && merchant.delayDays > 1)
    list.push({
      id: 'faster_payouts',
      what: `pay sales out sooner: now they are available after ${merchant.delayDays} business days. For merchants with an even history and hardly any disputes. amount: business days, 1 to ${merchant.delayDays - 1}.`,
      allow: ({ amount = 0 }) =>
        amount >= 1 && amount < merchant.delayDays ? true : `between 1 and ${merchant.delayDays - 1}`,
      run: ({ amount = 1 }) => {
        changeMerchant((m) => void (m.delayDays = Math.round(amount)));
        return `Sales are available after ${Math.round(amount)} business days now.`;
      }
    });
  if (merchant.status === 'active' && gross > 8_000_000)
    list.push({
      id: 'lower_card_rate',
      what: 'sales can agree to a lower card rate for merchants with more than $80,000 a month. amount: the new percentage, between 2.2 and 2.8.',
      allow: ({ amount = 0 }) => (amount >= 2.2 && amount < 2.9 ? true : 'outside of what sales may offer'),
      run: ({ amount = 2.7 }) => {
        changeMerchant((m) => void (m.percentBps = Math.round(amount * 100)));
        return `The card rate is now ${amount}% + 30 cents.`;
      }
    });
  return list;
};

const customerOf = (actor: Actor) =>
  Object.values(flows.get().customers).filter(
    (c) => c.live && (c.actorId === actor.id || (!!c.email && c.email === actor.handles.email))
  );

const isStripe = (actor: Actor): boolean =>
  actor.kind === 'org' && actor.handles.email?.toLowerCase().split('@').pop() === 'stripe.com';

export const DESK: Desk = {
  id: 'stripe.support',
  org: 'Stripe',
  addresses: ['support@stripe.com', 'stripe.com'],
  service: 'stripe',
  role: 'Merchant support. Friendly, precise engineers in shifts around the clock; chat takes a minute or two, email a few hours. They explain what the system shows, never promise what risk decides, and link to docs.stripe.com. Atlas questions (company formation, EIN, 83(b)) are answered here too.',
  facts,
  abilities
};

export function startDesk(): (() => void)[] {
  contributeBrief('stripe', () => {
    const merchant = getMerchant();
    if (!merchant || merchant.status === 'new') return null;
    const { gross, count } = totals(30);
    const recurring = monthlyRecurring(true);
    return `Payments (Stripe): ${merchant.name} is ${merchant.status === 'active' ? 'live' : `in ${merchant.status}`}; ${count} payments worth ${usd(gross)} in 30 days${recurring ? `, ${usd(recurring)} recurring per month` : ''}${merchant.hold ? '; payouts are paused' : ''}.`;
  });
  return [
    openDesk(DESK),
    openAccountDesk({
      service: 'stripe',
      domains: ['stripe.com'],
      place: { appId: 'stripe', path: '/', label: 'the Dashboard', url: 'https://dashboard.stripe.com' },
      asksFor:
        'The company is verified through the activation form in the Dashboard: registration number, owner, website, bank account. What is missing there is shown there; no second list by mail. Only the risk team asks for more, about particular payments: invoices, proof of delivery or access, supplier papers.'
    }),
    grantPowers('stripe', (actor) => {
      const merchant = getMerchant();
      if (isStripe(actor) && merchant?.status === 'active') {
        return merchant.hold
          ? [
              {
                id: 'release_stripe_payouts',
                what: `resume the payouts of ${merchant.name}, paused because: ${merchant.hold.reason}`,
                run: () => {
                  release();
                  return `Stripe resumed payouts for ${merchant.name}.`;
                }
              }
            ]
          : [
              {
                id: 'pause_stripe_payouts',
                what: `pause the payouts of ${merchant.name} and ask for an explanation: after credible reports of fraud, a breach of the terms, or a court order. text: the reason, one sentence to the merchant.`,
                allow: ({ text }) => (text ? true : 'a reason is needed'),
                weight: 0.6,
                run: ({ text = '' }) => {
                  pause({
                    payouts: true,
                    charges: false,
                    reason: text,
                    question: 'Please explain your side and what you are doing about it.'
                  });
                  return `Stripe paused payouts of ${merchant.name}: ${text}`;
                }
              }
            ];
      }
      const mine = customerOf(actor);
      if (!mine.length) return [];
      const payment = flows
        .get()
        .payments.find(
          (p) =>
            p.live &&
            p.status === 'succeeded' &&
            !p.disputeId &&
            p.refundedCents < p.amountCents &&
            p.at > clock.now() - 120 * DAY &&
            mine.some((c) => c.id === p.customerId)
        );
      if (!payment) return [];
      return [
        {
          id: 'dispute_payment',
          what: `have your bank take back the ${usd(payment.amountCents)} you paid ${merchant?.name} on ${new Date(payment.at).toDateString()} for ${payment.description}. People do this when they were cheated or ignored, not over a small annoyance. text: what you tell your bank.`,
          weight: 0.5,
          run: ({ text = '' }) => {
            const dispute = openDispute(payment.id, 'product_unacceptable', text || 'Not as described.');
            return dispute
              ? `${actor.name} disputed a payment of ${usd(dispute.amountCents)} to ${merchant?.name}.`
              : '';
          }
        }
      ];
    })
  ];
}
