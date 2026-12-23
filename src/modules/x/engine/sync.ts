import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { askAtOnce, freshnessOf } from '@/mirror/store';
import { cleanHandle, findAccount, isShell, localAccount, realAccountId, saveProfile } from './accounts';
import { CATALOGUE, listed } from './catalogue';
import { replace } from './counts';
import { countReaders, importPosts, postsBy } from './posts';
import { accounts, life, myId, posts, relationsOf, setBusy, setTrouble, xInFront } from './state';
import { startTimeline } from './timeline';
import { isOnline } from '@/os/connection';
import { leaderOf } from '@/world/governments';
import { getPlayer } from '@/world/player';
import type { Ms } from '@/contracts/common';
import type { StoredAccount, StoredPost, Topic } from './types';

/** How long a real profile is trusted while somebody looks at it. */
const FRESH = 6 * MINUTE;
const RETRY_MISSING = 15 * MINUTE;
/** Handles whose source did not answer, and when. Not the same as an account that does not exist. */
const unreached = new Map<string, Ms>();
const inFlight = new Map<string, Promise<StoredAccount | null>>();
const profileKey = (handle: string): string => `x/profile?handle=${handle}`;

let failures = 0;
let pausedUntil: Ms = 0;
export const mirrorResting = (): boolean => clock.now() < pausedUntil;

/** The account behind a handle: local people first, then the real X. Known real accounts are refreshed when stale. */
export function lookup(handle: string, maxAge = FRESH): Promise<StoredAccount | null> {
  const wanted = cleanHandle(handle);
  if (!/^\w{1,15}$/.test(wanted)) return Promise.resolve(null);
  const known = findAccount(wanted) ?? localAccount(wanted);
  if (known && known.provenance !== 'mirrored' && !known.id.startsWith('x_')) return Promise.resolve(known);
  const now = clock.now();
  // A source that was busy left the banner out: worth another look sooner.
  const age = now - (known?.mirroredAt ?? 0);
  if (known && age >= 0 && age < (known.bannerUrl ? maxAge : Math.min(maxAge, 2 * MINUTE)))
    return Promise.resolve(known);
  if (!known && now - (life.get().missing[wanted] ?? 0) < RETRY_MISSING) return Promise.resolve(null);

  if (now - (unreached.get(wanted) ?? 0) < MINUTE) return Promise.resolve(known ?? null);

  const running = inFlight.get(wanted);
  if (running) return running;
  const work = fetchProfile(wanted)
    .catch(() => null)
    .then((found) => found ?? known ?? null)
    .finally(() => inFlight.delete(wanted));
  inFlight.set(wanted, work);
  return work;
}

/**
 * For a username the player typed: the account, or in words why it is not here. Asks again at once where a lookup by
 * itself would wait a while.
 */
export async function findOnX(handle: string): Promise<{ account?: StoredAccount; why: string }> {
  if (!isOnline())
    return {
      account: findAccount(cleanHandle(handle)),
      why: 'You’re offline. Connect to the internet and try again.'
    };
  const wanted = cleanHandle(handle);
  unreached.delete(wanted);
  askAtOnce(profileKey(wanted));
  const account = (await lookup(wanted)) ?? undefined;
  return {
    account,
    why: unreached.has(wanted)
      ? `X isn’t answering right now, so @${handle} can’t be looked up. Try again in a moment.`
      : `@${handle} doesn’t exist on X.`
  };
}

async function fetchProfile(handle: string): Promise<StoredAccount | null> {
  const profile = await mirror.xProfile(handle);
  if (!profile) {
    failures++;
    if (failures >= 6) {
      pausedUntil = clock.now() + Math.min(30, 2 ** (failures - 5)) * MINUTE;
      setTrouble('feed', 'Real posts can’t be reached right now.');
    }
    // "No such account" needs an actual answer, and even that is wrong now and then about accounts known to exist.
    if (freshnessOf(profileKey(handle)) === 'fresh' && !listed(handle))
      life.set((s) => void (s.missing[handle] = clock.now()));
    else unreached.set(handle, clock.now());
    return null;
  }
  unreached.delete(handle);
  failures = 0;
  pausedUntil = 0;
  setTrouble('feed');
  const account = saveProfile(profile);
  if (life.get().missing[handle]) life.set((s) => void delete s.missing[handle]);
  const newest = postsBy(account.id).find(({ provenance }) => provenance === 'mirrored')?.createdAt ?? 0;
  importPosts([...(profile.highlights ?? []), ...profile.latest]);
  startTimeline(account.id, profile.older, newest);
  countReaders(account);
  if (isShell(profile)) void replace(handle);
  return account;
}

/** Runs jobs a few at a time: the mirror is a shared public resource. */
export async function inParallel<T>(
  items: T[],
  width: number,
  run: (item: T) => Promise<unknown>
): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(width, queue.length) }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await run(next);
    })
  );
}

/** Which real accounts to read next: whoever the player follows, then what they care about, then everybody else. */
export function nextToRefresh(count: number, now = clock.now()): string[] {
  const { byId } = accounts.get();
  const following = relationsOf(myId()).following;
  const taste = life.get().taste[myId() ?? ''] ?? {};
  const liked = Math.max(1, ...Object.values(taste));
  const wanted = new Map<string, number>();
  for (const { handle, topic } of CATALOGUE)
    wanted.set(handle.toLowerCase(), 1 + (2 * (taste[topic] ?? 0)) / liked);
  // After a skip the latest of those who were read before is as old as the skip. Of others it is news.
  const skipped = clock.ahead() > HOUR;
  const own = leaderOf(getPlayer()?.home.countryCode || 'US')?.handle;
  if (own) wanted.set(own.toLowerCase(), 3);
  for (const id of Object.keys(following)) {
    const account = byId[id];
    if (account?.provenance === 'mirrored') wanted.set(account.handle.toLowerCase(), 5);
  }
  return [...wanted]
    .map(([handle, weight]) => {
      const at = byId[realAccountId(handle)]?.mirroredAt ?? 0;
      const age = Math.min(now - at, DAY);
      const missing =
        now - (life.get().missing[handle] ?? 0) < 6 * HOUR || now - (unreached.get(handle) ?? 0) < 5 * MINUTE;
      return {
        handle,
        score:
          age < 8 * MINUTE || missing
            ? 0
            : (age / HOUR + 1) * weight * (skipped && !at ? 3 : 1) * chaos.float(0.5, 1.5)
      };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ handle }) => handle);
}

/** A first look at the real X: enough accounts across subjects to fill a timeline. */
export async function fillFeed(onProgress: () => void, count = 26): Promise<void> {
  if (mirrorResting() || !isOnline()) return;
  setBusy('feed', true);
  try {
    const seen = new Map<Topic, number>();
    const varied = nextToRefresh(CATALOGUE.length).filter((handle) => {
      const topic = CATALOGUE.find((entry) => entry.handle.toLowerCase() === handle)?.topic;
      if (!topic) return true;
      seen.set(topic, (seen.get(topic) ?? 0) + 1);
      return (seen.get(topic) ?? 0) <= 3;
    });
    await inParallel(varied.slice(0, count), 4, async (handle) => {
      if (mirrorResting()) return;
      await lookup(handle);
      onProgress();
    });
  } finally {
    setBusy('feed', false);
  }
}

/** The accounts people follow for one subject. */
export async function fillTopic(topic: Topic, onProgress: () => void): Promise<void> {
  if (mirrorResting() || !isOnline()) return;
  const about = new Set(
    CATALOGUE.filter((entry) => entry.topic === topic).map(({ handle }) => handle.toLowerCase())
  );
  const key = `topic:${topic}`;
  setBusy(key, true);
  try {
    const handles = nextToRefresh(CATALOGUE.length).filter((handle) => about.has(handle));
    await inParallel(handles.slice(0, 9), 4, async (handle) => {
      await lookup(handle);
      onProgress();
    });
  } finally {
    setBusy(key, false);
  }
}

let rotatedAt: Ms = 0;
/**
 * Keeps real posts coming: a couple of accounts every minute on screen, rarely when nobody looks. By the real clock: the
 * real X does not post faster because this world runs faster.
 */
export async function rotate(): Promise<boolean> {
  const now = Date.now();
  if (mirrorResting() || !isOnline() || now - rotatedAt < (xInFront() ? 50_000 : 12 * MINUTE)) return false;
  rotatedAt = now;
  const handles = nextToRefresh(xInFront() ? 3 : 1);
  await inParallel(handles, 3, (handle) => lookup(handle));
  return handles.length > 0;
}

/** Newest real posts anywhere in the store, for prompts and tests. */
export const newestReal = (limit: number): StoredPost[] =>
  Object.values(posts.get().byId)
    .filter((p) => p.provenance === 'mirrored' && !p.repostOfId && !p.replyToId && p.text.length > 20)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
