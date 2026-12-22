import type { Id } from '@/contracts/common';
import type { XNotificationTab, XProfileTab } from '../../engine';

/** Paths of X. The ones marked "more" are drawn by src/modules/x/more. */
export const to = {
  home: '/home',
  explore: '/explore',
  search: (query: string, tab?: SearchTabParam): string =>
    `/search?q=${encodeURIComponent(query)}${tab ? `&f=${tab}` : ''}`,
  story: (title: string): string => `/i/trending/${encodeURIComponent(title)}`,
  notifications: '/notifications',
  profile: (handle: string, tab?: string): string => `/${handle}${tab ? `/${tab}` : ''}`,
  post: (handle: string, id: Id): string => `/${handle}/status/${id}`,
  photo: (handle: string, id: Id, index: number): string => `/${handle}/status/${id}/photo/${index + 1}`,
  engagements: (handle: string, id: Id): string => `/${handle}/status/${id}/quotes`,
  hiddenReplies: (handle: string, id: Id): string => `/${handle}/status/${id}/hidden`,
  compose: (
    options: { replyTo?: Id; quote?: Id; draft?: Id; edit?: Id; text?: string; url?: string } = {}
  ): string => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options)) if (value) params.set(key, value);
    const query = params.toString().replace(/\+/g, '%20');
    return `/compose/post${query && `?${query}`}`;
  },
  drafts: '/compose/post/unsent/drafts',
  scheduled: '/compose/post/unsent/scheduled',
  signup: '/i/flow/signup',
  login: '/i/flow/login',
  display: '/i/display',
  shortcuts: '/i/keyboard_shortcuts',
  editProfile: '/settings/profile',

  /* more */
  messages: '/messages',
  conversation: (id: Id): string => `/messages/${id}`,
  message: (handle: string): string => `/messages/compose?to=${handle}`,
  /** "Send via Chat". */
  sendPost: (id: Id): string => `/messages/compose?post=${id}`,
  grok: '/i/grok',
  /** "Explain this post". */
  askGrok: (id: Id): string => `/i/grok?post=${id}`,
  premium: '/i/premium_sign_up',
  bookmarks: '/i/bookmarks',
  lists: (handle: string): string => `/${handle}/lists`,
  addToList: (handle: string): string => `/i/lists/add_member?handle=${handle}`,
  communities: (handle: string): string => `/${handle}/communities`,
  spaces: '/i/spaces',
  articles: '/compose/articles',
  jobs: '/jobs',
  notes: '/i/communitynotes',
  followerRequests: '/follower_requests',
  monetization: '/i/monetization',
  accountAnalytics: '/i/account_analytics',
  postAnalytics: (handle: string, id: Id): string => `/${handle}/status/${id}/analytics`,
  writeNote: (id: Id): string => `/i/communitynotes/write/${id}`,
  promote: (id: Id): string => `/i/promote/${id}`,
  settings: '/settings',
  notificationSettings: '/settings/notifications',
  privacySettings: '/settings/privacy_and_safety'
};

export type SearchTabParam = 'live' | 'user' | 'media' | 'list';
export type ExploreTab = 'for-you' | 'trending' | 'news' | 'sports' | 'entertainment';
export type FollowTab = 'verified_followers' | 'followers' | 'following';

export type Route =
  | { screen: 'home' }
  | { screen: 'explore'; tab: ExploreTab }
  | { screen: 'search'; query: string; tab?: SearchTabParam }
  | { screen: 'story'; title: string }
  | { screen: 'notifications'; tab: XNotificationTab }
  | { screen: 'profile'; handle: string; tab: XProfileTab }
  | { screen: 'follows'; handle: string; tab: FollowTab }
  | { screen: 'post'; handle: string; id: Id }
  | { screen: 'photo'; handle: string; id: Id; index: number }
  | { screen: 'engagements'; handle: string; id: Id; tab: 'quotes' | 'reposts' }
  | { screen: 'hidden'; handle: string; id: Id }
  | {
      screen: 'compose';
      replyTo?: Id;
      quote?: Id;
      draft?: Id;
      edit?: Id;
      text?: string;
      url?: string;
      media: string[];
    }
  | { screen: 'unsent'; tab: 'drafts' | 'scheduled' }
  | { screen: 'signup'; via?: string }
  | { screen: 'note'; id: Id }
  | { screen: 'display' }
  | { screen: 'shortcuts' }
  | { screen: 'edit-profile' }
  | { screen: 'missing' };

/** Drawn over the screen below instead of replacing it. */
const MODAL: Route['screen'][] = [
  'compose',
  'unsent',
  'photo',
  'note',
  'display',
  'shortcuts',
  'edit-profile'
];
export const isModal = (route: Route): boolean => MODAL.includes(route.screen);

const PROFILE_TABS: Record<string, XProfileTab> = {
  '': 'posts',
  with_replies: 'replies',
  reposts: 'reposts',
  highlights: 'highlights',
  articles: 'articles',
  media: 'media',
  likes: 'likes'
};
export const profilePath = (handle: string, tab: XProfileTab): string => {
  const part = Object.entries(PROFILE_TABS).find(([, value]) => value === tab)?.[0];
  return to.profile(handle, part || undefined);
};

const EXPLORE_TABS: ExploreTab[] = ['for-you', 'trending', 'news', 'sports', 'entertainment'];
const oneOf = <T extends string>(value: string | undefined, all: readonly T[], fallback: T): T =>
  all.find((item) => item === value) ?? fallback;
const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Which screen a path of x.com shows. */
export function parseRoute(path: string): Route {
  const [pathname, search = ''] = path.split('#')[0].split(/\?(.*)/s);
  const query = new URLSearchParams(search);
  const get = (key: string): string | undefined => query.get(key) ?? undefined;
  const [first = '', second = '', third = '', fourth, fifth] = pathname
    .split('/')
    .filter(Boolean)
    .map(decode);

  switch (first.toLowerCase()) {
    case '':
    case 'home':
      return { screen: 'home' };
    case 'explore':
      return {
        screen: 'explore',
        tab: oneOf(third.replace('_', '-').replace('foryou', 'for-you'), EXPLORE_TABS, 'for-you')
      };
    case 'search': {
      const text = get('q')?.trim();
      const tab = get('f');
      if (!text) return { screen: 'explore', tab: 'for-you' };
      return {
        screen: 'search',
        query: text,
        tab: (['live', 'user', 'media', 'list'] as const).find((item) => item === tab)
      };
    }
    case 'hashtag':
      return { screen: 'search', query: `#${second}` };
    case 'notifications':
      return { screen: 'notifications', tab: oneOf(second, ['all', 'verified', 'mentions'], 'all') };
    case 'compose':
      if (third === 'unsent')
        return { screen: 'unsent', tab: fourth === 'scheduled' ? 'scheduled' : 'drafts' };
      return {
        screen: 'compose',
        replyTo: get('replyTo') ?? get('in_reply_to'),
        quote: get('quote'),
        draft: get('draft'),
        edit: get('edit'),
        text: get('text'),
        url: get('url'),
        media: (get('media') ?? '').split(',').filter(Boolean)
      };
    case 'intent':
      return { screen: 'compose', text: get('text'), url: get('url'), media: [] };
    case 'signup':
      return { screen: 'signup' };
    case 'settings':
      return second === 'profile' ? { screen: 'edit-profile' } : { screen: 'missing' };
    case 'i':
      if (second === 'flow') return { screen: 'signup', via: get('via') };
      if (second === 'display') return { screen: 'display' };
      if (second === 'keyboard_shortcuts') return { screen: 'shortcuts' };
      if (second === 'communitynotes' && third === 'write' && fourth) return { screen: 'note', id: fourth };
      if (second === 'trending' && third) return { screen: 'story', title: third };
      if (
        (second === 'status' || second === 'web') &&
        /^\d+$/.test(second === 'web' ? (fourth ?? '') : third)
      )
        return { screen: 'post', handle: 'i', id: second === 'web' ? (fourth ?? '') : third };
      return { screen: 'missing' };
    case 'messages':
      return { screen: 'missing' };
  }

  const handle = first.replace(/^@/, '');
  if (!/^\w{1,20}$/.test(handle)) return { screen: 'missing' };
  if (second === 'status' && third) {
    if (fourth === 'photo' || fourth === 'video')
      return { screen: 'photo', handle, id: third, index: Math.max(0, Number(fifth ?? 1) - 1 || 0) };
    if (fourth === 'quotes' || fourth === 'reposts' || fourth === 'retweets')
      return { screen: 'engagements', handle, id: third, tab: fourth === 'quotes' ? 'quotes' : 'reposts' };
    if (fourth === 'hidden') return { screen: 'hidden', handle, id: third };
    return fourth ? { screen: 'missing' } : { screen: 'post', handle, id: third };
  }
  if (second === 'followers' || second === 'following' || second === 'verified_followers')
    return { screen: 'follows', handle, tab: second };
  const tab = PROFILE_TABS[second];
  return tab && !third ? { screen: 'profile', handle, tab } : { screen: 'missing' };
}

/** The path inside X for a link to x.com or twitter.com, or null for anything else. */
export function internalPath(url: string): string | null {
  const match = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com(\/[^\s]*)?$/i.exec(url);
  if (!match) return null;
  const path = match[1] ?? '/';
  // Live broadcasts and spaces only exist on the real X.
  return /^\/i\/(broadcasts|spaces|events)/.test(path) ? null : path;
}
