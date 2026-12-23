/** What a website's icon is made of: the colour it stands on, if it has one, and its mark alone. */
export interface IconShape {
  /** One colour all along the edge: on a tile it goes on to the rim instead of sitting there as a box in a box. */
  ground?: string;
  /** Only the mark, for places that want it in a single colour (the status bar). Empty where nothing stands out. */
  mark: string;
}

const SIDE = 64;
const known = new Map<string, IconShape>();

/** The colour of the edge, where all four sides have the same one. A see-through or many-coloured edge has none. */
export function groundOf(pixels: Uint8ClampedArray, side: number): [number, number, number] | null {
  const mid = Math.floor(side / 2);
  const inset = Math.max(1, Math.round(side * 0.03));
  const far = side - 1 - inset;
  const at = (x: number, y: number): number[] => [
    ...pixels.slice((y * side + x) * 4, (y * side + x) * 4 + 4)
  ];
  const [first, ...rest] = [at(mid, inset), at(mid, far), at(inset, mid), at(far, mid)];
  if (first[3] < 250) return null;
  if (rest.some((p) => p[3] < 250 || [0, 1, 2].some((i) => Math.abs(p[i] - first[i]) > 14))) return null;
  return [first[0], first[1], first[2]];
}

/** Keeps what differs from the ground. An icon without one is taken by its outline. */
export function cutOut(pixels: Uint8ClampedArray, ground: [number, number, number] | null): boolean {
  if (!ground) return true;
  let most = 0;
  const far = (i: number): number =>
    pixels[i + 3] < 128
      ? 0
      : Math.max(...[0, 1, 2].map((c) => Math.abs(pixels[i + c] - ground[c]))) * (pixels[i + 3] / 255);
  for (let i = 0; i < pixels.length; i += 4) most = Math.max(most, far(i));
  if (most < 24) return false;
  for (let i = 0; i < pixels.length; i += 4) pixels[i + 3] = Math.min(255, (far(i) / most) * 330);
  return true;
}

/** Reads an icon that has loaded. `null` where the browser does not let its pixels be read. */
export function shapeOf(image: HTMLImageElement): IconShape | null {
  const seen = known.get(image.src);
  if (seen) return seen;
  const canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE });
  const painter = canvas.getContext('2d', { willReadFrequently: true });
  if (!painter) return null;
  try {
    painter.drawImage(image, 0, 0, SIDE, SIDE);
    const picture = painter.getImageData(0, 0, SIDE, SIDE);
    const ground = groundOf(picture.data, SIDE);
    const clear = cutOut(picture.data, ground);
    painter.putImageData(picture, 0, 0);
    const shape = {
      ground: ground ? `rgb(${ground.join(' ')})` : undefined,
      mark: clear ? canvas.toDataURL() : ''
    };
    known.set(image.src, shape);
    return shape;
  } catch {
    return null;
  }
}
