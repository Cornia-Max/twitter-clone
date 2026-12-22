import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { issueCard, money, usd } from '@/world/money';
import { receiveSms } from '@/world/comms';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { setCard } from './accounts';
import { openDispute } from './disputes';
import { onHoldReply } from './hold';
import { CHASE_FRAUD_SMS, secureMessage } from './notice';
import { bank } from './state';
import type { Id } from '@/contracts/common';
import type { SmsMessage } from '@/contracts/comms';
import type { PaymentCard, Txn } from '@/contracts/money';
import type { FraudCheck } from './types';

/**
 * Does a charge look out of the ordinary? A shop where the card was never used, for a sum far above anything the card
 * usually does. Subscriptions and shops the player keeps using never are.
 */
export function isUnusual(txn: Txn, history: Txn[]): boolean {
  if (!txn.cardId || txn.amountCents > -50_000) return false;
  const before = history.filter(
    (t) =>
      t.id !== txn.id &&
      t.cardId &&
      t.at <= txn.at &&
      txn.at - t.at < 90 * DAY &&
      t.status !== 'declined' &&
      t.amountCents < 0
  );
  if (before.some((t) => t.merchant === txn.merchant)) return false;
  const largest = Math.max(0, ...before.map((t) => -t.amountCents));
  return -txn.amountCents >= Math.max(150_000, largest * 3);
}

/** The alert that still wants an answer. After two weeks the charge has posted and is a matter for a dispute. */
export const openAlert = (now: number = clock.now()): FraudCheck | undefined =>
  bank.get().fraud.find((f) => f.status === 'waiting' && now - f.at < 14 * DAY);

const say = (body: string, at?: number): void =>
  void receiveSms({ thread: CHASE_FRAUD_SMS, threadName: 'Chase Fraud', body, at });

export function watchCharge(txn: Txn): void {
  const { cards, accounts, txns } = money.get();
  const card = txn.cardId ? cards[txn.cardId] : undefined;
  if (!card || accounts[card.accountId]?.institution !== 'chase' || txn.status !== 'pending') return;
  // Charges of a long absence have posted by now: they can still be disputed.
  if (clock.now() - txn.at > 2 * DAY) return;
  if (!isUnusual(txn, txns)) return;
  const waiting = bank.get().fraud.find((f) => f.cardId === card.id && f.status === 'waiting');
  bank.set((s) => {
    s.fraud.unshift({
      id: newId('frd'),
      txnId: txn.id,
      cardId: card.id,
      merchant: txn.merchant,
      amountCents: -txn.amountCents,
      at: txn.at,
      status: 'waiting'
    });
  });
  say(
    `Chase Fraud: Did you use card ending in ${card.last4} for ${usd(-txn.amountCents)} at ${txn.merchant.toUpperCase()}? Reply YES or NO. Msg&data rates may apply.`,
    txn.at
  );
  if (waiting && txn.at - waiting.at < 2 * DAY && !card.frozen) {
    setCard(card.id, { frozen: true });
    say(
      `Chase Fraud: We locked card ending in ${card.last4} until you answer. Reply YES if both charges are yours.`,
      txn.at
    );
  }
}

/** A new number for the same account. The old card stops working at once. */
export function replaceCard(cardId: Id): PaymentCard | null {
  const old = money.get().cards[cardId];
  if (!old) return null;
  setCard(cardId, { frozen: true });
  const fresh = issueCard({
    accountId: old.accountId,
    kind: old.kind,
    label: old.label,
    network: old.network,
    holder: old.holder,
    zip: old.zip,
    monthlyLimitCents: old.monthlyLimitCents
  });
  money.set((s) => {
    s.cards[cardId].label = `${old.label} (replaced)`;
    // Subscriptions follow the account: networks update card numbers on file by themselves.
    for (const sub of Object.values(s.subscriptions))
      if ('cardId' in sub.source && sub.source.cardId === cardId) sub.source = { cardId: fresh.id };
  });
  return fresh;
}

export const isReplaced = (card: PaymentCard): boolean => card.label.endsWith('(replaced)');

export function answerFraud(checkId: Id, mine: boolean): void {
  const check = bank.get().fraud.find((f) => f.id === checkId);
  if (check?.status !== 'waiting') return;
  const card = money.get().cards[check.cardId];
  bank.set((s) => {
    for (const f of s.fraud)
      if (f.id === checkId || (mine && f.cardId === check.cardId && f.status === 'waiting'))
        f.status = mine ? 'confirmed' : 'denied';
  });
  if (mine) {
    if (card?.frozen) setCard(card.id, { frozen: false });
    return say(`Chase Fraud: Thank you. Card ending in ${card?.last4} is ready to use.`);
  }
  const fresh = replaceCard(check.cardId);
  openDispute({
    txnId: check.txnId,
    rail: 'chase',
    reason: 'I did not make this charge',
    text: 'Reported as fraud by text message.'
  });
  say(
    `Chase Fraud: We closed card ending in ${card?.last4} and are looking into the charge. Your new card ending in ${fresh?.last4} is already in the Chase app.`
  );
  secureMessage({
    subject: 'Your card was replaced',
    text: `You told us that you did not make the charge of ${usd(check.amountCents)} at ${check.merchant}. Card ending in ${card?.last4} is closed. Card ending in ${fresh?.last4} replaces it and can be used now.`
  });
  record({
    text: `${playerName()} told Chase that a charge of ${usd(check.amountCents)} at ${check.merchant} was not theirs. The card was replaced.`,
    weight: 0.3
  });
}

export function onFraudReply(message: SmsMessage): void {
  const check = openAlert();
  const word = message.body
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  if (onHoldReply(word)) return;
  if (!check)
    return say('Chase Fraud: There is no alert waiting for an answer. Questions? Call 1-800-955-9060.');
  if (['yes', 'y', 'ja', 'si', 'yep', 'yeah'].includes(word)) return answerFraud(check.id, true);
  if (['no', 'n', 'nope', 'nein'].includes(word)) return answerFraud(check.id, false);
  say(
    `Chase Fraud: Sorry, we did not understand that. Did you spend ${usd(check.amountCents)} at ${check.merchant.toUpperCase()}? Reply YES or NO.`
  );
}

/** Stable reference shown on letters. */
export const caseNumber = (id: Id): string => String(hash(id)).padStart(10, '0').slice(0, 10);
