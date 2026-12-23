import { useCallback, useEffect, useMemo, useState } from 'react';
import { clock, HOUR, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { isOnline, os, useOnScreen } from '@/os/api';
import { useActor } from '@/world/actors';
import { cleanHandle, findAccount, isBrought, localAccount, playerAccounts, viewAccount } from './accounts';
import { wantCounts } from './counts';
import { canMessage, conversationOf, markRead, messagesOf, sendMessage } from './dms';
import {
  backAt,
  extendFeed,
  isBehind,
  refillFeed,
  renewFeed,
  restartFeed,
  showPending,
  topicTimeline
} from './feed';
import { stillGrowing } from './metrics';
import { casesAgainst, postingBlock } from './moderation';
import { countViews, fetchArticle, fetchPost, GONE, loadCard, quotesOf, repliesTo, viewPost } from './posts';
import { openProfile } from './profiles';
import { matchAccounts, runSearch, searchKey, searchPosts, spelledRight, suggest } from './search';
import {
  asThreads,
  conversationList,
  notificationsFor,
  profilePosts,
  threadOf,
  whoToFollow
} from './selectors';
import {
  accounts,
  actions,
  actionsOf,
  dms,
  drafts,
  feeds,
  isOut,
  life,
  moderation,
  posts,
  reach,
  reachKey,
  relations,
  searches,
  session,
  trendState,
  useMyId,
  watchX,
  xNotifications,
  xInFront,
  xSettings
} from './state';
import { fillFeed, fillTopic } from './sync';
import { enliven, showMore, showQuotes } from './threads';
import { mayShowMore, quotesKey } from './waves';
import { openTimeline, partOf, readOn } from './timeline';
import { mixTrends, refreshTrends, worldTrends } from './trends';
import type { Id, MediaItem } from '@/contracts/common';
import type { XNotification, XPost, XTrend } from '@/contracts/social';
import type { ConversationView, ReplyOrder, ThreadView } from './selectors';
import type {
  ActResult,
  FeedKind,
  ModerationCase,
  StoredAccount,
  StoredMessage,
  Topic,
  XDraft,
  XNotificationTab,
  XProfileTab,
  XSearchTab,
  XSettings
} from './types';

const useBusy = (key: string): { busy: boolean; trouble?: string } =>
  session.use((s) => ({ busy: !!s.busy[key], trouble: s.trouble[key] }));
/** While the player can see it, X stays lively. In the background its screens stay mounted and nobody looks. */
export const useXVisible = (): void => {
  const onScreen = useOnScreen('x');
  useEffect(() => (onScreen ? watchX() : undefined), [onScreen]);
};

/* ------------------------------------------------------ accounts -------------------------------------------------- */

/** Any account by id or handle, with its follower count of this moment. */
export function useXAccount(idOrHandle: Id | undefined): StoredAccount | undefined {
  const now = useNow(10 * SECOND);
  const stored = accounts.use((s) => ({
    account: idOrHandle ? (s.byId[idOrHandle] ?? findAccount(idOrHandle)) : undefined
  })).account;
  // The player's own counts live in other slices.
  const own = relations.use((s) => ({ own: stored?.isPlayer ? s.byAccount[stored.id] : undefined })).own;
  const written = posts.use((s) => (stored?.isPlayer ? s.byId : undefined));
  // Whether the player follows them counts, too.
  const mine = relations.use((s) =>
    stored && !stored.isPlayer ? Object.values(s.byAccount).filter((r) => r.following[stored.id]).length : 0
  );
  const hour = Math.floor(now / HOUR);
  useEffect(() => {
    if (stored?.id) wantCounts([stored.id]);
  }, [stored?.id, hour]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => stored && viewAccount(stored, now), [stored, now, own, written, mine]);
}

/** The numbers of an account are being read at this moment. */
export const useCounting = (handle: string): boolean =>
  session.use((s) => {
    const wanted = cleanHandle(handle);
    return !!s.busy[`counts:${wanted}`] || !!s.busy[`profile:${wanted}`];
  });

/** The X account in use; undefined while logged out. */
export const useMe = (): StoredAccount | undefined => useXAccount(useMyId());

/** All X accounts of the player (personal, company...). Switch with `switchAccount(id)` from '@/world/accounts'. */
export function useMyAccounts(): StoredAccount[] {
  const current = useMyId();
  const all = accounts.use((s) => Object.values(s.byId).filter((a) => a.isPlayer));
  return useMemo(
    () =>
      all.length ? playerAccounts().sort((a, b) => Number(b.id === current) - Number(a.id === current)) : [],
    [all, current]
  );
}

/** Why the player cannot post right now ("locked for 12 hours", "suspended"), or null. */
export function usePostingBlock(): ReturnType<typeof postingBlock> {
  const me = useMe();
  const now = useNow(30 * SECOND);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => postingBlock(me?.id), [me?.id, me?.locked, me?.suspended, now]);
}

export interface RelationView {
  following: boolean;
  followedBy: boolean;
  blocked: boolean;
  muted: boolean;
  alerts: boolean;
  /** They blocked the player. */
  blockedMe: boolean;
}
export function useRelation(accountId: Id | undefined): RelationView {
  const my = useMyId();
  const actorId = accounts.use((s) => ({ id: accountId ? s.byId[accountId]?.actorId : undefined })).id;
  const actor = useActor(actorId ?? accountId);
  const own = relations.use((s) => {
    const r = my ? s.byAccount[my] : undefined;
    const id = accountId ?? '';
    return {
      following: !!r?.following[id],
      followedBy: !!r?.followers[id],
      blocked: !!r?.blocked[id],
      muted: !!r?.muted[id],
      alerts: !!r?.alerts[id]
    };
  });
  return { ...own, blockedMe: !!actor?.relation.blockedPlayer };
}

export interface ProfileView {
  account?: StoredAccount;
  relation: RelationView;
  /** The envelope button: `ok`, or the reason why X does not offer it. */
  messaging: ActResult;
  loading: boolean;
  /** Nobody here nor on the real X has this handle (or the mirror cannot be reached: see `trouble`). */
  missing: boolean;
  trouble?: string;
  retry: () => void;
}
export function useProfile(handle: string): ProfileView {
  useXVisible();
  const wanted = cleanHandle(handle);
  const my = useMyId();
  const account = useXAccount(wanted);
  const relation = useRelation(account?.id);
  const { busy, trouble } = useBusy(`profile:${wanted}`);
  const refreshAt = useNow(5 * MINUTE);
  useEffect(() => {
    const known = findAccount(wanted);
    if (!wanted || (known?.isPlayer && !isBrought(known))) return;
    // The real X knows a renamed company by its old name.
    void openProfile(known?.changed?.handle ? known.id.replace(/^x_/, '') : wanted);
  }, [wanted, refreshAt]);
  const absent = life.use((s) => s.missing[wanted] !== undefined) || !/^\w{1,15}$/.test(wanted);
  // Somebody real nobody could find on X is not there, whatever was believed about their handle.
  const known = account ? !(account.unread && absent) : !!localAccount(wanted);
  const messaging = useMemo(
    () =>
      my && account
        ? canMessage(my, account.id)
        : { ok: false as const, message: 'Log in to send messages.' },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [my, account?.id, account?.dms, relation.blocked, relation.followedBy, relation.blockedMe]
  );
  return {
    account,
    relation,
    messaging,
    // Of somebody whose posts are being written nobody says that there are none.
    loading:
      !trouble &&
      ((!known && !absent) || (account?.provenance === 'fictional' && (busy || !account.fleshedOut))),
    missing: !known && !busy && absent,
    trouble,
    retry: useCallback(() => void openProfile(wanted, true), [wanted])
  };
}

export interface ProfilePosts {
  ids: Id[];
  pinnedId?: Id;
  /** The same as `ids`, with threads joined. Only for the posts tab. */
  threads?: Id[][];
}
export function useProfilePosts(handle: string, tab: XProfileTab = 'posts'): ProfilePosts {
  const now = useNow(10 * SECOND);
  const account = useXAccount(cleanHandle(handle));
  reach.use((s) => s.by);
  const ids = posts.use(() => (account ? profilePosts(account.id, tab, now) : []));
  const liked = actions.use((s) => (tab === 'likes' && account ? s.byAccount[account.id]?.liked : undefined));
  return useMemo(() => {
    const pinnedId =
      tab === 'posts' && account?.pinnedPostId && ids.includes(account.pinnedPostId)
        ? account.pinnedPostId
        : undefined;
    const list = tab === 'likes' && account ? profilePosts(account.id, 'likes', now) : ids;
    const rest = pinnedId ? list.filter((id) => id !== pinnedId) : list;
    return { ids: rest, pinnedId, threads: tab === 'posts' ? asThreads(rest) : undefined };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, liked, tab, account?.id, account?.pinnedPostId]);
}

export interface OlderPosts {
  loading: boolean;
  /** X did not answer; `more` tries again. */
  trouble?: string;
  /** Nothing older exists, or this account has no real timeline to read on in. */
  end: boolean;
  more: () => void;
}
/** Scrolling back through the real timeline behind a profile. */
export function useOlderPosts(accountId: Id, tab: XProfileTab): OlderPosts {
  const part = partOf(accountId, tab);
  const key = part ? reachKey(accountId, part) : '';
  const { busy, trouble } = useBusy(key);
  const end = reach.use((s) => s.by[key]?.end ?? false) || !part;
  useEffect(() => openTimeline(accountId, tab), [accountId, tab]);
  const more = useCallback(() => void readOn(accountId, tab), [accountId, tab]);
  return { loading: busy, trouble, end, more };
}

/** Known followers or followees of one of the player's accounts, newest first. */
export function useFollowList(accountId: Id | undefined, kind: 'followers' | 'following'): StoredAccount[] {
  const list = relations.use((s) => (accountId ? s.byAccount[accountId]?.[kind] : undefined));
  const byId = accounts.use((s) => s.byId);
  return useMemo(
    () =>
      Object.entries(list ?? {})
        .sort(([, a], [, b]) => b - a)
        .flatMap(([id]) => (byId[id] ? [viewAccount(byId[id])] : [])),
    [list, byId]
  );
}

export function useWhoToFollow(limit = 3): StoredAccount[] {
  const my = useMyId();
  const ids = accounts.use(() => whoToFollow(limit, life.get().taste[my ?? ''] ?? {}).map(({ id }) => id));
  const byId = accounts.use((s) => s.byId);
  return useMemo(() => ids.flatMap((id) => (byId[id] ? [byId[id]] : [])), [ids, byId]);
}

/* ------------------------------------------------------- posts ---------------------------------------------------- */

/** One post with living numbers and the player's own marks. Fetches quoted and linked real posts by itself. */
export function usePost(id: Id | undefined): XPost | undefined {
  const stored = posts.use((s) => ({ post: id ? s.byId[id] : undefined })).post;
  const my = useMyId();
  const viewer = actions.use((s) => {
    const mine = my ? s.byAccount[my] : undefined;
    const key = id ?? '';
    return [mine?.liked[key], mine?.reposted[key], mine?.bookmarked[key], mine?.disliked[key]];
  });
  const beat = useNow(stored && stillGrowing(stored.waves, clock.now()) ? 4 * SECOND : MINUTE);
  const replies = posts.use(() => (id ? repliesTo(id, beat).length : 0));
  const hasText = !!stored?.text;
  useEffect(() => {
    if (!id) return;
    if (!stored) void fetchPost(id);
    else {
      countViews(id);
      if (hasText) void loadCard(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, !stored, hasText]);
  return useMemo(
    () => stored && viewPost(stored, beat, actionsOf(my), replies),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stored, beat, my, viewer, replies]
  );
}

/** Whether the phone has a line. Without one X shows what it had, and nothing new. */
export const useOnline = (): boolean => os.use((s) => isOnline(s));

export interface TimelineView {
  /** Post ids to draw with `usePost`. An entry with `repostOfId` is "<author> reposted" that post. */
  ids: Id[];
  /** New posts waiting behind "Show N posts". */
  pending: number;
  /** Faces for the "posted" pill. */
  pendingAuthors: StoredAccount[];
  showNew: () => void;
  /** Call near the end of the list. False when there is nothing older. */
  loadMore: () => boolean;
  /** Looks at the real X; what is new waits for `showNew`. */
  refresh: () => Promise<void>;
  /** Counts how often the player came back after a while: a new timeline is due. */
  returns: number;
  /** Everything on top is from another day, though something newer is waiting. */
  behind: boolean;
  loading: boolean;
  trouble?: string;
}
export function useTimeline(kind: FeedKind): TimelineView {
  useXVisible();
  const my = useMyId();
  const feed = feeds.use((s) => ({ feed: s.byAccount[my ?? 'guest']?.[kind] })).feed;
  const { busy, trouble } = useBusy('feed');
  const now = useNow(12 * SECOND);
  const [returns, setReturns] = useState(0);
  const online = useOnline();
  useEffect(() => {
    if (!online) return;
    if (xInFront() && backAt(kind)) {
      restartFeed(kind);
      setReturns((n) => n + 1);
    }
    refillFeed(kind);
  }, [kind, now, my, online]);
  useEffect(() => {
    if ((feeds.get().byAccount[my ?? 'guest']?.foryou?.ids.length ?? 0) < 20)
      void fillFeed(() => refillFeed(kind));
  }, [kind, my, online]);
  const byId = posts.use((s) => s.byId);
  const muted = relations.use((s) => (my ? s.byAccount[my] : undefined));
  const hidden = actions.use((s) => (my ? s.byAccount[my]?.hidden : undefined));
  const known = accounts.use((s) => s.byId);

  const visible = useCallback(
    (id: Id): boolean => {
      const post = byId[id];
      if (!isOut(post)) return false;
      const shown = post.repostOfId ? byId[post.repostOfId] : post;
      if (!isOut(shown) || hidden?.[shown.id]) return false;
      return [post.authorId, shown.authorId].every((a) => !muted?.blocked[a] && !muted?.muted[a]);
    },
    [byId, hidden, muted]
  );
  const ids = useMemo(() => (feed?.ids ?? []).filter(visible), [feed, visible]);
  const pending = useMemo(() => (feed?.pending ?? []).filter(visible), [feed, visible]);
  const pendingAuthors = useMemo(
    () =>
      [...new Set(pending.map((id) => byId[id].authorId))]
        .slice(0, 3)
        .flatMap((id) => (known[id] ? [known[id]] : [])),
    [pending, byId, known]
  );
  return {
    ids,
    pending: pending.length,
    pendingAuthors,
    showNew: useCallback(() => showPending(kind), [kind]),
    loadMore: useCallback(() => isOnline() && extendFeed(kind), [kind]),
    refresh: useCallback(async () => {
      if (!isOnline()) return;
      await fillFeed(() => undefined, 10);
      renewFeed(kind);
    }, [kind]),
    returns,
    // While the accounts are still being read, a few more seconds bring a whole page instead of two posts.
    behind: pending.length >= (busy ? 10 : 1) && isBehind(ids, now),
    loading: busy,
    trouble: online ? trouble : 'Something went wrong. Check your connection and try again.'
  };
}

/** The timeline of one subject. It keeps still while it is being read. */
export function useTopicTimeline(topic: Topic): {
  ids: Id[];
  loading: boolean;
  refresh: () => Promise<void>;
} {
  useXVisible();
  const { busy } = useBusy(`topic:${topic}`);
  const [ids, setIds] = useState(() => topicTimeline(topic));
  const refresh = useCallback(async () => {
    await fillTopic(topic, () => setIds((known) => (known.length < 10 ? topicTimeline(topic) : known)));
    setIds(topicTimeline(topic));
  }, [topic]);
  useEffect(() => {
    if (topicTimeline(topic).length < 20) void refresh();
  }, [topic, refresh]);
  return { ids, loading: busy, refresh };
}

export interface ThreadState extends ThreadView {
  post?: XPost;
  /** People are writing replies right now. */
  writing: boolean;
  /** Honest reason why nobody answers (no key, budget used up). */
  trouble?: string;
  /** Why the post itself is not here. */
  absence?: string;
  /** It does not exist, as opposed to X not answering. */
  missing: boolean;
  /** Puts everything in its order again, with what was `waiting`. */
  showNew: () => void;
  /** "Show more replies": whether the number under the post promises more than stands here, and how to get them. */
  more: { left: boolean; busy: boolean; trouble?: string; show: () => void };
  /** Asks X for the post once more. */
  retry: () => void;
}
const NOTHING: ThreadView = { ancestors: [], groups: [], hidden: [], concealed: [], waiting: 0 };
export function useThread(id: Id, order: ReplyOrder = 'relevant'): ThreadState {
  useXVisible();
  const post = usePost(id);
  const now = useNow(4 * SECOND);
  const revive = useNow(5 * MINUTE);
  const { busy, trouble } = useBusy(`thread:${id}`);
  const absence = useBusy(`post:${id}`).trouble;
  const exists = !!post;
  useEffect(() => {
    if (!exists) return;
    void enliven(id);
    const parent = posts.get().byId[id]?.replyToId;
    if (parent) void fetchPost(parent);
  }, [id, exists, revive]);
  const byId = posts.use((s) => s.byId);
  const own = relations.use((s) => s.byAccount);
  const mine = actions.use((s) => s.byAccount);
  // What is on the page, so that nothing in it moves while it is being read. Another order starts afresh.
  const [round, setRound] = useState(0);
  const [page, setPage] = useState({ id, order, round: -1, view: NOTHING });
  const shown = page.id === id && page.order === order && page.round === round ? page.view : undefined;
  const view = useMemo<ThreadView>(
    () => (byId[id] ? threadOf(byId[id], now, { order, shown }) : NOTHING),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [byId, id, order, round, now, own, mine]
  );
  if (page.view !== view || !shown) setPage({ id, order, round, view });
  const more = useBusy(`more:${id}`);
  const answers = view.groups.length + view.hidden.length + view.concealed.length;
  const opened = life.use((s) => s.more[id] ?? 0);
  const left = !!post && post.metrics.replies > answers && mayShowMore(opened);
  return {
    ...view,
    post,
    writing: busy,
    trouble,
    absence: post ? undefined : absence,
    missing: !post && absence === GONE,
    showNew: useCallback(() => setRound((n) => n + 1), []),
    more: { ...more, left, show: useCallback(() => void showMore(id), [id]) },
    retry: useCallback(() => void fetchPost(id, undefined, true), [id])
  };
}

/** Who showed a post to their followers. They are written when somebody wants to read them. */
export function useQuotes(id: Id): {
  ids: Id[];
  left: boolean;
  busy: boolean;
  trouble?: string;
  show: () => void;
} {
  useXVisible();
  const post = usePost(id);
  const now = useNow(10 * SECOND);
  const ids = posts.use(() => quotesOf(id, now).map((one) => one.id));
  const key = quotesKey(id);
  const { busy, trouble } = useBusy(key);
  const opened = life.use((s) => s.more[key] ?? 0);
  const left = !!post && post.metrics.quotes > ids.length && mayShowMore(opened);
  const show = useCallback(() => void showQuotes(id), [id]);
  const empty = left && !ids.length && !busy && !trouble;
  useEffect(() => {
    if (empty) show();
  }, [empty, show]);
  return { ids, left, busy, trouble, show };
}

/** The article on a post, with the rest of it when only its beginning is known. */
export function useArticle(id: Id): { post?: XPost; trouble?: string; more: () => void } {
  const post = usePost(id);
  const { trouble } = useBusy(`article:${id}`);
  const partial = !!post?.article?.partial;
  const more = useCallback(() => void fetchArticle(id), [id]);
  useEffect(() => {
    if (partial) more();
  }, [partial, more]);
  return { post, trouble, more };
}

export const useBookmarks = (): Id[] => {
  const my = useMyId();
  const saved = actions.use((s) => (my ? s.byAccount[my]?.bookmarked : undefined));
  const byId = posts.use((s) => s.byId);
  return useMemo(
    () =>
      Object.entries(saved ?? {})
        .sort(([, a], [, b]) => b - a)
        .flatMap(([id]) => (isOut(byId[id]) ? [id] : [])),
    [saved, byId]
  );
};

export const useDrafts = (): { drafts: XDraft[]; scheduled: XDraft[] } => {
  const my = useMyId();
  return {
    drafts: drafts.use((s) => s.drafts.filter((d) => d.accountId === my)),
    scheduled: drafts.use((s) => s.scheduled.filter((d) => d.accountId === my))
  };
};

/* --------------------------------------------------- notifications ------------------------------------------------ */

export function useXNotifications(tab: XNotificationTab = 'all'): { items: XNotification[]; unread: number } {
  const my = useMyId();
  const now = useNow(5 * SECOND);
  const all = xNotifications.use((s) => s.items);
  // What they are about changes too: likes are added, posts deleted, people blocked.
  const byId = posts.use((s) => s.byId);
  const own = relations.use((s) => s.byAccount);
  const items = useMemo(
    () => notificationsFor(my, tab, now, all),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [my, tab, now, all, byId, own]
  );
  return { items, unread: items.filter((n) => !n.read).length };
}

/** Numbers for the tab bar badges. */
export function useXBadges(): { notifications: number; messages: number } {
  const my = useMyId();
  const { unread } = useXNotifications('all');
  const messages = dms.use(
    () =>
      conversationList(my).filter((c) => c.unread && !c.conversation.muted && !c.conversation.request).length
  );
  return { notifications: unread, messages };
}

/** Decisions about the player's posts and account, newest first; appeal with `appealCase(id, text)`. */
export function useMyCases(): ModerationCase[] {
  const my = useMyId();
  return moderation.use(() => casesAgainst(my));
}

/* ----------------------------------------------------- messages -------------------------------------------------- */

export function useConversations(): { inbox: ConversationView[]; requests: ConversationView[] } {
  const my = useMyId();
  const state = dms.use();
  const known = accounts.use((s) => s.byId);
  return useMemo(() => {
    const all = conversationList(my);
    return {
      inbox: all.filter(({ conversation }) => !conversation.request),
      requests: all.filter(({ conversation }) => conversation.request)
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [my, state, known]);
}

export interface ConversationState {
  view?: ConversationView;
  messages: StoredMessage[];
  /** Who is typing right now. */
  typing?: StoredAccount;
  /** Whether the player may write here, or X's reason why not. */
  can: ActResult;
  send: (text: string, extra?: { media?: MediaItem[]; sharedPostId?: Id; replyToId?: Id }) => Promise<void>;
  markRead: () => void;
}
export function useConversation(id: Id): ConversationState {
  useXVisible();
  const conversation = dms.use((s) => ({ c: s.conversations[id] })).c;
  const messages = dms.use(() => messagesOf(id));
  const known = accounts.use((s) => s.byId);
  const own = relations.use((s) => (conversation ? s.byAccount[conversation.accountId] : undefined));
  return useMemo(() => {
    const members = (conversation?.memberIds ?? [])
      .filter((m) => m !== conversation?.accountId)
      .flatMap((m) => (known[m] ? [viewAccount(known[m])] : []));
    return {
      view: conversation && { conversation, others: members, last: messages.at(-1), unread: 0 },
      messages,
      typing: conversation?.typingId ? known[conversation.typingId] : undefined,
      can: !conversation
        ? { ok: false, message: 'This conversation doesn’t exist.' }
        : conversation.memberIds.length > 2
          ? { ok: true }
          : canMessage(conversation.accountId, members[0]?.id ?? ''),
      send: (text, extra) => {
        const target = conversationOf(id);
        return target
          ? sendMessage({ accountId: target.accountId, toId: id, text, ...extra })
          : Promise.reject(new Error('This conversation doesn’t exist.'));
      },
      markRead: () => markRead(id)
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation, messages, known, own, id]);
}

/* ------------------------------------------------------ explore --------------------------------------------------- */

export function useTrends(): { trends: XTrend[]; news: XTrend[]; loading: boolean } {
  useXVisible();
  const now = useNow(MINUTE);
  useEffect(() => void refreshTrends(), [now]);
  const items = trendState.use((s) => s.items);
  const stories = life.use((s) => s.stories);
  const { busy } = useBusy('trends');
  return useMemo(
    () => ({
      trends: mixTrends(
        items.filter(({ id }) => id.startsWith('trend_')),
        worldTrends(now)
      ),
      news: items.filter(({ id }) => id.startsWith('news_')),
      loading: busy && !items.length
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, stories, now, busy]
  );
}

/** Results of a submitted query (not for typing: see `useSuggestions`). Grows while more is being found. */
export function useXSearch(
  query: string,
  tab: XSearchTab = 'top'
): { ids: Id[]; people: StoredAccount[]; loading: boolean; trouble?: string; retry: () => void } {
  useXVisible();
  const key = searchKey(query);
  const retry = useCallback(() => {
    if (key) void runSearch(key);
  }, [key]);
  useEffect(() => {
    retry();
    addEventListener('online', retry);
    return () => removeEventListener('online', retry);
  }, [retry]);
  const now = useNow(15 * SECOND);
  const byId = posts.use((s) => s.byId);
  const known = accounts.use((s) => s.byId);
  const cached = searches.use((s) => ({ entry: s.cache[key] })).entry;
  const { busy, trouble } = useBusy(`search:${key}`);
  const ids = useMemo(
    () => (key && tab !== 'people' ? searchPosts(key, tab) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, tab, byId, cached, now]
  );
  const people = useMemo(() => {
    const direct = matchAccounts(key.replace(/^from:/, ''));
    const have = new Set(direct.map(({ id }) => id));
    const more = (cached?.accountIds ?? []).flatMap((id) =>
      known[id] && !have.has(id) ? [viewAccount(known[id])] : []
    );
    return [...direct, ...more];
  }, [key, known, cached]);
  return { ids, people, loading: busy, trouble, retry };
}

/** The name that was meant by a query with a slip in it. */
export function useSpelledRight(query: string): string | undefined {
  const known = accounts.use((s) => s.byId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => spelledRight(query), [query, known]);
}

/** While typing in the search box: known accounts first, then handles worth opening. */
export function useSuggestions(query: string): ReturnType<typeof suggest> {
  const known = accounts.use((s) => s.byId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => suggest(query), [query, known]);
}
export const useRecentSearches = (): string[] => searches.use((s) => s.recent);

export const useXSettings = (): XSettings => xSettings.use();
export const updateXSettings = (patch: Partial<XSettings>): void =>
  xSettings.set((s) => void Object.assign(s, patch));
