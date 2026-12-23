import { openApp } from '@/os/api';

/** Opens the notebook with something the player has said somewhere, to be made true. */
export const makeItTrue = (text: string): void =>
  openApp('story', `/?text=${encodeURIComponent(text.trim().slice(0, 2000))}`);
