import { bus } from '@/kernel/bus';
import { clock, HOUR } from '@/kernel/clock';
import { money, resolveSource, usd } from '@/world/money';
import { ending, isDeposit, nameOf } from './accounts';
import { watchCharge } from './fraud';
import { chaseMail, chasePush } from './notice';
import { bank } from './state';
import type { Unsubscribe } from '@/contracts/common';
import type { AlertKey } from './types';

function alert(key: AlertKey, title: string, body: string, path: string): void {
  const setting = bank.get().alerts[key];
  if (!setting.on) return;
  chasePush(title, body, path);
  if (setting.email) chaseMail({ subject: title, text: body });
}

const above = (key: AlertKey, cents: number): boolean =>
  cents >= (bank.get().alerts[key].thresholdCents ?? 0);

/** Turns what happens on the accounts into the alerts the player asked for. Old bookings of an absence stay silent. */
export const watchMoney = (): Unsubscribe[] => [
  bus.on('money.txn', (txn) => {
    const account = money.get().accounts[txn.accountId];
    if (account?.institution !== 'chase' || txn.status === 'declined') return;
    if (txn.cardId) watchCharge(txn);
    if (clock.now() - txn.at > HOUR) return;
    const path = `/account/${account.id}/txn/${txn.id}`;
    if (txn.amountCents < 0) {
      if (txn.category !== 'transfer' && account.kind !== 'loan' && above('largeCharge', -txn.amountCents))
        alert(
          'largeCharge',
          txn.cardId
            ? `${usd(-txn.amountCents)} at ${txn.merchant}`
            : `${txn.merchant}: ${usd(-txn.amountCents)}`,
          `${nameOf(account)} ${ending(account)}. If this was not you, open the app.`,
          path
        );
      const line = bank.get().alerts.lowBalance.thresholdCents ?? 0;
      if (isDeposit(account) && account.balanceCents < line && account.balanceCents - txn.amountCents >= line)
        alert(
          'lowBalance',
          'Your balance is low',
          `${nameOf(account)} ${ending(account)} has ${usd(account.balanceCents)}.`,
          `/account/${account.id}`
        );
    } else if (isDeposit(account) && txn.category !== 'transfer' && above('deposit', txn.amountCents))
      alert(
        'deposit',
        `Deposit of ${usd(txn.amountCents)}`,
        `From ${txn.merchant}, to ${nameOf(account)} ${ending(account)}.`,
        path
      );
  }),
  bus.on('money.declined', ({ request, message }) => {
    const { account } = resolveSource(request.source);
    if (account?.institution !== 'chase' || (request.at && clock.now() - request.at > HOUR)) return;
    alert(
      'declined',
      `Declined: ${usd(request.amountCents)} at ${request.merchant}`,
      message,
      `/account/${account.id}`
    );
  })
];
