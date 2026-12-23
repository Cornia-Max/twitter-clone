import { clock, HOUR } from '@/kernel/clock';
import { mailTaxForms } from '@/world/tax-forms';
import { startReviews } from './account';
import { startAutopilotSales } from './autopilot';
import { startApi } from './api/server';
import { expireSessions } from './checkout';
import { settleCrowds } from './collect';
import { startConnect } from './connect';
import { startChat } from './chat';
import { startDesk } from './desk';
import { startDisputes } from './disputes';
import { startWebhooks } from './events';
import { payoutsUnderway, settlePayouts } from './ledger';
import { startRecipients } from './recipients';
import { startRisk, watchRisk } from './risk';
import { startHeld } from './held';
import { startPatrons } from './patrons';
import { SALES_EVERY, settlePosts, startSales } from './sales';
import { startGuards } from './security';
import { provideBilling } from './service';
import { startShops } from './shops';
import { settleSubscriptions } from './subscriptions';
import { startFilings } from '../registry/filings';
import { startOnline } from '../registry/online';
import { startTaxes } from '../registry/taxes';
import { reportTransit } from '@/world/pay';
import type { ModuleDef } from '@/contracts/module';

/** Everything that happens over time by itself. Safe to call for any moment, as often as wanted. */
export function settle(now = clock.now()): void {
  settleSubscriptions(now);
  settleCrowds(now);
  settlePayouts(now);
  expireSessions(now);
  mailTaxForms('stripe', now);
}

export function startStripe(): (() => void)[] {
  provideBilling();
  return [
    reportTransit('stripe', payoutsUnderway),
    startWebhooks(),
    startReviews(),
    startRisk(),
    startHeld(),
    startSales(),
    ...startDisputes(),
    ...startAutopilotSales(),
    ...startPatrons(),
    ...startRecipients(),
    ...startDesk(),
    ...startChat(),
    ...startApi(),
    ...startConnect(),
    ...startFilings(),
    ...startOnline(),
    ...startTaxes(),
    ...startShops(),
    ...startGuards()
  ];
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
