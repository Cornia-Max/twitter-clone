import type { Cents, Id, MediaItem, Ms, Provenance } from './common';
import type { PaySource } from './money';

export interface XAccount {
  id: Id;
  actorId?: Id;
  handle: string;
  name: string;
  bio: string;
  avatarUrl: string;
  bannerUrl?: string;
  location?: string;
  website?: string;
  joinedAt: Ms;
  followers: number;
  following: number;
  posts: number;
  verified: 'none' | 'blue' | 'gold' | 'grey';
  affiliation?: { name: string; avatarUrl: string; handle?: string };
  provenance: Provenance;
  sourceUrl?: string;
  mirroredAt?: Ms;
  /** Somebody real whose numbers could not be read yet: show none of them. */
  unread?: boolean;
  pinnedPostId?: Id;
  isPlayer?: boolean;
  /** Actor id of the company it speaks for, when the player runs that company. */
  companyId?: Id;
  protected?: boolean;
  suspended?: { at: Ms; reason: string; permanent: boolean };
  /** Read-only until then after breaking the rules (12 hours or 7 days). */
  locked?: { at: Ms; until: Ms; reason: string };
  /** Who may message them. Absent means open. */
  dms?: 'open' | 'verified' | 'closed';
  category?: string;
}

export interface XPoll {
  options: { label: string; votes: number }[];
  endsAt: Ms;
  playerVote?: number;
}

export interface XPost {
  id: Id;
  authorId: Id;
  text: string;
  createdAt: Ms;
  editedAt?: Ms;
  media: MediaItem[];
  replyToId?: Id;
  /** Top of the thread this belongs to (itself for root posts). */
  rootId: Id;
  quoteId?: Id;
  /** Set on pure reposts: this entry is `authorId` reposting `repostOfId`. */
  repostOfId?: Id;
  poll?: XPoll;
  /** Long-form Article attached to the post, in Markdown. `partial`: only its beginning is here. */
  article?: { title: string; coverUrl?: string; body: string; partial?: boolean };
  /** Link card scraped from the first URL. */
  card?: { url: string; title: string; description?: string; imageUrl?: string; domain: string };
  metrics: {
    likes: number;
    reposts: number;
    replies: number;
    quotes: number;
    bookmarks: number;
    views: number;
  };
  provenance: Provenance;
  sourceUrl?: string;
  viewer: { liked?: boolean; reposted?: boolean; bookmarked?: boolean; disliked?: boolean };
  whoCanReply: 'everyone' | 'following' | 'verified' | 'mentioned';
  status: 'live' | 'deleted' | 'removed' | 'limited';
  statusReason?: string;
  /** Where the complaint or order behind a removal can be read. */
  noticeUrl?: string;
  communityNote?: {
    text: string;
    helpful: number;
    notHelpful: number;
    status: 'proposed' | 'shown' | 'rejected';
  };
  communityId?: Id;
  promoted?: boolean;
}

export type XNotificationKind =
  | 'like'
  | 'repost'
  | 'reply'
  | 'quote'
  | 'mention'
  | 'follow'
  | 'milestone'
  | 'moderation'
  | 'community_note'
  | 'dm_request'
  | 'system'
  | 'payout';

export interface XNotification {
  id: Id;
  /** Player-owned account it belongs to. */
  accountId: Id;
  kind: XNotificationKind;
  at: Ms;
  actorIds: Id[];
  /** Extra people beyond `actorIds` ("and 214 others"). */
  others?: number;
  postId?: Id;
  text?: string;
  read: boolean;
}

export interface XMessage {
  id: Id;
  conversationId: Id;
  fromId: Id;
  text: string;
  media?: MediaItem[];
  sharedPostId?: Id;
  at: Ms;
  reactions: { emoji: string; byId: Id }[];
  /** Read receipt: when the other side opened it. */
  seenAt?: Ms;
}

export interface XConversation {
  id: Id;
  /** Player-owned account taking part. */
  accountId: Id;
  memberIds: Id[];
  name?: string;
  request: boolean;
  muted: boolean;
  pinned: boolean;
  lastReadAt: Ms;
  typingId?: Id;
}

export interface XTrend {
  id: Id;
  title: string;
  category: string;
  posts?: number;
  summary?: string;
  provenance: Provenance;
}

export interface NewXPost {
  text: string;
  media?: MediaItem[];
  replyToId?: Id;
  quoteId?: Id;
  poll?: { options: string[]; durationMs: Ms };
  article?: XPost['article'];
  whoCanReply?: XPost['whoCanReply'];
  communityId?: Id;
  /** Post later. */
  scheduledFor?: Ms;
}

export type ReportReason =
  | 'hate'
  | 'abuse'
  | 'violent_speech'
  | 'child_safety'
  | 'privacy'
  | 'spam'
  | 'self_harm'
  | 'sensitive_media'
  | 'impersonation'
  | 'violent_entities'
  | 'misleading';

/**
 * Commands of the X engine. The UI reads state through the engine's slice hooks and acts only through these, so every
 * action has consequences in the world.
 */
export interface SocialService {
  /** The player account currently in use on X. */
  me(): XAccount | undefined;
  account(idOrHandle: string): XAccount | undefined;
  /** Finds an account, mirroring it from the real X when unknown. */
  lookup(handle: string): Promise<XAccount | null>;
  /** Whether X lets this account write to that one, and what it says when not. */
  mayMessage(accountId: Id, toId: Id): { ok: boolean; message?: string };
  /** Every account the player can post from: their own, and those of the companies they run. */
  mine(): XAccount[];
  /**
   * The account that speaks for a company the player runs. A bought company brings its own. For one they founded they
   * name the account: with `accountId` one of their accounts takes that part, with null it stops.
   */
  companyAccount(companyId: Id, accountId?: Id | null): XAccount | undefined;
  /** Opens an account for a company the player founded, unless it has one, under a handle nobody has. */
  openCompanyAccount(input: {
    companyId: Id;
    name: string;
    bio?: string;
    avatarUrl?: string;
  }): Promise<XAccount | undefined>;
  posts(ids: Id[]): XPost[];
  post(id: Id): XPost | undefined;
  /** What stands under a post, oldest first. */
  repliesTo(postId: Id): XPost[];
  /** What others wrote to this account, under its posts or with its name in it, newest first. */
  mentionsOf(accountId: Id): XPost[];
  /** What was written since then that this says yes to, by others and in this world, the most read first. */
  postsAbout?(is: (text: string) => boolean, since: Ms, most: number): XPost[];
  /** From the account in use, or from another one of `mine()`. Throws with X's own words when X refuses. */
  createPost(input: NewXPost, accountId?: Id, at?: Ms): XPost;
  deletePost(id: Id): void;
  repost(id: Id): void;
  like(id: Id): void;
  dislike(id: Id): void;
  bookmark(id: Id): void;
  follow(accountId: Id): void;
  block(accountId: Id): void;
  mute(accountId: Id): void;
  report(target: { postId?: Id; accountId?: Id }, reason: ReportReason, detail?: string): void;
  sendMessage(input: {
    accountId: Id;
    toId: Id;
    text: string;
    media?: MediaItem[];
    sharedPostId?: Id;
  }): Promise<void>;
  /** What one post of this account is worth to an advertiser, by the views its posts usually get. */
  postWorth(accountId: Id): { views: number; low: Cents; high: Cents };
  /**
   * A real company or public figure whose profile is known here does something with a post of the player, at a moment that
   * may lie ahead. The words are the caller's; X shows them as simulated, tells the player and brings their readers along.
   * Gives back the id of what was written.
   */
  comeBy(input: {
    postId: Id;
    /** The player's account that hears of it. */
    accountId: Id;
    handle: string;
    does: 'reply' | 'quote' | 'like' | 'repost' | 'follow' | 'delete';
    text?: string;
    /** Answers this post in the same thread instead. With "delete" it is their own post they take back. */
    toPostId?: Id;
    /** What a picture with it shows. It is drawn before the post is seen. */
    picture?: string;
    at: Ms;
  }): Id | undefined;
  /** Net daily buzz around the player, 0..1; drives press, signups, donations and candidates elsewhere. */
  buzz(): number;
  /** Public mood towards the player, -1..1. */
  sentiment(): number;
  /** Promoted reach for one of the player's posts, charged to `source` or to the payment method X has on file. */
  boost(postId: Id, budgetCents: Cents, days: number, source?: PaySource): { ok: boolean; message?: string };
  /**
   * Something another module has an actor say on X (a lab announcing its model, a reporter sharing an article). Creates
   * the actor's X account when needed. Undefined for people Claude may not speak for.
   */
  postAs(input: {
    actorId: Id;
    text: string;
    media?: MediaItem[];
    url?: string;
    card?: XPost['card'];
    replyToId?: Id;
    quoteId?: Id;
    at?: Ms;
    /** 0..1, how much attention it deserves next to what this author usually gets. Default 0.3. */
    importance?: number;
    /**
     * What a picture with it shows, if it needs one that does not exist yet. It is drawn in the style of the account's own
     * pictures, and the post goes out when it is ready, a few minutes later at most.
     */
    picture?: string;
  }): XPost | undefined;
}
