import { bus } from '@/kernel/bus';
import { dismissNotifications, notifications } from '@/world/comms';
import { getApp, openApp, openUrl, os } from '../api';
import { whenUnlocked } from './lock';
import { useMetrics } from './metrics';
import type { OsNotification } from '@/contracts/comms';

export interface CardOf {
  key: string;
  /** Newest first. */
  items: OsNotification[];
  /** A conversation, as opposed to news from an app. */
  chat: boolean;
}

export interface NotificationGroup {
  appId: string;
  name: string;
  brand: string;
  /** Newest first. */
  items: OsNotification[];
  /** What is shown apart: each conversation of a chat app for itself, everything of any other app together. */
  cards: CardOf[];
  silent: boolean;
}

/** Somebody the player can write back to, as opposed to news from an app. */
const isChat = ({ appId, group = '', actions }: OsNotification): boolean =>
  appId === 'messages' ||
  Boolean(actions?.some(({ input }) => input)) ||
  /^(x:dm|discord|slack|li|sms):/.test(group);

function cardsOf(items: OsNotification[]): CardOf[] {
  const cards = new Map<string, CardOf>();
  for (const item of items) {
    const chat = isChat(item);
    const key = item.ongoing ? item.id : chat ? (item.group ?? item.title) : '';
    const card = cards.get(key) ?? { key, items: [], chat };
    card.items.push(item);
    cards.set(key, card);
  }
  return [...cards.values()];
}

/** Something that goes on and can be stopped from the lock screen has to be in sight there. */
const inHand = ({ ongoing, actions }: OsNotification): number =>
  Number(Boolean(ongoing && actions?.some(({ locked }) => locked)));

/** By app, newest first; what is going on above, silent ones below the rest, as in the Android shade. */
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
      cards: [],
      silent: Boolean(item.silent) || muted.includes(item.appId)
    });
  }
  const list = [...groups.values()];
  for (const group of list) {
    group.items.sort((a, b) => inHand(b) - inHand(a) || b.at - a.at);
    group.cards = cardsOf(group.items);
  }
  return list.sort(
    (a, b) =>
      inHand(b.items[0]) - inHand(a.items[0]) ||
      Number(a.silent) - Number(b.silent) ||
      b.items[0].at - a.items[0].at
  );
}

/** Empty until the apps are loaded: a notification needs the name and the mark of its app. */
export function useNotificationGroups(): NotificationGroup[] {
  const { starting } = useMetrics();
  const items = notifications.use((s) => (starting ? [] : s.items));
  const muted = os.use((s) => s.muted);
  return groupNotifications(items, muted);
}

/** Tapping a notification: it goes away and the app opens where it points. */
export function openNotification(item: OsNotification): void {
  whenUnlocked(() => {
    if (!item.ongoing) dismissNotifications((n) => n.id === item.id);
    if (item.path) openApp(item.appId, item.path, 'notification');
    else if (item.url) openUrl(item.url, { preferApp: true });
    else openApp(item.appId);
  });
}

/** One of its buttons. The app that sent it does the work. */
export function actOn(item: OsNotification, action: string, text?: string): void {
  const act = (): void => {
    if (!item.ongoing) dismissNotifications((n) => n.id === item.id || (!!n.group && n.group === item.group));
    bus.emit('notification.action', { item, action, text });
  };
  if (item.actions?.find(({ id }) => id === action)?.locked) act();
  else whenUnlocked(act);
}

/** What is still going on stays. */
export const dismiss = (ids: string[]): void => dismissNotifications((n) => !n.ongoing && ids.includes(n.id));

/** Reaching a screen inside the app settles the notifications that point to it. */
export function clearSeen(appId: string, path: string): void {
  const seen = (n: OsNotification): boolean => n.appId === appId && n.path === path && !n.ongoing;
  if (notifications.get().items.some(seen)) dismissNotifications(seen);
}
