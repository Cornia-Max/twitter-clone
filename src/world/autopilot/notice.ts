import { dismissNotifications, notifications, notify } from '@/world/comms';
import { usd } from '@/world/money';
import { running } from './state';
import type { Id } from '@/contracts/common';

/** The app its pages are in. */
export const HOME = 'company';
const GROUP = 'autopilot:on';
export const isSign = (group: string | undefined): boolean => !!group?.startsWith(GROUP);

export const pathOf = (companyId: Id): string => `/autopilot/${encodeURIComponent(companyId)}`;

export const tell = (companyId: Id, title: string, body: string, silent = false): void =>
  void notify({
    appId: HOME,
    title,
    body,
    path: pathOf(companyId),
    group: `autopilot:news:${companyId}`,
    silent
  });

/** One quiet notification for as long as it works, with the button that stops it on it. */
export function showSign(): void {
  const wanted = running().map((p) => ({
    group: `${GROUP}:${p.companyId}`,
    title: `Autopilot is running ${p.name}`,
    body: p.free
      ? `Decides ${p.accept ? 'everything itself' : 'alone'}, no limit for money.`
      : `Decides ${p.accept ? 'everything itself' : 'alone'} up to ${usd(p.perDecisionCents).replace('.00', '')}, ${usd(p.perDayCents).replace('.00', '')} a day.`,
    path: pathOf(p.companyId)
  }));
  const { items, held } = notifications.get();
  const shown = [...items, ...held].filter(({ group }) => isSign(group));
  const same =
    shown.length === wanted.length &&
    wanted.every((w) => shown.some((n) => n.group === w.group && n.body === w.body && n.title === w.title));
  if (same) return;
  dismissNotifications(({ group }) => isSign(group));
  for (const one of wanted)
    notify({
      appId: HOME,
      ...one,
      silent: true,
      ongoing: true,
      actions: [{ id: 'stop', label: 'Stop', locked: true }]
    });
}
