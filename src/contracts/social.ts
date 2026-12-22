import type { Cents, Id, MediaItem, Ms, Provenance } from './common';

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
  affiliation?: { name: string; avatarUrl: string; handle: string };
  provenance: Provenance;
  sourceUrl?: string;
  mirroredAt?: Ms;
  pinnedPostId?: Id;
  isPlayer?: boolean;
  protected?: boolean;
  suspended?: { at: Ms; reason: string; permanent: boolean };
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
  /** Long-form Article attached to the post. */
  article?: { title: string; coverUrl?: string; body: string };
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
  posts(ids: Id[]): XPost[];
  post(id: Id): XPost | undefined;
  createPost(input: NewXPost): XPost;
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
  /** Net daily buzz around the player, 0..1; drives press, signups, donations and candidates elsewhere. */
  buzz(): number;
  /** Public mood towards the player, -1..1. */
  sentiment(): number;
  /** Ads and creator revenue live here too. */
  boost(postId: Id, budgetCents: Cents, days: number): { ok: boolean; message?: string };
}
