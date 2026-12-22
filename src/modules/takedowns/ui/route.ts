import { openUrl } from '@/os/api';

/** To another site, in the same tab. */
export const visit = (url: string): void => openUrl(url, { newTab: false });

export const plain = (path: string): string => path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
export const queryOf = (path: string): URLSearchParams =>
  new URLSearchParams(path.split('#')[0].split('?')[1] ?? '');
