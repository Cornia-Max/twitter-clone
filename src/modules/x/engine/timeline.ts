import { clock, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/connection';
import { importPosts } from './posts';
import { profilePosts } from './selectors';
import { accounts, reach, reachKey, session, setBusy, setTrouble } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { MirrorXProfile } from '@/contracts/mirror';
import type { Reach, TimelinePart } from './state';
import type { XProfileTab } from './types';

/* Somebody's real timeline, as far down as the player scrolls: X hands it out in pages of about twenty. */

/** A timeline read this long ago has new posts on top by now and starts again. */
const KEEP = 30 * MINUTE;
/** Timelines held at the same time. The posts of the others may be cleared away. */
const HELD = 6;
/** Pages read in one go while they bring nothing new for the list. */
const PATIENCE = 6;

/** The part of the timeline behind a tab of a real account's profile. */
export const partOf = (accountId: Id, tab: XProfileTab): TimelinePart | undefined => {
  const part = tab === 'reposts' ? 'posts' : tab;
  return (part === 'posts' || part === 'replies' || part === 'media') &&
    accounts.get().byId[accountId]?.provenance === 'mirrored'
    ? part
    : undefined;
};

function hold(key: string, next: Reach): void {
  reach.set((s) => {
    s.by[key] = next;
    const oldest = Object.entries(s.by).sort(([, a], [, b]) => b.at - a.at);
    for (const [other] of oldest.slice(HELD)) if (other !== key) delete s.by[other];
  });
}

/**
 * The first page of posts comes with the profile. What was read further down before stays good as long as the new page
 * still touches it; otherwise there would be a hole that nobody can see.
 */
export function startTimeline(accountId: Id, older: MirrorXProfile['older'], newestBefore: Ms): void {
  if (!older) return;
  const key = reachKey(accountId, 'posts');
  const known = reach.get().by[key];
  if (known && known.since <= older.than && older.than <= newestBefore) return;
  hold(key, { accountId, cursor: older.cursor, since: older.than, end: false, at: clock.now() });
}

/** Reads on when the player arrives at the end of what is there. */
export async function readOn(accountId: Id, tab: XProfileTab): Promise<void> {
  const part = partOf(accountId, tab);
  const handle = accounts.get().byId[accountId]?.handle;
  if (!part || !handle) return;
  const key = reachKey(accountId, part);
  if (session.get().busy[key] || reach.get().by[key]?.end) return;
  if (!isOnline()) return setTrouble(key, 'Something went wrong. Try reloading.');
  setBusy(key, true);
  setTrouble(key);
  try {
    for (let page = 0; page < PATIENCE; page++) {
      const from = reach.get().by[key];
      const last = profilePosts(accountId, tab).at(-1);
      const { posts, parents, cursor, failed } = await mirror.xPosts(handle, {
        kind: part,
        cursor: from?.cursor
      });
      if (failed) return setTrouble(key, 'Something went wrong. Try reloading.');
      importPosts([...(parents ?? []), ...posts]);
      hold(key, {
        accountId,
        cursor,
        since: Math.min(from?.since ?? Infinity, ...posts.map(({ createdAt }) => createdAt)),
        end: !cursor,
        at: from?.at ?? clock.now()
      });
      if (!cursor || profilePosts(accountId, tab).at(-1) !== last) return;
    }
  } finally {
    setBusy(key, false);
  }
}

/** Replies and media are timelines of their own: their first page comes when the tab is opened. */
export function openTimeline(accountId: Id, tab: XProfileTab): void {
  const part = partOf(accountId, tab);
  if (!part || part === 'posts') return;
  const key = reachKey(accountId, part);
  const known = reach.get().by[key];
  if (known && clock.now() - known.at < KEEP) return;
  if (known) reach.set((s) => void delete s.by[key]);
  void readOn(accountId, tab);
}
