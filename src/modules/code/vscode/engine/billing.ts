import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { code } from './state';

/** The plan runs as long as it is paid for: a renewal moves the end, a cancellation leaves the paid days. */
export const followBilling = (): (() => void) =>
  bus.on('money.subscription', ({ subscription, event }) => {
    if (subscription.id !== code.get().copilot.proId) return;
    code.set(({ copilot }) => {
      copilot.proUntil = event === 'failed' ? clock.now() : subscription.nextAt;
      if (event === 'canceled') delete copilot.proId;
    });
  });
