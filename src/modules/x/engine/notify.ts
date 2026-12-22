import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { dismissNotifications, notify } from '@/world/comms';
import { accounts, myId, posts, relationsOf, xNotifications, xSettings } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { XNotification, XNotificationKind } from '@/contracts/social';

const GROUPED: XNotificationKind[] = ['like', 'repost', 'follow'];
const KEEP_GROUPING = 24 * HOUR;
const REOPEN_WITHIN = 6 * HOUR;

type NewNotification = Omit<XNotification, 'id' | 'read' | 'others'> & {
  /** How many people altogether, named or not. */
  total?: number;
};

/**
 * Likes and reposts of one post, and new followers, collapse into one line ("Ana and 12 others liked your post") that
 * moves up when more people join. Once read, it only reopens while it is still recent. Everything else is its own line.
 */
export function mergeNotification(items: XNotification[], input: NewNotification): XNotification[] {
  const { total = 0, ...fresh } = input;
  const beyond = (named: number): number | undefined => Math.max(0, total - named) || undefined;
  if (GROUPED.includes(input.kind)) {
    const index = items.findIndex(
      (n) =>
        n.accountId === input.accountId &&
        n.kind === input.kind &&
        n.postId === input.postId &&
        input.at - n.at < (n.read ? REOPEN_WITHIN : KEEP_GROUPING) &&
        input.at >= n.at - KEEP_GROUPING
    );
    if (index >= 0) {
      const group = items[index];
      const actorIds = [...new Set([...input.actorIds, ...group.actorIds])];
      const shown = actorIds.slice(0, 12);
      const unnamed = (group.others ?? 0) + actorIds.length - shown.length;
      const merged: XNotification = {
        ...group,
        actorIds: shown,
        others: total ? beyond(shown.length) : unnamed || undefined,
        at: Math.max(group.at, input.at),
        text: input.text ?? group.text,
        read: false
      };
      return insert(
        items.filter((_, i) => i !== index),
        merged
      );
    }
  }
  return insert(items, { ...fresh, others: beyond(fresh.actorIds.length), id: newId('xn'), read: false });
}

/** Newest first, also when something from the past is delivered late. */
function insert(items: XNotification[], item: XNotification): XNotification[] {
  const index = items.findIndex(({ at }) => at <= item.at);
  return index < 0 ? [...items, item] : [...items.slice(0, index), item, ...items.slice(index)];
}

const nameOf = (id: Id | undefined): string => (id && accounts.get().byId[id]?.name) || 'Someone';

/** "Ana, Tom and 3 others" */
export function peopleLine(actorIds: Id[], others = 0): string {
  const [first, second] = actorIds;
  const rest = actorIds.length + others;
  if (rest <= 1) return nameOf(first);
  if (rest === 2 && second) return `${nameOf(first)} and ${nameOf(second)}`;
  return `${nameOf(first)} and ${(rest - 1).toLocaleString('en-US')} ${rest - 1 === 1 ? 'other' : 'others'}`;
}

const TITLES: Partial<Record<XNotificationKind, (who: string) => string>> = {
  like: (who) => `${who} liked your post`,
  repost: (who) => `${who} reposted your post`,
  reply: (who) => `${who} replied to you`,
  quote: (who) => `${who} quoted your post`,
  mention: (who) => `${who} mentioned you`,
  follow: (who) => `${who} followed you`
};

/** The filters of Settings > Notifications. Followed accounts always come through. */
function isQuiet(actorId: Id, { accountId, at }: NewNotification): boolean {
  const { quiet } = xSettings.get();
  const { following, followers } = relationsOf(accountId);
  if (!quiet || following[actorId]) return false;
  const actor = accounts.get().byId[actorId];
  return !!(
    quiet.notFollowing ||
    (quiet.notFollowers && !followers[actorId]) ||
    (quiet.noPhoto && actor && !actor.avatarUrl) ||
    (quiet.newAccounts && actor && at - actor.joinedAt < 30 * DAY)
  );
}

/** Adds to the notifications tab and, for what X would buzz the phone for, to Android's shade. */
export function tellPlayer(input: NewNotification): void {
  const actor = input.actorIds[0];
  const own = relationsOf(input.accountId);
  if (actor && (own.blocked[actor] || own.muted[actor])) return;
  const said = input.postId && !input.text ? posts.get().byId[input.postId]?.text.toLowerCase() : undefined;
  const talk = ['reply', 'quote', 'mention'].includes(input.kind);
  if (talk && said && xSettings.get().mutedWords.some((word) => said.includes(word.toLowerCase()))) return;
  if (actor && input.kind !== 'dm_request' && isQuiet(actor, input)) return;
  xNotifications.set((s) => ({ items: mergeNotification(s.items, input) }));

  const { push } = xSettings.get();
  const wanted =
    input.kind === 'like'
      ? push.likes
      : input.kind === 'repost'
        ? push.reposts
        : input.kind === 'follow'
          ? push.follows
          : input.kind === 'dm_request'
            ? push.messages
            : push.replies;
  if (!wanted) return;
  const group = xNotifications
    .get()
    .items.find((n) => n.accountId === input.accountId && n.kind === input.kind && n.postId === input.postId);
  const author = actor ? accounts.get().byId[actor] : undefined;
  const post = input.postId ? posts.get().byId[input.postId] : undefined;
  const title = TITLES[input.kind]?.(peopleLine(group?.actorIds ?? input.actorIds, group?.others)) ?? 'X';
  const key = `x:${input.kind}:${input.postId ?? input.accountId}`;
  if (GROUPED.includes(input.kind)) dismissNotifications((n) => n.group === key);
  notify({
    appId: 'x',
    title: author ? title : 'X',
    body: input.text ?? post?.text ?? (author ? `@${author.handle}` : ''),
    path: post && author ? pathOf(input, author.handle) : author ? `/${author.handle}` : '/notifications',
    avatarUrl: author?.avatarUrl || undefined,
    group: key,
    at: input.at,
    silent: GROUPED.includes(input.kind)
  });
}

function pathOf(input: NewNotification, actorHandle: string): string {
  const post = input.postId ? posts.get().byId[input.postId] : undefined;
  const handle = (post && accounts.get().byId[post.authorId]?.handle) ?? actorHandle;
  return input.kind === 'follow' ? `/${actorHandle}` : `/${handle}/status/${input.postId}`;
}

export function markNotificationsRead(accountId = myId()): void {
  if (!xNotifications.get().items.some((n) => n.accountId === accountId && !n.read)) return;
  xNotifications.set((s) => {
    for (const item of s.items) if (item.accountId === accountId) item.read = true;
  });
  dismissNotifications((n) => n.appId === 'x' && !n.path?.startsWith('/messages'));
}

export const systemNote = (
  accountId: Id,
  kind: XNotificationKind,
  text: string,
  postId?: Id,
  at?: Ms
): void => tellPlayer({ accountId, kind, text, postId, at: at ?? clock.now(), actorIds: [] });
