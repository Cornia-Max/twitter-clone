/** Crop, turns and straightening of the editor. All rectangles are shares (0..1) of the turned picture. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Shape {
  /** Quarter turns to the left. */
  turns: 0 | 1 | 2 | 3;
  flip: boolean;
  /** Fine rotation, -45..45 degrees clockwise. */
  angle: number;
  crop: Rect;
}
export const WHOLE: Rect = { x: 0, y: 0, w: 1, h: 1 };
export const UNTOUCHED: Shape = { turns: 0, flip: false, angle: 0, crop: WHOLE };
export const isUntouched = ({ turns, flip, angle, crop }: Shape): boolean =>
  !turns && !flip && !angle && crop.w > 0.999 && crop.h > 0.999;

export const turnedSize = (
  width: number,
  height: number,
  turns: number
): { width: number; height: number } => (turns % 2 ? { width: height, height: width } : { width, height });

/** How much a picture must grow so that it still fills its own frame after a small rotation. */
export function coverScale(width: number, height: number, angle: number): number {
  const radians = (Math.abs(angle) * Math.PI) / 180;
  const [sin, cos] = [Math.sin(radians), Math.cos(radians)];
  return Math.max(cos + (height / width) * sin, cos + (width / height) * sin);
}

/** The largest centred crop of this aspect (width / height in pixels); null is the free form. */
export function cropTo(aspect: number | null, width: number, height: number): Rect {
  if (!aspect) return WHOLE;
  const own = width / height;
  const [w, h] = aspect > own ? [1, own / aspect] : [aspect / own, 1];
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

export type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const SMALLEST = 0.08;
const within = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** Moves one handle by a share of the picture. `ratio` keeps w / h (in shares), null leaves both free. */
export function dragCrop(start: Rect, handle: Handle, dx: number, dy: number, ratio: number | null): Rect {
  if (handle === 'move')
    return { ...start, x: within(start.x + dx, 0, 1 - start.w), y: within(start.y + dy, 0, 1 - start.h) };
  let [left, top, right, bottom] = [start.x, start.y, start.x + start.w, start.y + start.h];
  if (handle.includes('w')) left = within(left + dx, 0, right - SMALLEST);
  if (handle.includes('e')) right = within(right + dx, left + SMALLEST, 1);
  if (handle.includes('n')) top = within(top + dy, 0, bottom - SMALLEST);
  if (handle.includes('s')) bottom = within(bottom + dy, top + SMALLEST, 1);
  if (!ratio) return { x: left, y: top, w: right - left, h: bottom - top };
  // The side that was not dragged stays where it is.
  const fromRight = handle.includes('w');
  const fromBottom = handle.includes('n');
  const roomW = fromRight ? start.x + start.w : 1 - start.x;
  const roomH = fromBottom ? start.y + start.h : 1 - start.y;
  let w = handle === 'n' || handle === 's' ? (bottom - top) * ratio : right - left;
  w = Math.min(w, roomW, roomH * ratio);
  const h = w / ratio;
  return {
    x: fromRight ? start.x + start.w - w : start.x,
    y: fromBottom ? start.y + start.h - h : start.y,
    w,
    h
  };
}

/** The same region after another quarter turn to the left. */
export const turnRect = ({ x, y, w, h }: Rect): Rect => ({ x: y, y: 1 - x - w, w: h, h: w });
export const flipRect = (rect: Rect): Rect => ({ ...rect, x: 1 - rect.x - rect.w });

/** Pixels the saved picture has. */
export function outputSize(
  width: number,
  height: number,
  { turns, crop }: Shape
): { width: number; height: number } {
  const turned = turnedSize(width, height, turns);
  return {
    width: Math.max(1, Math.round(turned.width * crop.w)),
    height: Math.max(1, Math.round(turned.height * crop.h))
  };
}

/** Draws the picture turned, straightened and cropped into a canvas of `outputSize` times `scale`. */
export function drawShaped(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  shape: Shape,
  scale = 1
): void {
  const turned = turnedSize(width, height, shape.turns);
  const cover = coverScale(turned.width, turned.height, shape.angle);
  context.save();
  context.scale(scale, scale);
  context.translate(turned.width * (0.5 - shape.crop.x), turned.height * (0.5 - shape.crop.y));
  context.rotate((shape.angle * Math.PI) / 180);
  context.scale(cover * (shape.flip ? -1 : 1), cover);
  context.rotate((-shape.turns * Math.PI) / 2);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, -width / 2, -height / 2, width, height);
  context.restore();
}
