import { getPlayer } from '@/world/player';

export const longDay = (at: number): string =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: getPlayer()?.home.timezone }).format(at);
