import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { deliverEmail, notify } from '@/world/comms';
import { usd } from '@/world/money';
import { FROM, me } from './account';
import { loadOffers, regionName } from './catalog';
import type { VmOffer } from './catalog';
import type { Id, Ms } from '@/contracts/common';

export interface Alert {
  id: Id;
  gpuType: string;
  gpuName: string;
  gpuCount?: number;
  /** Only spot or only dedicated; any when missing. */
  spot?: boolean;
  /** Only here, in the operator's own name for the place. */
  cluster?: string;
  /** Price alert: at or below this per hour. Without it: when it is back in stock. */
  targetCents?: number;
  status: 'pending' | 'notified' | 'cancelled';
  createdAt: Ms;
  notifiedAt?: Ms;
}

export const alerts = createSlice('spheron_alerts', () => ({
  items: [] as Alert[],
  /** Offers nobody asked for. Everybody is subscribed until they say no. */
  marketing: true
}));

const same = (
  a: Pick<Alert, 'gpuType' | 'gpuCount' | 'spot' | 'cluster' | 'targetCents'>,
  b: typeof a
): boolean =>
  a.gpuType === b.gpuType &&
  a.gpuCount === b.gpuCount &&
  a.spot === b.spot &&
  a.cluster === b.cluster &&
  a.targetCents === b.targetCents;

export function subscribe(
  input: Pick<Alert, 'gpuType' | 'gpuName' | 'gpuCount' | 'spot' | 'cluster' | 'targetCents'>
): void {
  alerts.set((s) => {
    s.items = s.items.filter((alert) => !same(alert, input));
    s.items.unshift({ ...input, id: newId('alert'), status: 'pending', createdAt: clock.now() });
  });
}
export const cancelAlert = (id: Id): void =>
  alerts.set((s) => {
    const alert = s.items.find((a) => a.id === id);
    if (alert) alert.status = 'cancelled';
  });
export const resubscribe = (id: Id): void =>
  alerts.set((s) => {
    const alert = s.items.find((a) => a.id === id);
    if (alert) Object.assign(alert, { status: 'pending', createdAt: clock.now(), notifiedAt: undefined });
  });
export const removeAlert = (id: Id): void =>
  alerts.set((s) => void (s.items = s.items.filter((a) => a.id !== id)));

export const matches = (alert: Alert, offer: VmOffer): boolean =>
  offer.available > 0 &&
  offer.vm.gpuType === alert.gpuType &&
  (!alert.gpuCount || offer.gpuCount === alert.gpuCount) &&
  (alert.spot === undefined || (offer.tier === 'spot') === alert.spot) &&
  (!alert.cluster || offer.vm.cluster === alert.cluster) &&
  (alert.targetCents === undefined || Math.round(offer.hourlyCents) <= alert.targetCents);

function send(alert: Alert, offer: VmOffer): void {
  const price = `${usd(Math.round(offer.hourlyCents))}/hr`;
  const what = `${offer.gpuCount}x ${alert.gpuName}`;
  const where = `${offer.vm.operatorName}, ${regionName(offer.vm.cluster)}`;
  const path = `/deploy/${encodeURIComponent(offer.id)}`;
  const title =
    alert.targetCents === undefined ? `${alert.gpuName} is back in stock` : `${alert.gpuName} is at ${price}`;
  const text =
    alert.targetCents === undefined
      ? `${what} is available again from ${price} (${where}).`
      : `${what} is listed at ${price} (${where}), at or below your ${usd(alert.targetCents)}/hr.`;
  notify({ appId: 'spheron', title, body: text, path, group: 'spheron:alerts' });
  deliverEmail({
    from: FROM,
    brand: 'spheron',
    subject: title,
    text: `Hi ${me()?.displayName.split(' ')[0] ?? 'there'},\n\n${text}\n\nStock moves fast and this alert sends once. Deploy it here: https://app.spheron.ai${path}\n\nTurn alerts on again under Settings, Alerts: https://app.spheron.ai/settings/alerts\n\nThe Spheron team`,
    category: 'updates',
    provenance: 'system'
  });
}

/** Compares what is waited for with the market. Each alert reports once. */
export async function checkAlerts(): Promise<void> {
  if (!tryService('compute') || !alerts.get().items.some((a) => a.status === 'pending')) return;
  const offers = (await loadOffers()).sort((a, b) => a.hourlyCents - b.hourlyCents);
  for (const alert of alerts.get().items.filter((a) => a.status === 'pending')) {
    const hit = offers.find((offer) => matches(alert, offer));
    if (!hit) continue;
    alerts.set((s) => {
      const item = s.items.find((a) => a.id === alert.id);
      if (item) Object.assign(item, { status: 'notified', notifiedAt: clock.now() });
    });
    send(alert, hit);
  }
}
