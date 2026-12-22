export interface Fit {
  /** Logical size of the display, in CSS px as apps see it. */
  width: number;
  height: number;
  /** CSS `zoom` that makes it fit the window. 1 whenever possible: apps then render pixel for pixel. */
  scale: number;
}

/** 1080 x 2424, the display of a current 6.3" Pixel at 420 dpi. */
export const PHONE = { width: 412, ratio: 2424 / 1080, minWidth: 376, minRatio: 2 };

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

/**
 * Picks the largest believable phone for the space there is. Small laptops first get a slightly narrower phone, then a
 * slightly stubbier one, and only below that is everything scaled down.
 */
export function fitPhone(room: { width: number; height: number }): Fit {
  const width = Math.round(clamp(room.height / PHONE.ratio, PHONE.minWidth, PHONE.width));
  const height = Math.round(clamp(room.height, width * PHONE.minRatio, width * PHONE.ratio));
  const scale = Math.min(1, room.height / height, room.width / width);
  return { width, height, scale: Math.floor(scale * 1000) / 1000 };
}

/** The unfolded device: as large as it can be between a square fold (1.15) and a 16:10 tablet. */
export function fitWide(room: { width: number; height: number }): Fit {
  const height = Math.round(clamp(room.height, 640, 900));
  const width = Math.round(clamp(room.width, height * 1.15, Math.min(1280, height * 1.6)));
  const scale = Math.min(1, room.height / height, room.width / width);
  return { width, height, scale: Math.floor(scale * 1000) / 1000 };
}

/** The largest `size` the player's choice can have here: below 320 logical px apps no longer fit. */
export const fitSize = (size: number, width: number): number =>
  size > 1 ? Math.max(1, Math.min(size, width / 320)) : size;

/** On a real phone the frame disappears: the page is the display. */
export const isHandheld = (width: number, height: number, coarse: boolean): boolean =>
  width < 600 || (coarse && height < 500);
