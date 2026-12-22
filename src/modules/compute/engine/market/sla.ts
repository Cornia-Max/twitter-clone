import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { history } from '../state';
import { simNow } from '../sim';
import { grantCredit } from './billing';
import { providerOf } from './providers';
import type { Machine } from '@/contracts/compute';
import type { Cents, Ms } from '@/contracts/common';

/** Service credit as a share of the last 30 days' GPU spend on the pod, by monthly uptime: the usual cloud ladder. */
export function slaShare(downMs: Ms): number {
  const uptime = 1 - downMs / (30 * DAY);
  return uptime < 0.95 ? 1 : uptime < 0.99 ? 0.25 : uptime < 0.999 ? 0.1 : 0;
}

/** Secure Cloud comes with a promise; community hosts and spot capacity do not. */
export function slaCredit(machine: Machine, downMs: Ms): Cents {
  const provider = providerOf(machine);
  if (!provider || machine.tier !== 'secure' || downMs < 5 * MINUTE) return 0;
  const since = simNow() - 30 * DAY;
  const spent = Object.values(history.get().usage)
    .filter((u) => u.resourceId === machine.id && u.kind === 'gpu' && u.at >= since)
    .reduce((sum, u) => sum + u.cents, 0);
  const cents = Math.floor(spent * slaShare(downMs));
  if (cents < 1) return 0;
  grantCredit(
    provider,
    cents,
    `Service credit for ${machine.name}: ${Math.round((downMs / HOUR) * 10) / 10} h downtime`
  );
  return cents;
}
