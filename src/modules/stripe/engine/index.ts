import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { startReviews } from './account';
import { startAftermath } from './aftermath';
import { startApi } from './api/server';
import { expireSessions } from './checkout';
import { startConnect } from './connect';
import { endLapsed } from './collect';
import { startChat } from './chat';
import { startDesk } from './desk';
import { startDisputes } from './disputes';
import { startWebhooks } from './events';
import { payoutsUnderway, settlePayouts } from './ledger';
import { startRecipients } from './recipients';
import { startRisk, watchRisk } from './risk';
import { announceSale } from './payments';
import { SALES_EVERY, settlePosts, startSales } from './sales';
import { provideBilling } from './service';
import { settleSubscriptions } from './subscriptions';
import { startFilings } from '../registry/filings';
import { startOnline } from '../registry/online';
import { startTaxes } from '../registry/taxes';
import { reportTransit } from '@/world/pay';
import type { ModuleDef } from '@/contracts/module';

/** Everything that happens over time by itself. Safe to call for any moment, as often as wanted. */
export function settle(now = clock.now()): void {
  settleSubscriptions(now);
  endLapsed(now);
  settlePayouts(now);
  expireSessions(now);
}

export function startStripe(): (() => void)[] {
  provideBilling();
  return [
    reportTransit('stripe', payoutsUnderway),
    startWebhooks(),
    startReviews(),
    startRisk(),
    startSales(),
    ...startDisputes(),
    ...startAftermath(),
    ...startRecipients(),
    ...startDesk(),
    ...startChat(),
    ...startApi(),
    ...startConnect(),
    ...startFilings(),
    ...startOnline(),
    ...startTaxes(),
    // The website reports its sales itself; the phone should still ring.
    bus.on('billing.collected', ({ ref, at }) => {
      if (ref.startsWith('link:')) return;
      queueMicrotask(() => announceBatch(at));
    }),
    bus.on('stripe.batch', (batch) => void (latest = batch.payments))
  ];
}

let latest: Parameters<typeof announceSale>[0] = [];
function announceBatch(at: number): void {
  // What happened while nobody was there is told by the balance, not by hundreds of notifications.
  if (clock.now() - at < 30 * MINUTE) announceSale(latest);
  latest = [];
}

export const stripeTicks: NonNullable<ModuleDef['ticks']> = [
  { everyMs: 15_000, run: settle },
  { everyMs: SALES_EVERY, run: settlePosts },
  { everyMs: HOUR / 4, run: watchRisk }
];

export function catchUpStripe(_from: number, to: number): void {
  settle(to);
  settlePosts(to);
}
