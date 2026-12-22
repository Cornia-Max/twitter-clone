import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { currentAccount } from '@/world/accounts';
import { accountsState } from '@/world/accounts-state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { XConversation, XMessage, XNotification, XTrend } from '@/contracts/social';
import type {
  Actions,
  Feed,
  FeedKind,
  ModerationCase,
  Relations,
  StoredAccount,
  StoredPost,
  XDraft,
  XSettings
} from './types';

export const MAX_POSTS = 5000;
const MAX_ACCOUNTS = 2500;

export const posts = createSlice('x.posts', () => ({ byId: {} as Record<Id, StoredPost> }), {
  compact: (s) => ({ byId: prunePosts(s.byId) })
});
export const accounts = createSlice('x.accounts', () => ({ byId: {} as Record<Id, StoredAccount> }), {
  compact: (s) => ({ byId: pruneAccounts(s.byId) })
});
export const relations = createSlice('x.relations', () => ({ byAccount: {} as Record<Id, Relations> }));
export const actions = createSlice('x.actions', () => ({ byAccount: {} as Record<Id, Actions> }));
export const feeds = createSlice('x.feeds', () => ({
  byAccount: {} as Record<Id, Partial<Record<FeedKind, Feed>>>
}));
export const xNotifications = createSlice('x.notifications', () => ({ items: [] as XNotification[] }), {
  compact: (s) => ({ items: s.items.slice(0, 600) })
});
export const dms = createSlice(
  'x.dms',
  () => ({ conversations: {} as Record<Id, XConversation>, messages: [] as XMessage[] }),
  { compact: (s) => ({ ...s, messages: s.messages.slice(-5000) }) }
);
export const drafts = createSlice('x.drafts', () => ({ drafts: [] as XDraft[], scheduled: [] as XDraft[] }));
export const trendState = createSlice('x.trends', () => ({ items: [] as XTrend[], at: 0 as Ms }));
export const moderation = createSlice(
  'x.moderation',
  () => ({
    cases: {} as Record<Id, ModerationCase>,
    /** Rule violations per account; they fade after half a year. */
    strikes: {} as Record<Id, { at: Ms; severity: number }[]>
  }),
  {
    compact: (s) => ({
      ...s,
      cases: Object.fromEntries(
        Object.entries(s.cases)
          .sort(([, a], [, b]) => b.openedAt - a.openedAt)
          .slice(0, 300)
      )
    })
  }
);
export const xSettings = createSlice('x.settings', (): XSettings => ({
  dmsFrom: 'everyone',
  readReceipts: true,
  protectedPosts: false,
  push: { likes: true, reposts: true, replies: true, follows: true, messages: true },
  mutedWords: []
}));
/** Bookkeeping of the living network. */
export const life = createSlice('x.life', () => ({
  /** Makes this world's few hundred regulars different from any other world's. */
  seed: '',
  lastAmbientAt: 0 as Ms,
  /** Threads that have been brought to life, by root or focused post. */
  threads: {} as Record<Id, { at: Ms; rounds: number }>,
  /** Topics the player engages with, by account. */
  taste: {} as Record<Id, Record<string, number>>,
  /** Attention the player got; decays. Feeds buzz() and sentiment(). */
  pulses: [] as { at: Ms; weight: number; mood: number }[],
  /** Attention trends inside this world get, by phrase. */
  stories: [] as { at: Ms; title: string; phrase: string; importance: number }[],
  /** Real accounts nobody could be found for, so they are not asked for again all the time. */
  missing: {} as Record<string, Ms>
}));
export const searches = createSlice(
  'x.searches',
  () => ({
    recent: [] as string[],
    cache: {} as Record<string, { at: Ms; postIds: Id[]; accountIds: Id[]; written: boolean }>
  }),
  {
    compact: (s) => ({
      ...s,
      cache: Object.fromEntries(
        Object.entries(s.cache)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 60)
      )
    })
  }
);
/** What is happening right now in this browser tab; never saved. */
export const session = createSlice(
  'x.session',
  () => ({
    /** Things being fetched or written, by key ('thread:123', 'search:cats', 'feed'). */
    busy: {} as Record<string, boolean>,
    /** Honest reason why people are missing, by the same key. */
    trouble: {} as Record<string, string>,
    /** Mounted X screens. */
    viewers: 0
  }),
  { persist: false }
);

export const emptyRelations = (): Relations => ({
  following: {},
  followers: {},
  blocked: {},
  muted: {},
  alerts: {}
});
export const emptyActions = (): Actions => ({
  liked: {},
  reposted: {},
  bookmarked: {},
  disliked: {},
  hidden: {}
});

const NO_RELATIONS = emptyRelations();
const NO_ACTIONS = emptyActions();
export const relationsOf = (accountId: Id | undefined): Relations =>
  (accountId && relations.get().byAccount[accountId]) || NO_RELATIONS;
export const actionsOf = (accountId: Id | undefined): Actions =>
  (accountId && actions.get().byAccount[accountId]) || NO_ACTIONS;

/** The X account the player is using, by id. */
export const myId = (): Id | undefined => currentAccount('x')?.id;
export const useMyId = (): Id | undefined => accountsState.use(({ current }) => ({ id: current.x })).id;
export const isMine = (accountId: Id): boolean => !!accounts.get().byId[accountId]?.isPlayer;

const FIRST_STATUS: Ms = 1288834974657;
/** Status ids look like X's: a 64-bit number whose high bits are the time. */
export function statusId(at: Ms): Id {
  const low = Math.floor(Math.random() * 4194304);
  return ((BigInt(Math.floor(at - FIRST_STATUS)) << 22n) | BigInt(low)).toString();
}

/* ------------------------------------------------------ index ----------------------------------------------------- */

export interface PostIndex {
  children: Map<Id, Id[]>;
  byAuthor: Map<Id, Id[]>;
  quotes: Map<Id, Id[]>;
  threads: Map<Id, Id[]>;
}
const push = (map: Map<Id, Id[]>, key: Id, id: Id): void => {
  const known = map.get(key);
  if (known) known.push(id);
  else map.set(key, [id]);
};

let indexed: { byId: Record<Id, StoredPost>; index: PostIndex } | undefined;
/** Who replied to, quoted or wrote what. Rebuilt lazily when posts changed; a few thousand entries take under 1 ms. */
export function postIndex(byId = posts.get().byId): PostIndex {
  if (indexed?.byId === byId) return indexed.index;
  const index: PostIndex = {
    children: new Map(),
    byAuthor: new Map(),
    quotes: new Map(),
    threads: new Map()
  };
  for (const id in byId) {
    const post = byId[id];
    push(index.byAuthor, post.authorId, id);
    if (post.replyToId) push(index.children, post.replyToId, id);
    if (post.rootId !== id) push(index.threads, post.rootId, id);
    if (post.quoteId) push(index.quotes, post.quoteId, id);
  }
  indexed = { byId, index };
  return index;
}

/** Posts can be written ahead of time; nobody sees them before their moment. */
export const isOut = (post: StoredPost | undefined, now = clock.now()): post is StoredPost =>
  !!post && post.createdAt <= now && post.status !== 'deleted' && post.status !== 'removed';

/* ------------------------------------------------------ bounds ---------------------------------------------------- */

/** Posts that must survive: written by, replied to, liked, saved or reposted by the player, and what they hang on. */
export function touchedPosts(byId: Record<Id, StoredPost>): Set<Id> {
  const keep = new Set<Id>();
  const threads = new Set<Id>();
  for (const post of Object.values(byId))
    if (isMine(post.authorId)) {
      keep.add(post.id);
      threads.add(post.rootId);
      if (post.quoteId) keep.add(post.quoteId);
      if (post.repostOfId) keep.add(post.repostOfId);
    }
  for (const { liked, bookmarked, reposted } of Object.values(actions.get().byAccount))
    for (const id of [...Object.keys(liked), ...Object.keys(bookmarked), ...Object.keys(reposted)])
      keep.add(id);
  for (const message of dms.get().messages) if (message.sharedPostId) keep.add(message.sharedPostId);
  for (const { postId } of xNotifications.get().items) if (postId) keep.add(postId);
  for (const id of [...keep]) {
    const root = byId[id]?.rootId;
    if (root) keep.add(root);
  }
  // Conversations the player is part of stay complete, newest first, as long as they are not absurdly long.
  const perThread = new Map<Id, number>();
  for (const post of Object.values(byId).sort((a, b) => b.createdAt - a.createdAt))
    if (threads.has(post.rootId)) {
      const count = perThread.get(post.rootId) ?? 0;
      if (count < 400) keep.add(post.id);
      perThread.set(post.rootId, count + 1);
    }
  return keep;
}

export function prunePosts(byId: Record<Id, StoredPost>, max = MAX_POSTS): Record<Id, StoredPost> {
  const all = Object.values(byId);
  if (all.length <= max) return byId;
  const keep = touchedPosts(byId);
  const rest = all.filter(({ id }) => !keep.has(id)).sort((a, b) => b.createdAt - a.createdAt);
  // Leave some room, so this does not run again for every new post.
  for (const { id } of rest.slice(0, Math.max(0, Math.floor(max * 0.9) - keep.size))) keep.add(id);
  // A reply without its thread or a quote without its post makes no sense.
  for (const id of [...keep]) {
    const { quoteId, rootId } = byId[id] ?? {};
    if (quoteId) keep.add(quoteId);
    if (rootId) keep.add(rootId);
  }
  return Object.fromEntries(all.filter(({ id }) => keep.has(id)).map((post) => [post.id, post]));
}

function pruneAccounts(byId: Record<Id, StoredAccount>): Record<Id, StoredAccount> {
  const all = Object.values(byId);
  if (all.length <= MAX_ACCOUNTS) return byId;
  const used = new Set<Id>(Object.values(posts.get().byId).map(({ authorId }) => authorId));
  for (const r of Object.values(relations.get().byAccount))
    for (const id of [...Object.keys(r.following), ...Object.keys(r.followers), ...Object.keys(r.blocked)])
      used.add(id);
  for (const { memberIds } of Object.values(dms.get().conversations))
    for (const id of memberIds) used.add(id);
  for (const { actorIds } of xNotifications.get().items) for (const id of actorIds) used.add(id);
  return Object.fromEntries(all.filter((a) => a.isPlayer || used.has(a.id)).map((a) => [a.id, a]));
}

/** Drops what the saved copy drops, so memory stays bounded in long sessions too. */
export function tidy(): void {
  const keptPosts = prunePosts(posts.get().byId);
  if (keptPosts !== posts.get().byId) posts.set(() => ({ byId: keptPosts }));
  const keptAccounts = pruneAccounts(accounts.get().byId);
  if (keptAccounts !== accounts.get().byId) accounts.set(() => ({ byId: keptAccounts }));
  life.set((s) => {
    const now = clock.now();
    s.pulses = s.pulses.filter(({ at }) => now - at < 45 * DAY).slice(-300);
    s.stories = s.stories.filter(({ at }) => now - at < 3 * DAY).slice(-60);
    for (const [id, { at }] of Object.entries(s.threads)) if (now - at > 14 * DAY) delete s.threads[id];
    for (const [handle, at] of Object.entries(s.missing)) if (now - at > DAY) delete s.missing[handle];
  });
}

/* ------------------------------------------------------ session --------------------------------------------------- */

export function setBusy(key: string, busy: boolean): void {
  session.set((s) => {
    if (busy) s.busy[key] = true;
    else delete s.busy[key];
  });
}
export function setTrouble(key: string, message?: string): void {
  if (session.get().trouble[key] === message) return;
  session.set((s) => {
    if (message) s.trouble[key] = message;
    else delete s.trouble[key];
  });
}
/** Marks X as on screen; background work slows down when nobody is looking. */
export function watchX(): Unsubscribe {
  session.set((s) => void s.viewers++);
  return () => session.set((s) => void s.viewers--);
}
export const xInFront = (): boolean =>
  session.get().viewers > 0 && (typeof document === 'undefined' || document.visibilityState !== 'hidden');

export const worldSeed = (): string => {
  const { seed } = life.get();
  if (seed) return seed;
  life.set((s) => void (s.seed = newId('w')));
  return life.get().seed;
};
