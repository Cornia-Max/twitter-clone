import { bus } from '@/kernel/bus';
import { debit } from '@/world/money';
import { mails } from '../mail';
import { simNow, sync } from '../sim';
import { core, history } from '../state';
import { PROVIDERS } from './providers';
import type { CloudProvider, Payment } from '@/contracts/compute';
import type { Cents, Ms, Unsubscribe } from '@/contracts/common';

const providerIn = (ref = ''): CloudProvider | undefined =>
  PROVIDERS.find((provider) => ref === `credits:${provider}`);

const CLOSE: Ms = 60_000;
/** The bank names the payment by amount and time. */
function paymentOf(provider: CloudProvider, amountCents: Cents, before: Ms): Payment | undefined {
  const same = history
    .get()
    .payments.filter(
      (p) =>
        p.provider === provider &&
        p.status === 'paid' &&
        p.kind !== 'sla_credit' &&
        p.amountCents === amountCents &&
        p.at <= before + CLOSE
    );
  return same.find((p) => p.dispute?.since === before) ?? same.find((p) => !p.dispute);
}

/**
 * A card payment for credits is disputed at the bank. The cloud hears of it from its card processor; when the bank finds
 * for the customer the money goes back, and the credits it had bought go with it.
 */
export const watchChargebacks = (): Unsubscribe =>
  bus.on('bank.dispute', ({ dispute, ref, event }) => {
    const provider = providerIn(ref);
    const payment = provider && paymentOf(provider, dispute.amountCents, dispute.openedAt);
    if (!provider || !payment) return;
    history.set((s) => {
      const entry = s.payments.find((p) => p.id === payment.id);
      if (!entry) return;
      if (event === 'opened') entry.dispute = { since: dispute.openedAt, status: 'open' };
      else if (event === 'won') entry.dispute = { since: dispute.openedAt, status: 'reversed' };
      else delete entry.dispute;
    });
    if (event !== 'won') return;
    sync();
    const { accountId } = core.get().providers[provider];
    if (!accountId) return;
    debit({
      accountId,
      amountCents: payment.amountCents,
      merchant: 'Payment reversed',
      memo: `Receipt ${payment.receiptNumber}, reversed by the card issuer`,
      category: 'transfer',
      ref: `reversed:${provider}`,
      at: simNow()
    });
    mails.paymentReversed(provider, payment);
  });

/** Payments the bank took back, or is asked to take back. */
export const disputedCents = (provider: CloudProvider, status: 'open' | 'reversed'): Cents =>
  history
    .get()
    .payments.filter((p) => p.provider === provider && p.dispute?.status === status)
    .reduce((sum, p) => sum + p.amountCents, 0);
