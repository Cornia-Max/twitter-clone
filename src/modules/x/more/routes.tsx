import type { HomeTab, MoreRoute } from '../ui/core/more';

/**
 * Screens of X beyond posts and people: messages, Grok, Premium, bookmarks, lists, communities, monetisation, analytics,
 * settings. The router asks here first; `match` gets the path with its query. See `../ui/core/more` for the layouts and
 * `../ui` for the shared parts.
 */
export const moreRoutes: MoreRoute[] = [];

/** Lists and communities the player pinned next to "For you" and "Following". A hook, called on every render of Home. */
export const useHomeTabs = (): HomeTab[] => [];
