import { dismissNotifications, notifications } from '@/world/comms';
import { getApp, openApp, openUrl, os } from '../api';
import { whenUnlocked } from './lock';
import type { OsNotification } from '@/contracts/comms';

export interface NotificationGroup {
  appId: string;
  name: string;
  brand: string;
  items: OsNotification[];
  silent: boolean;
}

/** One card per app, newest first; silent ones below the rest, as in the Android shade. */
export function groupNotifications(items: OsNotification[], muted: string[]): NotificationGroup[] {
  const groups = new Map<string, NotificationGroup>();
  for (const item of items) {
    if (item.read) continue;
    const group = groups.get(item.appId);
    if (group) {
      group.items.push(item);
      group.silent &&= Boolean(item.silent);
      continue;
    }
    const app = getApp(item.appId);
    groups.set(item.appId, {
      appId: item.appId,
      name: app?.name ?? item.appId[0].toUpperCase() + item.appId.slice(1),
      brand: app?.brand ?? item.appId,
      items: [item],
      silent: Boolean(item.silent) || muted.includes(item.appId)
    });
  }
  const list = [...groups.values()];
  for (const group of list) group.items.sort((a, b) => b.at - a.at);
  return list.sort((a, b) => Number(a.silent) - Number(b.silent) || b.items[0].at - a.items[0].at);
}

export function useNotificationGroups(): NotificationGroup[] {
  const items = notifications.use((s) => s.items);
  const muted = os.use((s) => s.muted);
  return groupNotifications(items, muted);
}

/** Tapping a notification: it goes away and the app opens where it points. */
export function openNotification(item: OsNotification): void {
  whenUnlocked(() => {
    dismissNotifications((n) => n.id === item.id);
    if (item.path) openApp(item.appId, item.path, 'notification');
    else if (item.url) openUrl(item.url, { preferApp: true });
    else openApp(item.appId);
  });
}

export const dismiss = (ids: string[]): void => dismissNotifications((n) => ids.includes(n.id));

/** Reaching a screen inside the app settles the notifications that point to it. */
export function clearSeen(appId: string, path: string): void {
  const seen = (n: OsNotification): boolean => n.appId === appId && n.path === path;
  if (notifications.get().items.some(seen)) dismissNotifications(seen);
}
