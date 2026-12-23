import { bus } from '@/kernel/bus';
import { getActor } from '@/world/actors';
import { isOn, levers } from '@/world/levers/state';
import { accountOfActor, patchAccount } from './accounts';
import type { Unsubscribe } from '@/contracts/common';
import type {} from '@/world/levers';

/** When X uses its own site against somebody, their account shows it: suspended, or read-only until the date. */
export const startHeld = (): Unsubscribe => {
  free();
  return bus.on('levers.changed', ({ hold, on, at }) => {
    // The player's own login is restricted by itself, see src/world/levers/suppliers.ts.
    const actor =
      hold.grip === 'x_account' && !hold.keys.some((key) => key.startsWith('account:'))
        ? getActor(hold.on)
        : undefined;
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
};

/** Worlds from before a new decision took the old one away: whoever is still stuck there although nobody holds them. */
function free(): void {
  const { holds } = levers.get();
  for (const hold of holds) {
    const actor = hold.grip === 'x_account' && hold.endedAt ? getActor(hold.on) : undefined;
    if (!actor || holds.some((one) => one.grip === 'x_account' && one.on === hold.on && isOn(one))) continue;
    const { id, suspended, locked } = accountOfActor(actor);
    if (suspended?.reason !== hold.said && locked?.reason !== hold.said) continue;
    patchAccount(id, (account) => {
      if (account.suspended?.reason === hold.said) delete account.suspended;
      if (account.locked?.reason === hold.said) delete account.locked;
    });
  }
}
