import { bus } from '@/kernel/bus';
import { currentAccount } from '@/world/accounts';
import { accountKey } from '@/world/levers';
import { pause, release } from './risk';
import { getMerchant } from './state';
import type { Unsubscribe } from '@/contracts/common';

/** Stripe uses what it holds: the money stays in the balance, and with the account closed nobody can pay any more. */
export const startHeld = (): Unsubscribe =>
  bus.on('levers.changed', ({ hold, on, at }) => {
    const account = currentAccount('stripe');
    if (hold.grip !== 'payouts' || !account || !hold.keys.includes(accountKey(account.id))) return;
    if (on)
      pause(
        {
          reason: hold.said,
          payouts: true,
          charges: hold.mode === 'closed',
          question: 'Is there anything about your business or its owners that we should know?'
        },
        at
      );
    else if (getMerchant()?.hold?.reason === hold.said)
      release(hold.end ?? 'The restriction on your account has been removed.');
  });
