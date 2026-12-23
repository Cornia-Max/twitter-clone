import type { Id, MediaItem, Ms } from '@/contracts/common';
import type { NewXPost, ReportReason, XAccount, XMessage, XPost } from '@/contracts/social';

export type {
  NewXPost,
  ReportReason,
  XAccount,
  XConversation,
  XMessage,
  XNotification,
  XPost,
  XTrend
} from '@/contracts/social';

export const TOPICS = [
  'ai',
  'dev',
  'tech',
  'startups',
  'news',
  'politics',
  'science',
  'space',
  'sport',
  'music',
  'games',
  'film',
  'art',
  'finance',
  'crypto',
  'food',
  'health',
  'weather',
  'life'
] as const;
export type Topic = (typeof TOPICS)[number];

export type MetricKey = keyof XPost['metrics'];
export type Metrics = XPost['metrics'];

/** One burst of attention: every number approaches its final value exponentially from `at` on. */
export interface Wave extends Metrics {
  at: Ms;
  /** Time constant: 63% of the attention has arrived after this long. */
  tau: Ms;
}

/** Followers won (or lost, when negative) over time, besides the people we know by name. */
export interface FollowerWave {
  at: Ms;
  tau: Ms;
  amount: number;
  /** The post that won them. */
  postId?: Id;
  /** The place whose head they follow. They come over weeks, however fast others answer, and only while that is so. */
  placeId?: Id;
}

export interface StoredPost extends XPost {
  /** What the numbers grow towards. `metrics` holds the settled part. */
  waves?: Wave[];
  /** What the poll's votes grow towards, option by option. */
  pollWaves?: { at: Ms; tau: Ms; votes: number[] }[];
  topic?: Topic;
  /** When somebody of this world wrote it down, which can be long after the moment it is dated to. */
  writtenAt?: Ms;
  /** Somebody paid the author for it, and the post says so: the brand's name. */
  paidBy?: string;
  /** What a comment comes down to, in a few words, so that later ones say something else. */
  point?: string;
  /** The judge has decided how the world reacts to this post of the player's. */
  judgedAt?: Ms;
  /** How people feel about its author after reading it, -1 to 1, as the judge saw it. */
  mood?: number;
  /** Real posts: when their numbers were last read. */
  mirroredAt?: Ms;
  /** The author of the post above chose "Hide reply". It stays readable behind the icon for hidden replies. */
  hiddenAt?: Ms;
  /** The picture that belongs to it is still being made. Nobody sees it before. */
  making?: boolean;
  /**
   * How well it lands (0..1) with the followers of somebody real, while nobody knows yet how many there are: X did not
   * answer. They read it as soon as the number is there.
   */
  awaits?: number;
}

export interface StoredAccount extends XAccount {
  growth?: FollowerWave[];
  topic?: Topic;
  /** What the player pays X for. It opens longer posts and editing; the checkmark comes later, after a review. */
  plan?: 'basic' | 'premium' | 'plus' | 'org';
  /** The owner closed it; it is deleted for good thirty days later. */
  deactivatedAt?: Ms;
  /** Fictional people: their bio and older posts have been written. */
  fleshedOut?: boolean;
  /** Real accounts: when their numbers were last read, with or without the whole profile. */
  countedAt?: Ms;
  /** Real accounts: followers at the last reading of the real profile. The rest was won or lost here. */
  asRead?: number;
  /** What the player changed on the profile of a company they run. Reading the real one again does not undo it. */
  changed?: Partial<
    Pick<
      XAccount,
      'handle' | 'name' | 'bio' | 'location' | 'website' | 'avatarUrl' | 'bannerUrl' | 'protected' | 'dms'
    >
  >;
}

/** What one of the player's accounts did with other accounts. Values are when it happened. */
export interface Relations {
  following: Record<Id, Ms>;
  followers: Record<Id, Ms>;
  blocked: Record<Id, Ms>;
  muted: Record<Id, Ms>;
  /** People who asked to follow a protected account. */
  requests?: Record<Id, Ms>;
  /** Bell icon: tell me about every post. */
  alerts: Record<Id, Ms>;
}

/** What one of the player's accounts did with posts. */
export interface Actions {
  liked: Record<Id, Ms>;
  reposted: Record<Id, Ms>;
  bookmarked: Record<Id, Ms>;
  disliked: Record<Id, Ms>;
  /** "Not interested in this post". */
  hidden: Record<Id, Ms>;
}

export type FeedKind = 'foryou' | 'following';

export interface Feed {
  /** Newest batch first; stable until the player asks for more. */
  ids: Id[];
  /** Ranked and ready behind the "Show posts" button. */
  pending: Id[];
  builtAt: Ms;
}

export interface XDraft {
  id: Id;
  accountId: Id;
  input: NewXPost;
  savedAt: Ms;
}

export type XProfileTab = 'posts' | 'replies' | 'reposts' | 'highlights' | 'articles' | 'media' | 'likes';
export type XNotificationTab = 'all' | 'verified' | 'mentions';
export type XSearchTab = 'top' | 'latest' | 'people' | 'media' | 'lists';

export interface XSettings {
  /** Who can send the player message requests. */
  dmsFrom: 'everyone' | 'verified' | 'nobody';
  readReceipts: boolean;
  protectedPosts: boolean;
  /** Android notifications by kind. */
  push: { likes: boolean; reposts: boolean; replies: boolean; follows: boolean; messages: boolean };
  mutedWords: string[];
  /** What the player speaks, best first. Default: English. */
  languages?: string[];
  /** "Mute notifications from people", by what they are to the player. */
  quiet?: { notFollowing?: boolean; notFollowers?: boolean; newAccounts?: boolean; noPhoto?: boolean };
}

export type RuleId =
  | 'none'
  | 'violent_speech'
  | 'violent_entities'
  | 'child_safety'
  | 'abuse'
  | 'hate'
  | 'self_harm'
  | 'sensitive_media'
  | 'illegal_goods'
  | 'privacy'
  | 'non_consensual_nudity'
  | 'impersonation'
  | 'spam'
  | 'civic_integrity'
  | 'synthetic_media';

export type Sanction = 'none' | 'limited' | 'removed' | 'lock_12h' | 'lock_7d' | 'suspended';

export interface ModerationCase {
  id: Id;
  postId?: Id;
  /** The account that is accused. */
  accountId: Id;
  openedAt: Ms;
  /** When a reviewer gets to it. */
  dueAt: Ms;
  reports: { byId: Id; reason: ReportReason; detail?: string; at: Ms }[];
  status: 'open' | 'decided' | 'appealed' | 'final';
  decision?: { sanction: Sanction; rule: RuleId; severity: number; at: Ms; explanation: string };
  appeal?: { text: string; at: Ms; dueAt: Ms; outcome?: 'granted' | 'denied'; decidedAt?: Ms };
}

export type ActResult = { ok: true } | { ok: false; message: string };

export interface OutgoingMessage {
  accountId: Id;
  toId: Id;
  text: string;
  media?: MediaItem[];
  sharedPostId?: Id;
  /** The message it answers. */
  replyToId?: Id;
}

export interface StoredMessage extends XMessage {
  replyToId?: Id;
}
