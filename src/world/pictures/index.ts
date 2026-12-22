/* Claude's eyes and hands. `look` tells everybody what a picture shows, so that they react to what is really in it.
   `draw` makes new pictures: in the look of what an account really posts, or out of another picture. */

import type { MediaItem } from '@/contracts/common';
import type { DrawRequest } from './draw';

export { look, shown } from './look';
export type { DrawRequest };

/** The easel, its typefaces and marks are loaded with the first picture somebody makes. */
export const draw = async (request: DrawRequest): Promise<MediaItem | null> =>
  (await import('./draw')).draw(request);
