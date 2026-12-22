import { useXBadges } from '../../engine';
import { to } from '../core/routes';
import type { IconName } from '../core/icons';
import type { XAccount } from '../../engine';

export interface NavItem {
  id: string;
  label: string;
  path: string;
  icon: IconName | 'grok';
  iconOn?: IconName;
  badge?: number;
}

/** Which main tab a path belongs to. */
export function sectionOf(path: string, handle?: string): string {
  const [first = 'home', second = ''] = path.split('?')[0].split('/').filter(Boolean);
  if (first === 'search' || (first === 'i' && second === 'trending')) return 'explore';
  if (first === 'i')
    return { grok: 'grok', bookmarks: 'bookmarks', premium_sign_up: 'premium' }[second] ?? '';
  if (handle && first.toLowerCase() === handle.toLowerCase())
    return second === 'communities'
      ? 'communities'
      : second === 'lists'
        ? 'lists'
        : second === 'status'
          ? ''
          : 'profile';
  return first;
}

export function useMainItems(
  me: XAccount | undefined
): Record<
  | 'home'
  | 'explore'
  | 'notifications'
  | 'messages'
  | 'grok'
  | 'premium'
  | 'bookmarks'
  | 'communities'
  | 'profile',
  NavItem
> {
  const badges = useXBadges();
  const handle = me?.handle ?? '';
  return {
    home: { id: 'home', label: 'Home', path: to.home, icon: 'home', iconOn: 'homeFill' },
    explore: { id: 'explore', label: 'Explore', path: to.explore, icon: 'search', iconOn: 'searchFill' },
    notifications: {
      id: 'notifications',
      label: 'Notifications',
      path: to.notifications,
      icon: 'bell',
      iconOn: 'bellFill',
      badge: badges.notifications
    },
    messages: {
      id: 'messages',
      label: 'Chat',
      path: to.messages,
      icon: 'mail',
      iconOn: 'mailFill',
      badge: badges.messages
    },
    grok: { id: 'grok', label: 'Grok', path: to.grok, icon: 'grok' },
    premium: { id: 'premium', label: 'Premium', path: to.premium, icon: 'x' },
    bookmarks: {
      id: 'bookmarks',
      label: 'Bookmarks',
      path: to.bookmarks,
      icon: 'bookmark',
      iconOn: 'bookmarkFill'
    },
    communities: { id: 'communities', label: 'Communities', path: to.communities(handle), icon: 'people' },
    profile: { id: 'profile', label: 'Profile', path: to.profile(handle), icon: 'user', iconOn: 'userFill' }
  };
}
