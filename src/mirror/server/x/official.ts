import { getJson } from '../http';
import { decodeEntities, hostOf, httpsUrl, num, toMs } from '../text';
import { bestVariant, cleanText, postUrl } from './embed';
import type { Badge } from './embed';
import type { MirrorXPost, MirrorXProfile } from '@/contracts/mirror';

/* The official X API v2, used only with the player's own bearer token. The token travels in one header and is never
   logged, cached or put into a cache key in clear. */

const API = 'https://api.x.com/2';
const USER_FIELDS =
  'created_at,description,entities,location,profile_banner_url,profile_image_url,protected,public_metrics,url,verified,verified_type';
const POST_QUERY = {
  'tweet.fields':
    'attachments,author_id,created_at,entities,in_reply_to_user_id,note_tweet,public_metrics,referenced_tweets',
  expansions:
    'attachments.media_keys,attachments.poll_ids,author_id,in_reply_to_user_id,referenced_tweets.id,referenced_tweets.id.author_id',
  'media.fields': 'alt_text,duration_ms,height,preview_image_url,type,url,variants,width',
  'poll.fields': 'end_datetime,options',
  'user.fields': USER_FIELDS
};

interface ApiUrl {
  url?: string;
  expanded_url?: string;
  title?: string;
  description?: string;
  images?: { url?: string }[];
  media_key?: string;
}
export interface ApiUser {
  id: string;
  username: string;
  name: string;
  description?: string;
  location?: string;
  created_at?: string;
  profile_image_url?: string;
  profile_banner_url?: string;
  protected?: boolean;
  verified?: boolean;
  verified_type?: string;
  public_metrics?: { followers_count?: number; following_count?: number; tweet_count?: number };
  entities?: { url?: { urls?: ApiUrl[] }; description?: { urls?: ApiUrl[] } };
}
export interface ApiPost {
  id: string;
  text: string;
  author_id?: string;
  created_at?: string;
  in_reply_to_user_id?: string;
  note_tweet?: { text?: string; entities?: { urls?: ApiUrl[] } };
  public_metrics?: {
    like_count?: number;
    retweet_count?: number;
    reply_count?: number;
    quote_count?: number;
    bookmark_count?: number;
    impression_count?: number;
  };
  entities?: { urls?: ApiUrl[] };
  attachments?: { media_keys?: string[]; poll_ids?: string[] };
  referenced_tweets?: { type: 'replied_to' | 'quoted' | 'retweeted'; id: string }[];
}
export interface ApiAnswer {
  data?: ApiPost[] | ApiPost;
  includes?: {
    users?: ApiUser[];
    tweets?: ApiPost[];
    media?: {
      media_key: string;
      type: string;
      url?: string;
      preview_image_url?: string;
      width?: number;
      height?: number;
      duration_ms?: number;
      alt_text?: string;
      variants?: { bit_rate?: number; content_type?: string; url?: string }[];
    }[];
    polls?: { id: string; end_datetime?: string; options?: { label: string; votes: number }[] }[];
  };
}

const badge = (user: ApiUser | undefined): Badge =>
  user?.verified_type === 'business'
    ? 'gold'
    : user?.verified_type === 'government'
      ? 'grey'
      : user?.verified_type === 'blue' || user?.verified
        ? 'blue'
        : 'none';

const expand = (text: string, urls: ApiUrl[] = []): string =>
  urls.reduce(
    (out, u) => (u.url && u.expanded_url && !u.media_key ? out.replaceAll(u.url, u.expanded_url) : out),
    text
  );
const picture = (url: string | undefined): string => (httpsUrl(url) ?? '').replace('_normal.', '_400x400.');

export function profileFromApi(user: ApiUser, latest: MirrorXPost[]): MirrorXProfile {
  return {
    handle: user.username,
    id: user.id,
    name: user.name,
    bio: decodeEntities(expand(user.description ?? '', user.entities?.description?.urls)),
    avatarUrl: picture(user.profile_image_url),
    bannerUrl: httpsUrl(user.profile_banner_url),
    location: user.location || undefined,
    website: user.entities?.url?.urls?.[0]?.expanded_url,
    followers: num(user.public_metrics?.followers_count),
    following: num(user.public_metrics?.following_count),
    posts: num(user.public_metrics?.tweet_count),
    joinedAt: toMs(user.created_at),
    verified: badge(user),
    protected: !!user.protected,
    sourceUrl: `https://x.com/${user.username}`,
    via: 'x-api',
    latest
  };
}

export function postsFromApi(answer: ApiAnswer): MirrorXPost[] {
  const { users = [], tweets = [], media = [], polls = [] } = answer.includes ?? {};
  const userOf = new Map(users.map((user) => [user.id, user]));
  const tweetOf = new Map(tweets.map((tweet) => [tweet.id, tweet]));
  const mediaOf = new Map(media.map((item) => [item.media_key, item]));

  const convert = (raw: ApiPost, depth: number): MirrorXPost => {
    const author = userOf.get(raw.author_id ?? '');
    const handle = author?.username ?? '';
    const refer = (type: string): string | undefined =>
      raw.referenced_tweets?.find((reference) => reference.type === type)?.id;
    const nested = (id: string | undefined): MirrorXPost | undefined => {
      const target = id && depth < 1 ? tweetOf.get(id) : undefined;
      return target && convert(target, depth + 1);
    };
    const items = (raw.attachments?.media_keys ?? []).flatMap((key): MirrorXPost['media'] => {
      const item = mediaOf.get(key);
      const kind = item?.type === 'video' ? 'video' : item?.type === 'animated_gif' ? 'gif' : 'image';
      const url = kind === 'image' ? httpsUrl(item?.url) : bestVariant(item?.variants);
      return item && url
        ? [
            {
              kind,
              url,
              posterUrl: httpsUrl(item.preview_image_url),
              width: item.width,
              height: item.height,
              durationMs: item.duration_ms,
              alt: item.alt_text
            }
          ]
        : [];
    });
    const urls = raw.note_tweet?.entities?.urls ?? raw.entities?.urls;
    const link = urls?.find(
      (u) => u.title && u.expanded_url && !/\/\/(x|twitter)\.com\//.test(u.expanded_url)
    );
    const card: MirrorXPost['card'] =
      link && !items.length
        ? {
            url: link.expanded_url!,
            domain: hostOf(link.expanded_url),
            title: link.title,
            description: link.description,
            imageUrl: httpsUrl(link.images?.[0]?.url)
          }
        : undefined;
    if (card?.imageUrl) items.push({ kind: 'image', url: card.imageUrl });
    const quoted = refer('quoted');
    const reposted = refer('retweeted');
    const poll = polls.find((p) => raw.attachments?.poll_ids?.includes(p.id));
    const metrics = raw.public_metrics;
    return {
      id: raw.id,
      handle,
      name: author?.name ?? handle,
      avatarUrl: picture(author?.profile_image_url),
      verified: badge(author),
      authorFollowers: author?.public_metrics?.followers_count,
      text: cleanText(
        expand(raw.note_tweet?.text ?? raw.text, urls),
        items.length > 0 || !!quoted,
        !!refer('replied_to')
      ),
      createdAt: toMs(raw.created_at),
      likes: num(metrics?.like_count),
      reposts: num(metrics?.retweet_count),
      replies: num(metrics?.reply_count),
      views: metrics?.impression_count || undefined,
      quotes: metrics?.quote_count,
      bookmarks: metrics?.bookmark_count,
      media: items,
      card,
      poll: poll?.options && { options: poll.options, endsAt: toMs(poll.end_datetime) || undefined },
      replyToId: refer('replied_to'),
      replyToHandle: userOf.get(raw.in_reply_to_user_id ?? '')?.username,
      quoteUrl: quoted && postUrl(userOf.get(tweetOf.get(quoted)?.author_id ?? '')?.username ?? '', quoted),
      quote: nested(quoted),
      repostOfId: reposted,
      repostOf: nested(reposted),
      sourceUrl: postUrl(handle, raw.id)
    };
  };
  const data = Array.isArray(answer.data) ? answer.data : answer.data ? [answer.data] : [];
  return data.map((post) => convert(post, 0));
}

const call = <T>(path: string, query: Record<string, string>, token: string): Promise<T> =>
  getJson<T>(`${API}${path}?${new URLSearchParams(query)}`, {
    headers: { authorization: `Bearer ${token}` },
    redirects: 0
  });

/** Throws when the posts are refused: a profile without them would claim that the account never posted. */
export async function officialProfile(handle: string, token: string): Promise<MirrorXProfile | null> {
  const { data: user } = await call<{ data?: ApiUser }>(
    `/users/by/username/${encodeURIComponent(handle)}`,
    { 'user.fields': USER_FIELDS },
    token
  );
  if (!user) return null;
  const posts = user.protected
    ? {}
    : await call<ApiAnswer>(`/users/${user.id}/tweets`, { max_results: '20', ...POST_QUERY }, token);
  return profileFromApi(user, postsFromApi(posts));
}

export const officialPost = async (id: string, token: string): Promise<MirrorXPost | null> =>
  postsFromApi(await call<ApiAnswer>(`/tweets/${id}`, POST_QUERY, token))[0] ?? null;

export const officialSearch = async (query: string, token: string): Promise<MirrorXPost[]> =>
  postsFromApi(
    await call<ApiAnswer>(
      '/tweets/search/recent',
      { query: query.slice(0, 500), max_results: '30', sort_order: 'relevancy', ...POST_QUERY },
      token
    )
  );
