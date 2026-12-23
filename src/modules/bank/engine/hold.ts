import { brainAvailable } from '@/brain';
import { clock, DAY, SECOND } from '@/kernel/clock';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { chaos } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { receiveSms } from '@/world/comms';
import { activeEmployees } from '@/world/company';
import { addSource } from '@/world/autopilot';
import { liveCall } from '@/world/autopilot/calls';
import { actorAtDesk, actorOfDomain } from '@/world/desks';
import { usd } from '@/world/money';
import { hurried } from '@/world/pace';
import { getPlayer, playerName } from '@/world/player';
import { callKind, dropRing, ringPlayer } from '@/world/ringing';
import { accountOf, ending } from './accounts';
import { CHASE_FRAUD_SMS, longDate, secureMessage } from './notice';
import { cancelPayment, paymentOf, releasePayment } from './payments';
import { bank } from './state';
import type { Ability } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Payment } from './types';

/* A large payment to somebody new does not leave before the bank has heard from the account holder. The fraud desk rings;
   whoever does not pick up answers by text or in the app. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Nobody answered: the money stays where it is. */
    'bank.heldTooLong': { paymentId: Id };
  }
}

const KIND = 'bank.hold';
/** The number on the back of the card. */
export const FRAUD_LINE = '1-800-955-9060';

const wentOut = (p: Payment): boolean => ['sent', 'delivered'].includes(p.status);

/** Why the bank wants to hear from the player before this one leaves; undefined for everything ordinary. */
export function doubtAbout(p: Payment): string | undefined {
  if (p.kind !== 'wire' && p.kind !== 'zelle') return undefined;
  if (p.settles || p.toId || !getPlayer()?.setupComplete) return undefined;
  // Without anybody who could ask, nothing is held up.
  if (!tryService('calls') || !brainAvailable('live')) return undefined;
  const before = bank.get().payments;
  if (
    before.some(
      (one) =>
        wentOut(one) &&
        ((!!p.actorId && one.actorId === p.actorId) ||
          (!!p.detail && one.detail === p.detail) ||
          one.payee.toLowerCase() === p.payee.toLowerCase())
    )
  )
    return undefined;
  if (activeEmployees().some(({ actorId }) => actorId === p.actorId)) return undefined;
  const share = p.amountCents / Math.max(1, accountOf(p.fromId)?.balanceCents ?? 1);
  const large = p.kind === 'wire' ? 2_500_000 : 200_000;
  if (p.amountCents < large && !(share > 0.4 && p.amountCents >= large / 5)) return undefined;
  // Somebody who sends such sums all the time is asked once, not every time.
  const usual = before.filter((one) => wentOut(one) && one.amountCents >= p.amountCents * 0.6);
  if (usual.length > 2 || usual.some((one) => clock.now() - one.createdAt < DAY / 2)) return undefined;
  return `first payment to ${p.payee}, ${usd(p.amountCents)}${share > 0.05 ? `, ${Math.round(share * 100)} percent of what is in the account` : ''}`;
}

const AGENTS = ['Denise', 'Marcus', 'Tanya', 'Kevin', 'Rosa', 'Andre', 'Priya', 'Colleen'];

export function askAbout(p: Payment): void {
  const chase = actorAtDesk('support@chase.com');
  if (!chase) return void releasePayment(p.id);
  ringPlayer({
    actorId: chase.id,
    number: FRAUD_LINE,
    as: { name: chaos.pick(AGENTS), role: 'fraud prevention' },
    subject: `Your ${p.kind === 'wire' ? 'wire' : 'Zelle payment'} of ${usd(p.amountCents)}`,
    why: `The bank stopped a payment of the player before it left, because it looked out of the ordinary. They want to hear from the account holder whether they made it themselves and whether somebody talked them into it.`,
    at: clock.now() + (hurried() ? chaos.float(18, 32) : chaos.float(45, 80)) * SECOND,
    urgent: true,
    matter: { kind: KIND, ref: p.id }
  });
  schedule('bank.heldTooLong', { paymentId: p.id }, { at: clock.now() + 3 * DAY, key: `held:${p.id}` });
}

/** It is decided, whatever way. */
export function noLongerAsked(id: Id): void {
  cancelTask(`held:${id}`);
  const chase = actorOfDomain('chase.com');
  if (chase) dropRing(chase.id, KIND);
}

const text = (body: string): void =>
  void receiveSms({ thread: CHASE_FRAUD_SMS, threadName: 'Chase Fraud', body: `Chase Fraud: ${body}` });

const heldNow = (id: Id): Payment | undefined => {
  const p = paymentOf(id);
  return p?.held && p.status === 'scheduled' ? p : undefined;
};
const waiting = (): Payment | undefined =>
  bank.get().payments.find(({ held, status }) => held && status === 'scheduled');

const named = (p: Payment): string =>
  `${p.kind === 'wire' ? 'wire' : 'Zelle payment'} of ${usd(p.amountCents)} to ${p.payee}`;

/** The player says yes or no, on the phone, by text or in the app. */
export function answerHold(id: Id, mine: boolean): string {
  const p = heldNow(id);
  if (!p) return 'This payment is no longer on hold.';
  if (mine) {
    releasePayment(id);
    return `The ${named(p)} was released.`;
  }
  cancelPayment(id);
  secureMessage({
    subject: 'We stopped a payment',
    text: `As you asked, we stopped the ${named(p)}. No money left your account. If somebody else has seen your password, change it now.`,
    important: true
  });
  return `The ${named(p)} was stopped. No money left the account.`;
}

/** YES or NO to the text about a held payment. False when none is waiting. */
export function onHoldReply(word: string): boolean {
  const p = waiting();
  if (!p) return false;
  const yes = /^(yes|y|ja|si|yep|yeah)$/.test(word);
  if (!yes && !/^(no|n|nope|nein)$/.test(word)) return false;
  answerHold(p.id, yes);
  text(
    yes
      ? `Thank you. Your ${named(p)} is on its way.`
      : `Your ${named(p)} was stopped. No money left your account.`
  );
  return true;
}

const DESK =
  "How the desk works: they say who they are and which payment it is about, and make sure they have the account holder (full name and the last four digits of the account, which the customer has to say and they never say first; never a password, a code or a card number). Somebody who made the payment themselves is asked one plain question about the recipient, because people are talked into such payments every day. One question, not two: an answer that cuts it short is an answer, and somebody who says who the recipient is and wants it sent has decided. Then the caller decides in the same breath and does it. The customer's word counts: it is their money.";
const DESK_WITH_BOT =
  'How the desk works here: the customer has an assistant, a bot, registered with the bank for this account, and this call went to the number on file. So it is made sure already whom they have on the line, and the rule of the bank for this case is short: they say who they are and which payment it is about and ask whether the account holder made it. A yes from the registered assistant IS the word of the customer: they let the payment go in the same breath (release_payment) and say so. A no stops it the same way (stop_payment). They ask for no name, no digits and nothing about the recipient, and never for the customer in person: that is what the registration is for. Only an answer that is neither yes nor no leaves it on hold; then the customer answers the question in the bank app, and the call is short.';
/** Autopilot has the call: it is asked differently than somebody who has to prove who they are. */
const botOnLine = (): boolean => {
  const { call } = liveCall.get();
  return !!call && call.step !== 'ended' && numberOnly(call.number) === numberOnly(FRAUD_LINE);
};
const numberOnly = (text: string): string => text.replace(/\D/g, '');

function facts(ref: string): string {
  const p = paymentOf(ref);
  if (!p) return 'The payment is no longer in the system.';
  const from = accountOf(p.fromId);
  const to = p.actorId ? getActor(p.actorId) : undefined;
  return [
    `Payment: ${named(p)}${p.detail ? ` (${p.detail})` : ''}, entered ${longDate(p.createdAt)} in the Chase app on the customer's usual phone${p.memo ? `, note "${p.memo}"` : ''}.`,
    from && `From: account ${ending(from)}, holder ${playerName()}, balance ${usd(from.balanceCents)}.`,
    `Why it was stopped: ${p.held?.why ?? 'a rule for unusual payments'}.`,
    to &&
      `What public records say about the recipient: ${[to.headline, to.occupation, to.location].filter(Boolean).join(', ') || 'nothing'}.`,
    `State now: ${heldNow(ref) ? 'on hold, the money is still in the account' : p.status === 'canceled' ? 'stopped' : 'released'}.`,
    botOnLine() ? DESK_WITH_BOT : DESK
  ]
    .filter(Boolean)
    .join('\n');
}

/** What stands in the player's own bank app, for whoever answers the phone in their place. */
function records(ref: string): string | undefined {
  const p = paymentOf(ref);
  return p
    ? `The ${named(p)}${p.detail ? ` (${p.detail})` : ''} stands in the bank app: it was entered on this phone ${longDate(p.createdAt)}${p.memo ? `, note "${p.memo}"` : ''}. So it was made here.`
    : undefined;
}

const decisions = (ref: string): Ability[] => [
  {
    id: 'release_payment',
    what: 'let the held payment go. Only once the person on the phone has said that they made it and it sounds like they know whom they pay, or the assistant registered for them has said yes. It cannot be undone.',
    allow: () => (heldNow(ref) ? true : 'the payment is no longer on hold'),
    run: () => answerHold(ref, true)
  },
  {
    id: 'stop_payment',
    what: 'cancel the held payment for good: they say it was not them, they were tricked, or they changed their mind. The money stays in the account.',
    allow: () => (heldNow(ref) ? true : 'the payment is no longer on hold'),
    run: () => answerHold(ref, false)
  }
];

/** Whoever hangs up on the bank's caller and rings the number on the card finds the same payment there. */
export function heldAtDesk(): { facts: string; abilities: Ability[] } | undefined {
  const p = waiting();
  return (
    p && {
      facts: `ON HOLD, waiting for a word of the customer; the fraud desk has tried or is about to ring them about it, and this line can settle it just as well:\n${facts(p.id)}`,
      abilities: decisions(p.id)
    }
  );
}

export const watchHolds = (): Unsubscribe => {
  const stops = [
    // Whether a payment was theirs only the account holder knows: no YES and no NO is texted to the bank in their place.
    addSource({
      id: 'bank.hold',
      list: () => [],
      takes: (app, ref) => app === 'messages' && ref.replace(/\D/g, '') === CHASE_FRAUD_SMS
    }),
    callKind(KIND, {
      facts,
      records,
      confirm: (ref) => heldNow(ref) && { label: 'Yes, I sent it', run: () => answerHold(ref, true) },
      abilities: decisions,
      over: (ref, { met }) => {
        const p = heldNow(ref);
        if (p)
          text(
            `${met ? 'Your answer is still missing.' : 'We tried to call you.'} Did you send a ${named(p)}? Reply YES to send it or NO to stop it. It is on hold until you answer.`
          );
      }
    }),
    onTask('bank.heldTooLong', ({ paymentId }) => {
      const p = heldNow(paymentId);
      if (!p) return;
      cancelPayment(paymentId);
      secureMessage({
        subject: 'A payment was not sent',
        text: `We could not reach you about the ${named(p)}, so we did not send it. The money is still in your account. You can make the payment again in the app.`,
        important: true
      });
    })
  ];
  return () => stops.forEach((stop) => stop());
};
