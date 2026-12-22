import { bus } from '@/kernel/bus';
import { getActor } from '@/world/actors';
import { accountOfActor, patchAccount } from './accounts';
import type { Unsubscribe } from '@/contracts/common';
import type {} from '@/world/levers';

/** When X uses its own site against somebody, their account shows it: suspended, or read-only until the date. */
export const startHeld = (): Unsubscribe =>
  bus.on('levers.changed', ({ hold, on, at }) => {
    const actor = hold.grip === 'x_account' ? getActor(hold.on) : undefined;
    if (!actor) return;
    patchAccount(accountOfActor(actor).id, (account) => {
      if (on && hold.mode === 'suspended') account.suspended = { at, reason: hold.said, permanent: false };
      else if (on) account.locked = { at, until: hold.until, reason: hold.said };
      // Only what came from this: a suspension for breaking the rules stays.
      else {
        if (account.suspended?.reason === hold.said) delete account.suspended;
        if (account.locked?.reason === hold.said) delete account.locked;
      }
    });
  });
