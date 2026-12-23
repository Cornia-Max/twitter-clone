import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { liftRestriction, restrictAccount } from '../accounts';
import { accountsState } from '../accounts-state';
import { modeOf } from './grips';
import { lift } from './hold';
import { accountKey, supplierOf } from './reach';
import { levers } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Hold } from './types';

/*
 * The player's own accounts at whoever supplies them. The apps know a restricted account already and say so in their own
 * words, and their support can give it back; here the two are tied together.
 */

const accountIn = ({ keys }: Hold): Id | undefined =>
  keys.find((key) => key.startsWith('account:'))?.slice('account:'.length);

/** The support of the service has given it back, or its time is over: whoever held it up does so no longer. */
export function givenBack(accountId: Id): void {
  const now = clock.now();
  for (const hold of levers.get().holds)
    if (!hold.endedAt && hold.keys.includes(accountKey(accountId)))
      lift(
        hold.id,
        now >= hold.until - MINUTE
          ? `The time ${hold.byName} had set for it was over.`
          : `The support of ${hold.byName} looked at it again and gave it back.`
      );
}

export function startSuppliers(): Unsubscribe[] {
  return [
    bus.on('levers.changed', ({ hold, on, at }) => {
      const id = accountIn(hold);
      const account = id && accountsState.get().accounts[id];
      const supplier = account && supplierOf(account.service);
      // Stripe holds money back and leaves the account as it is, see the module.
      if (!id || !supplier || supplier.grip === 'payouts') return;
      if (!on) {
        if (account.restriction?.reason === hold.said) liftRestriction(id);
        return;
      }
      restrictAccount(id, {
        kind: modeOf(hold.grip, hold.mode).force === 3 ? 'suspended' : 'limited',
        reason: hold.said,
        ...(!hold.open && { until: hold.until }),
        label: supplier.label,
        contact: supplier.contact,
        at
      });
    }),
    bus.on('account.restored', ({ id }) => givenBack(id))
  ];
}
