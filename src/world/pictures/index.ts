/* Claude's eyes and hands. `look` tells everybody what a picture shows, so that they react to what is really in it.
   `draw` makes new pictures: in the look of what an account really posts, or out of another picture. */

import type { MediaItem } from '@/contracts/common';
import type { GifWish } from './choose-gif';
import type { DrawRequest } from './draw';

export { foundBy, inWords, isSeen, look, saidWithout, shown } from './look';
export type { DrawRequest };

/** A GIF of the real search that says what somebody wants to say, or none. */
export const chooseGif = async (wanted: GifWish): Promise<MediaItem | undefined> =>
  (await import('./choose-gif')).chooseGif(wanted);

/** The easel, its typefaces and marks are loaded with the first picture somebody makes. */
export const draw = async (request: DrawRequest): Promise<MediaItem | null> =>
  (await import('./draw')).draw(request);
