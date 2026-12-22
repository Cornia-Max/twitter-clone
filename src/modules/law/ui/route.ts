import { openUrl } from '@/os/api';
import { homeOf } from '../engine/cast';

export interface Route {
  /** Parts of the path without slashes. */
  parts: string[];
  query: URLSearchParams;
}

export function routeOf(path: string): Route {
  const [plain, search = ''] = path.split('#')[0].split('?');
  return {
    parts: plain.split('/').filter(Boolean).map(decodeURIComponent),
    query: new URLSearchParams(search)
  };
}

/** To another site, in the same tab. */
export const visit = (url: string): void => openUrl(url, { newTab: false });

export const usDate = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });

/** When the court meets, by the clock on its own wall: 'Feb 4, 2027, 10:00 AM PST'. */
export const courtTime = (at: number): string =>
  new Date(at)
    .toLocaleString(homeOf().countryCode === 'US' ? 'en-US' : 'en-GB', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: homeOf().timezone,
      timeZoneName: 'short'
    })
    .replace(/\u202f/g, ' ');
