import { decodeEntities, hostOf, httpsUrl, num, toMs } from '../text';
import { guessBadge } from './known';
import type { MirrorXPost, MirrorXProfile } from '@/contracts/mirror';

/* Parsers for the three public embed sources. Each knows something the others do not:
   - vx: the newest posts in order
   - fx: check mark, banner, website, views, conversations
   - syndication (X's own embedded timeline): link cards, quoted posts, media sizes, affiliation */

export type Badge = MirrorXProfile['verified'];
type Media = MirrorXPost['media'][number];

export const postUrl = (handle: string, id: string): string => `https://x.com/${handle || 'i'}/status/${id}`;
export const statusId = (url: unknown): string | undefined =>
  typeof url === 'string' ? /\/status(?:es)?\/(\d+)/.exec(url)?.[1] : undefined;
const avatar = (url: unknown): string =>
  (httpsUrl(url) ?? '').replace(/_(normal|bigger|mini|200x200)(\.\w+)$/, '_400x400$2');

/** Drops t.co links left at the end of a post: they only point to its own media, card or quoted post. */
export const cleanText = (text: string, hasAttachment: boolean, isReply = false): string => {
  // X shows the people being replied to above the post, not inside it.
  const own = isReply ? text.replace(/^(?:@\w{1,15}\s+)+(?=\S)/, '') : text;
  return decodeEntities(hasAttachment ? own.replace(/(\s*https:\/\/t\.co\/\w+)+\s*$/, '') : own).trim();
};

/* ------------------------------------------------------- vx ------------------------------------------------------- */

interface VxTweet {
  tweetID?: string;
  text?: string;
  date_epoch?: number;
  likes?: number;
  retweets?: number;
  replies?: number;
  user_name?: string;
  user_screen_name?: string;
  user_profile_image_url?: string;
  media_extended?: {
    type?: string;
    url?: string;
    thumbnail_url?: string;
    altText?: string;
    duration_millis?: number;
    size?: { width?: number; height?: number };
  }[];
  replyingTo?: string | null;
  replyingToID?: string | null;
  qrtURL?: string | null;
  qrt?: VxTweet | null;
  retweetURL?: string | null;
  retweet?: VxTweet | null;
  communityNote?: string | null;
  pollData?: { options?: { name?: string; votes?: number }[] } | null;
}
export interface VxUser {
  screen_name?: string;
  id?: number | string;
  name?: string;
  description?: string;
  location?: string;
  followers_count?: number;
  following_count?: number;
  tweet_count?: number;
  created_at?: string;
  protected?: boolean;
  profile_image_url?: string;
  latest_tweets?: VxTweet[];
}

const mediaKind = (type: unknown): Media['kind'] =>
  type === 'video' ? 'video' : type === 'gif' || type === 'animated_gif' ? 'gif' : 'image';

export function postFromVx(raw: VxTweet): MirrorXPost | null {
  if (!raw.tweetID) return null;
  const handle = raw.user_screen_name ?? '';
  const media = (raw.media_extended ?? []).flatMap((item): Media[] => {
    const url = httpsUrl(item.url);
    if (!url) return [];
    const kind = mediaKind(item.type);
    return [
      {
        kind,
        url,
        posterUrl: kind === 'image' ? undefined : httpsUrl(item.thumbnail_url),
        width: item.size?.width,
        height: item.size?.height,
        durationMs: item.duration_millis || undefined,
        alt: item.altText || undefined
      }
    ];
  });
  const text = cleanText(raw.text ?? '', media.length > 0 || !!raw.qrtURL, !!raw.replyingToID);
  // vx reports the picture of a link preview as media; what it links to is the last URL of the text.
  const link = text.match(/https?:\/\/\S+/g)?.at(-1);
  const picture = media[0]?.url.includes('/card_img/') ? media[0].url : undefined;
  const options = raw.pollData?.options;
  const retweetId = statusId(raw.retweetURL);
  return {
    id: raw.tweetID,
    handle,
    name: raw.user_name ?? handle,
    avatarUrl: avatar(raw.user_profile_image_url),
    text,
    createdAt: num(raw.date_epoch) * 1000,
    likes: num(raw.likes),
    reposts: num(raw.retweets),
    replies: num(raw.replies),
    media,
    card: picture && link ? { url: link, domain: hostOf(link), imageUrl: picture } : undefined,
    poll: options?.length
      ? { options: options.map((o) => ({ label: o.name ?? '', votes: num(o.votes) })) }
      : undefined,
    communityNote: raw.communityNote || undefined,
    replyToId: raw.replyingToID ?? undefined,
    replyToHandle: raw.replyingTo ?? undefined,
    quoteUrl: retweetId ? undefined : canonical(raw.qrtURL),
    quote: raw.qrt ? (postFromVx(raw.qrt) ?? undefined) : undefined,
    repostOfId: retweetId,
    repostOf: raw.retweet ? (postFromVx(raw.retweet) ?? undefined) : undefined,
    sourceUrl: postUrl(handle, raw.tweetID)
  };
}

const canonical = (url: unknown): string | undefined =>
  typeof url === 'string' && url ? url.replace('https://twitter.com/', 'https://x.com/') : undefined;

export function profileFromVx(raw: VxUser): MirrorXProfile | null {
  if (!raw.screen_name) return null;
  const followers = num(raw.followers_count);
  return {
    handle: raw.screen_name,
    id: String(raw.id ?? ''),
    name: raw.name ?? raw.screen_name,
    bio: decodeEntities(raw.description ?? ''),
    avatarUrl: avatar(raw.profile_image_url),
    location: raw.location || undefined,
    followers,
    following: num(raw.following_count),
    posts: num(raw.tweet_count),
    joinedAt: toMs(raw.created_at),
    verified: guessBadge(raw.screen_name, followers),
    protected: !!raw.protected,
    sourceUrl: `https://x.com/${raw.screen_name}`,
    via: 'embed',
    latest: (raw.latest_tweets ?? []).flatMap((tweet) => postFromVx(tweet) ?? [])
  };
}

/* ------------------------------------------------------- fx ------------------------------------------------------- */

export interface FxUser {
  screen_name?: string;
  id?: string;
  name?: string;
  description?: string;
  location?: string;
  avatar_url?: string;
  banner_url?: string;
  followers?: number;
  following?: number;
  statuses?: number;
  tweets?: number;
  joined?: string;
  protected?: boolean;
  website?: { url?: string } | null;
  verification?: { verified?: boolean; type?: string | null } | null;
}
interface FxMedia {
  type?: string;
  url?: string;
  thumbnail_url?: string;
  width?: number;
  height?: number;
  duration?: number;
  altText?: string;
  formats?: { url?: string; bitrate?: number; container?: string }[];
}
export interface FxStatus {
  type?: string;
  id?: string;
  text?: string;
  author?: FxUser;
  likes?: number;
  reposts?: number;
  retweets?: number;
  replies?: number;
  views?: number | null;
  quotes?: number;
  bookmarks?: number;
  created_timestamp?: number;
  media?: { all?: FxMedia[] };
  poll?: { choices?: { label?: string; count?: number }[]; ends_at?: string } | null;
  community_note?: { text?: string } | null;
  replying_to?: string | { screen_name?: string; status?: string; post?: string } | null;
  replying_to_status?: string | null;
  quote?: FxStatus | null;
}

const fxBadge = (user: FxUser | undefined): Badge => {
  const type = user?.verification?.type;
  if (!user?.verification?.verified) return 'none';
  return type === 'organization' || type === 'business' ? 'gold' : type === 'government' ? 'grey' : 'blue';
};

export function profileFromFx(raw: FxUser): MirrorXProfile | null {
  if (!raw.screen_name) return null;
  return {
    handle: raw.screen_name,
    id: raw.id ?? '',
    name: raw.name ?? raw.screen_name,
    bio: decodeEntities(raw.description ?? ''),
    avatarUrl: avatar(raw.avatar_url),
    bannerUrl: httpsUrl(raw.banner_url),
    location: raw.location || undefined,
    website: raw.website?.url || undefined,
    followers: num(raw.followers),
    following: num(raw.following),
    posts: num(raw.statuses ?? raw.tweets),
    joinedAt: toMs(raw.joined),
    verified: fxBadge(raw),
    protected: !!raw.protected,
    sourceUrl: `https://x.com/${raw.screen_name}`,
    via: 'embed',
    latest: []
  };
}

export function postFromFx(raw: FxStatus, depth = 0): MirrorXPost | null {
  if (!raw.id || raw.type === 'tombstone') return null;
  const handle = raw.author?.screen_name ?? '';
  const media = (raw.media?.all ?? []).flatMap((item): Media[] => {
    const formats = item.formats?.map((f) => ({ ...f, content_type: `video/${f.container}` }));
    const url = httpsUrl(bestVariant(formats) ?? item.url);
    if (!url) return [];
    const kind = mediaKind(item.type);
    return [
      {
        kind,
        url,
        posterUrl: kind === 'image' ? undefined : httpsUrl(item.thumbnail_url),
        width: item.width,
        height: item.height,
        durationMs: item.duration ? Math.round(item.duration * 1000) : undefined,
        alt: item.altText || undefined
      }
    ];
  });
  const parent = raw.replying_to;
  const quote = raw.quote && depth < 1 ? postFromFx(raw.quote, depth + 1) : null;
  return {
    id: raw.id,
    handle,
    name: raw.author?.name ?? handle,
    avatarUrl: avatar(raw.author?.avatar_url),
    verified: fxBadge(raw.author),
    authorFollowers: raw.author?.followers,
    text: cleanText(raw.text ?? '', media.length > 0 || !!raw.quote, !!parent),
    createdAt: num(raw.created_timestamp) * 1000,
    likes: num(raw.likes),
    reposts: num(raw.reposts ?? raw.retweets),
    replies: num(raw.replies),
    views: raw.views ?? undefined,
    quotes: raw.quotes,
    bookmarks: raw.bookmarks,
    media,
    poll: raw.poll?.choices?.length
      ? {
          options: raw.poll.choices.map((c) => ({ label: c.label ?? '', votes: num(c.count) })),
          endsAt: toMs(raw.poll.ends_at) || undefined
        }
      : undefined,
    communityNote: raw.community_note?.text || undefined,
    replyToId:
      raw.replying_to_status ?? (typeof parent === 'object' ? (parent?.status ?? parent?.post) : undefined),
    replyToHandle: typeof parent === 'string' ? parent : parent?.screen_name,
    quoteUrl: raw.quote?.id ? postUrl(raw.quote.author?.screen_name ?? '', raw.quote.id) : undefined,
    quote: quote ?? undefined,
    sourceUrl: postUrl(handle, raw.id)
  };
}

/* --------------------------------------------------- syndication -------------------------------------------------- */

interface UrlEntity {
  url?: string;
  expanded_url?: string;
  display_url?: string;
}
interface SynMedia {
  type?: string;
  url?: string;
  media_url_https?: string;
  ext_alt_text?: string;
  original_info?: { width?: number; height?: number };
  video_info?: {
    duration_millis?: number;
    variants?: { bitrate?: number; content_type?: string; url?: string }[];
  };
}
interface SynUser {
  id_str?: string;
  screen_name?: string;
  name?: string;
  description?: string;
  location?: string;
  created_at?: string;
  followers_count?: number;
  friends_count?: number;
  statuses_count?: number;
  profile_image_url_https?: string;
  profile_banner_url?: string;
  protected?: boolean;
  is_blue_verified?: boolean;
  verified_type?: string;
  highlightedLabel?: { description?: string; badge?: { url?: string } };
  entities?: { url?: { urls?: UrlEntity[] }; description?: { urls?: UrlEntity[] } };
}
export interface SynTweet {
  id_str?: string;
  full_text?: string;
  text?: string;
  created_at?: string;
  favorite_count?: number;
  retweet_count?: number;
  reply_count?: number;
  quote_count?: number;
  in_reply_to_status_id_str?: string;
  in_reply_to_screen_name?: string;
  entities?: { urls?: UrlEntity[]; media?: SynMedia[] };
  extended_entities?: { media?: SynMedia[] };
  user?: SynUser;
  card?: {
    name?: string;
    url?: string;
    binding_values?: Record<string, { string_value?: string; image_value?: { url?: string } }>;
  };
  quoted_status?: SynTweet;
  quoted_status_permalink?: { expanded?: string };
  retweeted_status?: SynTweet;
}

const expand = (text: string, urls: UrlEntity[] = []): string =>
  urls.reduce((out, u) => (u.url && u.expanded_url ? out.replaceAll(u.url, u.expanded_url) : out), text);

const synBadge = (user: SynUser | undefined): Badge =>
  user?.verified_type === 'Business'
    ? 'gold'
    : user?.verified_type === 'Government'
      ? 'grey'
      : user?.is_blue_verified
        ? 'blue'
        : 'none';

export const bestVariant = (
  variants: { bitrate?: number; bit_rate?: number; content_type?: string; url?: string }[] = []
): string | undefined =>
  variants
    .filter((v) => v.content_type === 'video/mp4' && v.url)
    .sort((a, b) => (b.bitrate ?? b.bit_rate ?? 0) - (a.bitrate ?? a.bit_rate ?? 0))
    // The largest file is wasted on a phone screen; the first one at or below 2.5 Mbit/s looks the same.
    .find((v, _, all) => (v.bitrate ?? v.bit_rate ?? 0) <= 2_500_000 || v === all.at(-1))?.url;

export function postFromSyndication(raw: SynTweet, depth = 0): MirrorXPost | null {
  if (!raw.id_str) return null;
  const user = raw.user;
  const handle = user?.screen_name ?? '';
  const media = (raw.extended_entities?.media ?? raw.entities?.media ?? []).flatMap((item): Media[] => {
    const still = httpsUrl(item.media_url_https);
    if (!still) return [];
    const kind = mediaKind(item.type);
    const url = kind === 'image' ? still : bestVariant(item.video_info?.variants);
    return url
      ? [
          {
            kind,
            url,
            posterUrl: kind === 'image' ? undefined : still,
            width: item.original_info?.width,
            height: item.original_info?.height,
            durationMs: item.video_info?.duration_millis,
            alt: item.ext_alt_text || undefined
          }
        ]
      : [];
  });
  const values = raw.card?.binding_values;
  const link = raw.entities?.urls?.find((u) => u.url === raw.card?.url)?.expanded_url;
  const picture = httpsUrl(
    (
      values?.photo_image_full_size_large ??
      values?.summary_photo_image_large ??
      values?.thumbnail_image_large
    )?.image_value?.url
  );
  const card: MirrorXPost['card'] =
    link && values?.title?.string_value
      ? {
          url: link,
          domain: (values.domain?.string_value ?? hostOf(link)).replace(/^www\./, ''),
          title: decodeEntities(values.title.string_value),
          description: decodeEntities(values.description?.string_value ?? '') || undefined,
          imageUrl: picture
        }
      : undefined;
  if (card?.imageUrl && !media.length)
    media.push({ kind: 'image', url: card.imageUrl, width: 800, height: 419 });
  const quote = raw.quoted_status && depth < 1 ? postFromSyndication(raw.quoted_status, depth + 1) : null;
  const repost = raw.retweeted_status && depth < 1 ? postFromSyndication(raw.retweeted_status) : null;
  return {
    id: raw.id_str,
    handle,
    name: user?.name ?? handle,
    avatarUrl: avatar(user?.profile_image_url_https),
    verified: synBadge(user),
    authorFollowers: user?.followers_count,
    text: cleanText(
      expand(raw.full_text ?? raw.text ?? '', raw.entities?.urls),
      media.length > 0 || !!raw.quoted_status,
      !!raw.in_reply_to_status_id_str
    ),
    createdAt: toMs(raw.created_at),
    likes: num(raw.favorite_count),
    reposts: num(raw.retweet_count),
    replies: num(raw.reply_count),
    quotes: raw.quote_count,
    media,
    card,
    replyToId: raw.in_reply_to_status_id_str || undefined,
    replyToHandle: raw.in_reply_to_screen_name || undefined,
    quoteUrl: repost ? undefined : canonical(raw.quoted_status_permalink?.expanded),
    quote: quote ?? undefined,
    repostOfId: raw.retweeted_status?.id_str,
    repostOf: repost ?? undefined,
    sourceUrl: postUrl(handle, raw.id_str)
  };
}

export function profileFromSyndication(html: string): MirrorXProfile | null {
  const json = /id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!json) return null;
  const data = JSON.parse(json) as {
    props?: { pageProps?: { timeline?: { entries?: { content?: { tweet?: SynTweet } }[] } } };
  };
  const tweets = (data.props?.pageProps?.timeline?.entries ?? []).flatMap((e) => e.content?.tweet ?? []);
  const user = tweets.map((t) => t.user).find((u) => u?.screen_name);
  if (!user?.screen_name) return null;
  const latest = tweets
    .flatMap((tweet) => postFromSyndication(tweet) ?? [])
    .sort((a, b) => b.createdAt - a.createdAt);
  return {
    handle: user.screen_name,
    id: user.id_str ?? '',
    name: user.name ?? user.screen_name,
    bio: decodeEntities(expand(user.description ?? '', user.entities?.description?.urls)),
    avatarUrl: avatar(user.profile_image_url_https),
    bannerUrl: httpsUrl(user.profile_banner_url),
    location: user.location || undefined,
    website: user.entities?.url?.urls?.[0]?.expanded_url,
    followers: num(user.followers_count),
    following: num(user.friends_count),
    posts: num(user.statuses_count),
    joinedAt: toMs(user.created_at),
    verified: synBadge(user),
    protected: !!user.protected,
    affiliation: user.highlightedLabel?.description
      ? { name: user.highlightedLabel.description, imageUrl: httpsUrl(user.highlightedLabel.badge?.url) }
      : undefined,
    sourceUrl: `https://x.com/${user.screen_name}`,
    via: 'embed',
    latest
  };
}

/* ------------------------------------------------------ merge ----------------------------------------------------- */

const richer = (base: MirrorXPost, extra: MirrorXPost | undefined): MirrorXPost =>
  extra
    ? {
        ...extra,
        ...Object.fromEntries(Object.entries(base).filter(([, value]) => value !== undefined)),
        media: base.media.some((m) => m.width) || !extra.media.length ? base.media : extra.media,
        card: extra.card ?? base.card,
        quote: extra.quote ?? base.quote,
        repostOf: extra.repostOf ?? base.repostOf
      }
    : base;

/** One profile out of whatever answered. */
export function mergeProfiles(sources: {
  vx?: MirrorXProfile | null;
  fx?: MirrorXProfile | null;
  syndication?: MirrorXProfile | null;
}): MirrorXProfile | null {
  const { vx, fx, syndication } = sources;
  const base = fx ?? syndication ?? vx;
  if (!base) return null;
  const extras = new Map((syndication?.latest ?? []).map((post) => [post.id, post]));
  // X's embedded timeline is chronological for some accounts and a best-of for others; only the former fills gaps.
  const recent = vx?.latest.length ? vx.latest : (syndication?.latest ?? []);
  const oldest = Math.min(...recent.map((post) => post.createdAt));
  const known = new Set(recent.map((post) => post.id));
  const between = (syndication?.latest ?? []).filter((p) => !known.has(p.id) && p.createdAt > oldest);
  const highlights = (syndication?.latest ?? []).filter((p) => !known.has(p.id) && p.createdAt < oldest);
  const latest = [...recent, ...between]
    .map((post) => ({ ...richer(post, extras.get(post.id)), verified: base.verified }))
    .sort((a, b) => b.createdAt - a.createdAt);
  return {
    ...base,
    bannerUrl: fx?.bannerUrl ?? syndication?.bannerUrl,
    website: fx?.website ?? syndication?.website,
    affiliation: syndication?.affiliation,
    latest,
    highlights: highlights.length ? highlights.sort((a, b) => b.likes - a.likes).slice(0, 20) : undefined
  };
}

/** Ids of quoted and reposted posts nobody has supplied yet. */
export const missingParts = (posts: MirrorXPost[]): string[] => [
  ...new Set(
    posts.flatMap((post) =>
      post.repostOfId && !post.repostOf
        ? post.repostOfId
        : !post.quote && post.quoteUrl
          ? (statusId(post.quoteUrl) ?? [])
          : []
    )
  )
];

export const fillParts = (posts: MirrorXPost[], parts: Map<string, MirrorXPost>): MirrorXPost[] =>
  posts.map((post) => ({
    ...post,
    repostOf: post.repostOf ?? parts.get(post.repostOfId ?? ''),
    quote: post.quote ?? parts.get(statusId(post.quoteUrl) ?? '')
  }));
