import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { dismissNotifications, notify } from '@/world/comms';
import { accounts, isOut, myId, posts, relationsOf, xNotifications, xSettings } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { XNotification, XNotificationKind } from '@/contracts/social';
import type { StoredPost } from './types';

const GROUPED: XNotificationKind[] = ['like', 'repost', 'follow'];
const KEEP_GROUPING = 24 * HOUR;
const REOPEN_WITHIN = 6 * HOUR;

type NewNotification = Omit<XNotification, 'id' | 'read' | 'others'> & {
  /** How many people altogether, named or not. */
  total?: number;
  /** People without a name who came along with these. */
  more?: number;
};

/**
 * Likes and reposts of one post, and new followers, collapse into one line ("Ana and 12 others liked your post") that
 * moves up when more people join. Once read, it only reopens while it is still recent. Everything else is its own line.
 */
export function mergeNotification(items: XNotification[], input: NewNotification): XNotification[] {
  const { total = 0, more = 0, ...fresh } = input;
  const alike = (n: XNotification): boolean =>
    n.accountId === input.accountId && n.kind === input.kind && n.postId === input.postId;
  /** `total` counts everybody. Whoever stands in another line about the same post is not counted twice. */
  const beyond = (named: number, group?: XNotification): number | undefined => {
    const elsewhere = items.filter((n) => n !== group && alike(n)).reduce((sum, n) => sum + peopleIn(n), 0);
    return Math.max(0, total - elsewhere - named) || undefined;
  };
  if (GROUPED.includes(input.kind)) {
    const index = items.findIndex(
      (n) =>
        alike(n) &&
        input.at - n.at < (n.read ? REOPEN_WITHIN : KEEP_GROUPING) &&
        input.at >= n.at - KEEP_GROUPING
    );
    if (index >= 0) {
      const group = items[index];
      const actorIds = [...new Set([...input.actorIds, ...group.actorIds])];
      const shown = actorIds.slice(0, 12);
      const unnamed = (group.others ?? 0) + more + actorIds.length - shown.length;
      const merged: XNotification = {
        ...group,
        actorIds: shown,
        others: total ? beyond(shown.length, group) : unnamed || undefined,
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
  const others = more || beyond(fresh.actorIds.length);
  return insert(items, { ...fresh, others, id: newId('xn'), read: false });
}

export const peopleIn = ({ actorIds, others = 0 }: XNotification): number => actorIds.length + others;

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
  const people = peopleLine(group?.actorIds ?? input.actorIds, group?.others);
  // Outside of X nothing else says that a real name was played.
  const played = author?.provenance === 'mirrored' ? `${author.name} (simulated)` : '';
  const title = TITLES[input.kind]?.(played ? people.replace(author!.name, () => played) : people) ?? 'X';
  const key = `x:${input.kind}:${input.postId ?? input.accountId}`;
  if (GROUPED.includes(input.kind)) dismissNotifications((n) => n.group === key);
  notify({
    appId: 'x',
    title: author ? title : 'X',
    body: input.text ?? (post ? bodyOf(post) : author ? `@${author.handle}` : ''),
    path: post && author ? pathOf(input, author.handle) : author ? `/${author.handle}` : '/notifications',
    avatarUrl: author?.avatarUrl || undefined,
    group: key,
    at: input.at,
    silent: GROUPED.includes(input.kind)
  });
}

/** What there is to read of a post in one line; a GIF or a photo without words says what it is. */
function bodyOf({ text, media, poll }: StoredPost): string {
  const kind = media[0]?.kind;
  return text || (kind === 'gif' ? 'GIF' : kind === 'video' ? 'Video' : kind ? 'Photo' : poll ? 'Poll' : '');
}

/** Whether what a notification is about can still be opened, and who of those in it still counts. */
export function standing(item: XNotification, now = clock.now()): XNotification | null {
  const { byId } = posts.get();
  const post = item.postId ? byId[item.postId] : undefined;
  // The decision about a removed post and what X says itself stay readable.
  if (!item.actorIds.length) return item;
  if (item.postId && item.kind !== 'follow') {
    if (!isOut(post, now) || post.status === 'limited') return null;
    const above = post.replyToId ?? post.quoteId;
    if (above && byId[above] && !isOut(byId[above], now)) return null;
  }
  const { blocked, muted } = relationsOf(item.accountId);
  const actorIds = item.actorIds.filter((id) => !blocked[id] && !muted[id]);
  if (!actorIds.length) return null;
  return actorIds.length === item.actorIds.length ? item : { ...item, actorIds };
}

/** The shade forgets what was deleted, and people who were blocked or muted. */
export function clearGone(): void {
  const gone = new Set(
    xNotifications.get().items.flatMap((n) => (standing(n) ? [] : [`x:${n.kind}:${n.postId ?? n.accountId}`]))
  );
  if (gone.size) dismissNotifications((n) => !!n.group && gone.has(n.group));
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
