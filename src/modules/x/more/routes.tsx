import { lazy, useMemo } from 'react';
import { useNow } from '@/kernel/clock';
import { membersKey, listPosts, useLists } from './engine/lists';
import type { ComponentType } from 'react';
import type { HomeTab, MoreRoute, MoreScreenProps } from '../ui/core/more';

type Screen = ComponentType<MoreScreenProps>;
/** Named export of a file that is only fetched when it is opened. */
const from = <K extends string>(
  load: () => Promise<Record<K, Screen>>,
  name: K
): ReturnType<typeof lazy<Screen>> => lazy(async () => ({ default: (await load())[name] }));

const bare = (path: string): string => path.split('?')[0].replace(/\/$/, '');
const at =
  (pattern: RegExp) =>
  (path: string): boolean =>
    pattern.test(bare(path));

const analytics = () => import('./ui/creator/analytics');
const lists = () => import('./ui/saved/lists');
const people = () => import('./ui/people');
const articles = () => import('./ui/articles');
const spaces = () => import('./ui/spaces');
const community = () => import('./ui/community');
const inChat = (path: string): boolean => bare(path) !== '/messages' && bare(path) !== '/messages/requests';

/**
 * Screens of X beyond posts and people: messages, Grok, Premium, bookmarks, lists, communities, monetisation, analytics,
 * settings. The router asks here first; `match` gets the path with its query. See `../ui/core/more` for the layouts and
 * `../ui` for the shared parts.
 */
export const moreRoutes: MoreRoute[] = [
  {
    match: at(/^\/messages(\/|$)/),
    component: lazy(() => import('./ui/messages')),
    layout: 'wide',
    hideTabs: inChat,
    keyOf: () => '/messages'
  },
  {
    match: at(/^\/i\/grok$/),
    component: lazy(() => import('./ui/grok')),
    layout: 'wide',
    hideTabs: (path) => path.includes('conversation='),
    keyOf: () => '/i/grok'
  },
  {
    match: at(/^\/i\/(premium_sign_up|verified-orgs-signup)$/),
    component: lazy(() => import('./ui/premium')),
    layout: 'bare'
  },
  {
    match: at(/^\/i\/flow\/signup$/),
    component: lazy(() => import('./ui/flow/signup')),
    layout: 'bare',
    guests: true,
    keyOf: () => 'signup'
  },
  {
    match: at(/^\/(?:i\/flow\/)?login$/),
    component: lazy(() => import('./ui/flow/login')),
    layout: 'bare',
    guests: true
  },
  { match: at(/^\/account\/access$/), component: lazy(() => import('./ui/flow/access')) },
  { match: at(/^\/i\/bookmarks(\/|$)/), component: lazy(() => import('./ui/saved/bookmarks')) },
  { match: at(/^\/i\/lists\/add_member$/), component: from(lists, 'AddToLists'), layout: 'modal' },
  { match: at(/^\/i\/lists\/[^/]+$/), component: from(lists, 'ListPage') },
  { match: at(/^\/(\w{1,15}|i)\/lists$/), component: from(lists, 'default') },
  { match: at(/^\/i\/communities\/[^/]+$/), component: from(community, 'CommunityPage') },
  { match: at(/^\/(\w{1,15}|i)\/communities$/), component: from(community, 'default') },
  {
    match: at(/^\/i\/monetization(\/|$)/),
    component: lazy(() => import('./ui/creator/monetization')),
    keyOf: () => '/i/monetization'
  },
  { match: at(/^\/i\/account_analytics$/), component: from(analytics, 'default') },
  {
    match: at(/^\/\w{1,15}\/status\/\d+\/analytics$/),
    component: from(analytics, 'PostAnalytics'),
    layout: 'modal'
  },
  {
    match: at(/^\/i\/promote\/\d+$/),
    component: from(() => import('./ui/creator/ads'), 'Promote'),
    layout: 'modal'
  },
  { match: at(/^\/compose\/articles$/), component: from(articles, 'default') },
  {
    match: at(/^\/compose\/articles\/[^/]+$/),
    component: from(articles, 'ArticleEditor'),
    hideTabs: () => true
  },
  { match: at(/^\/\w{1,15}\/article\/\d+$/), component: from(articles, 'ArticlePage'), guests: true },
  { match: at(/^\/follower_requests$/), component: from(people, 'FollowerRequests') },
  { match: at(/^\/i\/spaces$/), component: from(spaces, 'default') },
  { match: at(/^\/i\/spaces\/[^/]+$/), component: from(spaces, 'Room'), hideTabs: () => true },
  { match: at(/^\/jobs$/), component: from(people, 'Jobs') },
  { match: at(/^\/i\/communitynotes$/), component: from(people, 'NotesHub') },
  {
    match: (path) => at(/^\/settings(\/|$)/)(path) && bare(path) !== '/settings/profile',
    component: lazy(() => import('./ui/settings')),
    layout: 'wide',
    keyOf: () => '/settings'
  }
];

/** Lists the player pinned next to "For you" and "Following". A hook, called on every render of Home. */
export function useHomeTabs(): HomeTab[] {
  const pinned = useLists().filter((list) => list.pinned);
  const now = useNow(30_000);
  const key = membersKey(pinned);
  return useMemo(
    () =>
      pinned.map(({ id, name, memberIds }) => ({
        id: `list:${id}`,
        label: name,
        ids: listPosts(memberIds, now)
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, now]
  );
}
