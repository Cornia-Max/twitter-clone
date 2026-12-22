import { tryService } from '@/kernel/services';
import { whoIsCalled } from '@/world/deeds';
import type { Actor } from '@/contracts/actors';

/** Who a name means. Somebody who does not exist here cannot be sued. */
export async function findDefendant(name: string): Promise<Actor | null> {
  const known =
    whoIsCalled(name) ??
    (await tryService('agency')
      ?.meet(name)
      .catch(() => null)) ??
    null;
  return known?.simulatable && known.kind !== 'service' ? known : null;
}
