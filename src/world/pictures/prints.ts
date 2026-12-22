import { rng } from '@/kernel/rng';
import { canvasOf } from './files';
import { parseColour } from './colour';

/* What a designer does to a found picture before it goes into a layout: print it in one ink, in dots, in two colours. */

export const PRINTS = ['ink', 'halftone', 'photocopy', 'duotone', 'mono'] as const;
export type Print = (typeof PRINTS)[number];
export const isPrint = (value: string | null): value is Print => PRINTS.includes(value as Print);

/** 0 (black) to 1 (white) per pixel, stretched so that the paper is white and the darkest parts are black. */
function tones(data: Uint8ClampedArray): Float32Array {
  const grey = new Float32Array(data.length / 4).fill(1);
  const histogram = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < grey.length; i++) {
    if (data[i * 4 + 3] < 128) continue;
    const v = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
    grey[i] = v;
    count++;
    histogram[Math.min(255, Math.floor(v * 255))]++;
  }
  const at = (share: number): number => {
    let left = share * count;
    for (let v = 0; v < 256; v++) if ((left -= histogram[v]) <= 0) return v / 255;
    return 1;
  };
  const [black, white] = [at(0.03), at(0.9)];
  const range = Math.max(white - black, 0.08);
  return grey.map((v) => Math.min(Math.max((v - black) / range, 0), 1));
}

/**
 * How bright the paper is at every spot. Old plates are yellow at the edges and grey in the fold: measured against the
 * paper around it only the ink is dark, and drawings on a dark ground keep their detail.
 */
function paperOf(light: Float32Array, width: number, height: number): (x: number, y: number) => number {
  const cell = Math.max(6, Math.round(Math.max(width, height) / 26));
  const [columns, rows] = [Math.ceil(width / cell), Math.ceil(height / cell)];
  const brightest = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const seen: number[] = [];
      const step = Math.max(1, Math.floor(cell / 9));
      for (let y = row * cell; y < Math.min(height, (row + 1) * cell); y += step)
        for (let x = column * cell; x < Math.min(width, (column + 1) * cell); x += step)
          seen.push(light[y * width + x]);
      seen.sort((a, b) => a - b);
      brightest[row * columns + column] = seen[Math.floor(seen.length * 0.88)] ?? 1;
    }
  const get = (column: number, row: number): number =>
    brightest[Math.min(Math.max(row, 0), rows - 1) * columns + Math.min(Math.max(column, 0), columns - 1)];
  const wide = Float32Array.from(brightest, (_, i) => {
    const [column, row] = [i % columns, Math.floor(i / columns)];
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += get(column + dx, row + dy);
    return Math.max(sum / 9, brightest[i] * 0.9);
  });
  brightest.set(wide);
  return (x, y) => {
    const [u, v] = [x / cell - 0.5, y / cell - 0.5];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [u - i, v - j];
    const top = get(i, j) * (1 - a) + get(i + 1, j) * a;
    return top * (1 - b) + (get(i, j + 1) * (1 - a) + get(i + 1, j + 1) * a) * b;
  };
}

/** Longest side at which the outline is looked for. Finer than that is paper grain. */
const OUTLINE = 900;

export interface Outline {
  /** One per pixel: does it belong to the object? */
  mask: Uint8Array;
  /** First and last column and row of the object. */
  box: { left: number; top: number; right: number; bottom: number };
  /** The sides of the picture that cut the object off. */
  ends: string[];
}

/**
 * Where the object ends and the plain ground begins that it was photographed or printed on. Captions, numbers and specks
 * around it are not part of it. Null when there is no plain ground: nothing is torn out of a scene.
 */
export function outlineOf(data: Uint8ClampedArray, width: number, height: number): Outline | null {
  const size = width * height;
  const off = (i: number, r: number, g: number, b: number): number =>
    Math.max(Math.abs(data[i] - r), Math.abs(data[i + 1] - g), Math.abs(data[i + 2] - b));

  const rim = Math.max(2, Math.round(Math.min(width, height) * 0.012));
  const edge: number[] = [];
  for (let i = 0; i < size; i++) {
    const x = i % width;
    const y = (i / width) | 0;
    if (x < rim || y < rim || x >= width - rim || y >= height - rim) edge.push(i);
  }
  const middle = (channel: number): number =>
    edge.map((i) => data[i * 4 + channel]).sort((a, b) => a - b)[edge.length >> 1];
  const [r, g, b] = [middle(0), middle(1), middle(2)];
  const plain = edge.filter((i) => off(i * 4, r, g, b) < 34);
  if (plain.length < edge.length * 0.6) return null;

  // Runs inwards from the edges as long as the ground changes slowly, as it does on old paper and behind lit objects.
  const inside = new Uint8Array(size).fill(1);
  // Every pixel has one place in it.
  const queue = new Int32Array(size);
  let end = 0;
  const flood = (start: number, joins: (from: number, to: number) => boolean): number => {
    for (let at = start; at < end; at++) {
      const i = queue[at];
      const x = i % width;
      for (let side = 0; side < 4; side++) {
        const next = side === 0 ? i - 1 : side === 1 ? i + 1 : side === 2 ? i - width : i + width;
        if ((side === 0 && !x) || (side === 1 && x === width - 1) || next < 0 || next >= size) continue;
        if (inside[next] !== 1 || !joins(i, next)) continue;
        inside[next] = 0;
        queue[end++] = next;
      }
    }
    return end - start;
  };
  for (const i of plain) [inside[i], queue[end++]] = [0, i];
  const ground = flood(0, (from, to) => {
    const away = off(to * 4, r, g, b);
    return (
      away < 24 || (away < 64 && off(to * 4, data[from * 4], data[from * 4 + 1], data[from * 4 + 2]) < 6)
    );
  });
  if (ground > size * 0.985 || ground < size * 0.07) return null;

  // Between the legs of a chair there is paper as well: wherever the very same ground shows through in a larger spot.
  // A dark spot on a dark ground is more likely a shadow.
  const hole = size * (Math.max(r, g, b) < 48 ? 0.012 : 0.0012);
  for (let i = 0; i < size; i++) {
    if (inside[i] !== 1 || off(i * 4, r, g, b) > 9) continue;
    const start = end;
    inside[i] = 0;
    queue[end++] = i;
    if (flood(start, (_, to) => off(to * 4, r, g, b) < 20) >= hole) continue;
    // Not one. These will be queued again as a part of the object.
    for (let at = start; at < end; at++) inside[queue[at]] = 2;
    end = start;
  }
  for (let i = 0; i < size; i++) if (inside[i] === 2) inside[i] = 1;

  // What is left falls into pieces: the object or objects, and lettering, dust and the rule around the plate.
  const pieces: { start: number; count: number; cut: boolean }[] = [];
  for (let i = 0; i < size; i++) {
    if (inside[i] !== 1) continue;
    const start = end;
    inside[i] = 0;
    queue[end++] = i;
    const count = flood(start, () => true);
    let cut = false;
    for (let at = start; at < end && !cut; at++) {
      const [x, y] = [queue[at] % width, (queue[at] / width) | 0];
      cut = !x || !y || x === width - 1 || y === height - 1;
    }
    pieces.push({ start, count, cut });
  }
  const largest = Math.max(...pieces.map(({ count }) => count), 0);
  const mask = new Uint8Array(size);
  const box = { left: width, top: height, right: 0, bottom: 0 };
  const cuts = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const { start, count, cut } of pieces) {
    // What the crop cut off beside the object belongs to something else.
    if (count < largest * (cut ? 0.45 : 0.04)) continue;
    for (let at = start; at < start + count; at++) {
      const i = queue[at];
      const x = i % width;
      const y = (i / width) | 0;
      if (x < box.left) box.left = x;
      if (x > box.right) box.right = x;
      if (y < box.top) box.top = y;
      if (y > box.bottom) box.bottom = y;
      if (!x) cuts.left++;
      if (!y) cuts.top++;
      if (x === width - 1) cuts.right++;
      if (y === height - 1) cuts.bottom++;
      mask[i] = 1;
    }
  }
  const [wide, high] = [box.right - box.left, box.bottom - box.top];
  if (wide < 8 || high < 8) return null;
  const ends = Object.entries(cuts)
    .filter(([side, count]) => count > (side === 'top' || side === 'bottom' ? wide : high) * 0.04)
    .map(([side]) => side);
  return { mask, box, ends };
}

/** The object without its ground, trimmed to what is left. `dataset.ends` says which sides of `source` had cut it off. */
export function cutOut(source: HTMLCanvasElement): HTMLCanvasElement | null {
  const scale = Math.min(1, OUTLINE / Math.max(source.width, source.height));
  const { canvas: small, context } = canvasOf(source.width * scale, source.height * scale);
  const { width, height } = small;
  context.filter = 'blur(1.2px)';
  context.drawImage(source, 0, 0, width, height);
  const outline = outlineOf(context.getImageData(0, 0, width, height).data, width, height);
  if (!outline) return null;

  const { mask, box, ends } = outline;
  const shape = context.createImageData(width, height);
  mask.forEach((belongs, i) => void (shape.data[i * 4 + 3] = belongs * 255));
  context.filter = 'none';
  context.putImageData(shape, 0, 0);
  const { canvas, context: out } = canvasOf(
    (box.right - box.left + 1) / scale,
    (box.bottom - box.top + 1) / scale
  );
  const [x, y] = [-box.left / scale, -box.top / scale];
  out.filter = `blur(${Math.max(0.7, 0.9 / scale)}px)`;
  out.drawImage(small, x, y, width / scale, height / scale);
  out.filter = 'none';
  // A hair smaller than found, so that no seam of the old ground remains.
  const soft = out.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < soft.data.length; i += 4)
    soft.data[i] = Math.min(255, Math.max(0, (soft.data[i] - 124) * 2.3));
  out.putImageData(soft, 0, 0);
  out.globalCompositeOperation = 'source-in';
  out.drawImage(source, x, y);
  out.globalCompositeOperation = 'source-over';
  canvas.dataset.ends = ends.join(' ');
  return canvas;
}

/** Longest side at which printed lines are sorted into things. */
const SORT = 700;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Thing {
  ink: number;
  /** In cells: first column, first row, last column, last row. */
  box: [number, number, number, number];
  /** It reaches the edge of the picture, where it was cut off. */
  cut: boolean;
}

interface Sorted {
  /** Pixels per cell. */
  step: number;
  columns: number;
  rows: number;
  ink: Float32Array;
  /** Which thing a cell belongs to, or -1. */
  owner: Int32Array;
  things: Thing[];
  /** Cells of the line that frames the plate. They belong to nothing. */
  rules: Uint8Array | null;
}

/**
 * Plates have a line around them. In a crop one side of it is left standing like a scratch: straight, thin, from end to
 * end, and nearly upright or level. Null when there is none.
 */
export function rulesIn(ink: Float32Array, columns: number, rows: number): Uint8Array | null {
  const found = new Uint8Array(columns * rows);
  let any = false;
  const search = (across: number, along: number, cell: (x: number, y: number) => number): void => {
    const drawn = (x: number, y: number): boolean => x >= 0 && x < across && ink[cell(x, y)] >= INKED;
    const lean = Math.ceil(along * 0.012);
    for (let slant = -lean; slant <= lean; slant++) {
      const at = (x: number, y: number): number => Math.round(x + (slant * y) / along);
      for (let x = 0; x < across; x++) {
        // Every seventh spot tells whether it is worth a closer look.
        let hits = 0;
        for (let y = 0; y < along; y += 7) if (drawn(at(x, y), y)) hits++;
        if (hits * 7 < along * 0.8) continue;
        let [on, beside] = [0, 0];
        for (let y = 0; y < along; y++) {
          if (drawn(at(x, y), y)) on++;
          if (drawn(at(x, y) - 4, y)) beside++;
          if (drawn(at(x, y) + 4, y)) beside++;
        }
        if (on < along * 0.86 || beside > along * 0.7) continue;
        any = true;
        for (let y = 0; y < along; y++)
          // Where a branch crosses the line it stays.
          if (!drawn(at(x, y) - 4, y) || !drawn(at(x, y) + 4, y))
            for (let side = -1; side <= 1; side++) {
              const here = at(x, y) + side;
              if (here >= 0 && here < across) found[cell(here, y)] = 1;
            }
      }
    }
  };
  search(columns, rows, (x, y) => y * columns + x);
  search(rows, columns, (y, x) => y * columns + x);
  return any ? found : null;
}

/** What is not paper falls into things. Lines that lie close together belong together. */
function sortInk(strength: (i: number) => number, width: number, height: number): Sorted {
  const step = Math.max(1, Math.ceil(Math.max(width, height) / SORT));
  const [columns, rows] = [Math.ceil(width / step), Math.ceil(height / step)];
  const ink = new Float32Array(columns * rows);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      ink[((y / step) | 0) * columns + ((x / step) | 0)] += strength(y * width + x) / (step * step);

  const rules = rulesIn(ink, columns, rows);
  rules?.forEach((rule, i) => void (rule && (ink[i] = 0)));
  const reach = Math.max(1, Math.round(Math.max(columns, rows) * 0.006));
  const near = new Uint8Array(columns * rows);
  for (let i = 0; i < ink.length; i++) {
    if (ink[i] < INKED) continue;
    const [cx, cy] = [i % columns, (i / columns) | 0];
    const [from, to] = [Math.max(0, cx - reach), Math.min(columns - 1, cx + reach) + 1];
    for (let y = Math.max(0, cy - reach); y <= Math.min(rows - 1, cy + reach); y++)
      near.fill(1, y * columns + from, y * columns + to);
  }

  const owner = new Int32Array(columns * rows).fill(-1);
  const queue = new Int32Array(columns * rows);
  const things: Thing[] = [];
  const rim = 1 + reach;
  for (let first = 0; first < near.length; first++) {
    if (!near[first] || owner[first] >= 0) continue;
    const id = things.length;
    const thing: Thing = { ink: 0, box: [columns, rows, 0, 0], cut: false };
    let end = 0;
    const take = (i: number): void => {
      if (!near[i] || owner[i] >= 0) return;
      owner[i] = id;
      queue[end++] = i;
    };
    take(first);
    for (let at = 0; at < end; at++) {
      const i = queue[at];
      const [x, y] = [i % columns, (i / columns) | 0];
      thing.ink += ink[i];
      if (ink[i] >= INKED) {
        const { box } = thing;
        if (x < box[0]) box[0] = x;
        if (y < box[1]) box[1] = y;
        if (x > box[2]) box[2] = x;
        if (y > box[3]) box[3] = y;
        if (x < rim || y < rim || x >= columns - rim || y >= rows - rim) thing.cut = true;
      }
      if (x) take(i - 1);
      if (x < columns - 1) take(i + 1);
      if (y) take(i - columns);
      if (y < rows - 1) take(i + columns);
    }
    things.push(thing);
  }
  return { step, columns, rows, ink, owner, things, rules };
}
/** A cell with this much of it covered counts as drawn on. */
const INKED = 0.22;

/**
 * Plates show several things, with captions, borders and dust. When one thing holds most of the ink, whatever the crop
 * cut off next to it goes, and so do specks; what stands around it, such as the letters of its parts, stays. A scene
 * that fills the whole picture is left alone, and so is everything when `whole`, except for the line around the plate.
 */
export function onlyTheThing(alpha: Uint8ClampedArray, width: number, height: number, whole = false): void {
  const { step, columns, owner, things, rules } = sortInk((i) => alpha[i * 4 + 3] / 255, width, height);
  if (rules)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (rules[((y / step) | 0) * columns + ((x / step) | 0)]) alpha[(y * width + x) * 4 + 3] = 0;
  if (whole) return;
  const most = Math.max(0, ...things.map((thing) => thing.ink));
  if (most < things.reduce((sum, { ink }) => sum + ink, 0) * 0.5) return;
  const gone = things.map((thing) => thing.ink < most * 0.0015 || (thing.cut && thing.ink < most * 0.45));
  if (!gone.includes(true)) return;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const thing = owner[((y / step) | 0) * columns + ((x / step) | 0)];
      if (thing < 0 || gone[thing]) alpha[(y * width + x) * 4 + 3] = 0;
    }
}

/**
 * Nobody marks a thing on a plate exactly. The mark is moved to the outline of what was meant: a little further out
 * where it cuts into the thing, further in where there is only paper. Null when there is no single thing on plain paper.
 */
export function snap(
  source: CanvasImageSource,
  { width, height }: { width: number; height: number },
  mark: Box
): Box | null {
  const scale = Math.min(1, SORT / Math.max(width, height));
  const { canvas, context } = canvasOf(width * scale, height * scale);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const light = tones(data);
  const paper = paperOf(light, canvas.width, canvas.height);
  const { columns, rows, ink, owner, things } = sortInk(
    (i) => {
      const around = Math.max(paper(i % canvas.width, (i / canvas.width) | 0), 0.35);
      return Math.min(1, Math.max(0, (1 - light[i] / around - 0.19) / 0.4));
    },
    canvas.width,
    canvas.height
  );

  const [x0, y0] = [mark.x * scale, mark.y * scale];
  const [x1, y1] = [x0 + mark.width * scale, y0 + mark.height * scale];
  const within = new Float32Array(things.length);
  for (let i = 0; i < owner.length; i++) {
    const [x, y] = [i % columns, (i / columns) | 0];
    if (owner[i] >= 0 && x >= x0 && x <= x1 && y >= y0 && y <= y1) within[owner[i]] += ink[i];
  }
  const all = within.reduce((sum, n) => sum + n, 0);
  const main = within.indexOf(Math.max(...within));
  if (!all || within[main] < all * 0.5) return null;
  // With the thing itself come its own small parts and letters.
  const meant = things.filter(
    ({ ink: whole }, i) => i === main || (within[i] > whole * 0.6 && whole > things[main].ink * 0.004)
  );
  const outline = [0, 1, 2, 3].map((side) =>
    side < 2
      ? Math.min(...meant.map(({ box }) => box[side]))
      : Math.max(...meant.map(({ box }) => box[side])) + 1
  );
  // A plate drawn over from edge to edge is a scene.
  if ((outline[2] - outline[0]) * (outline[3] - outline[1]) > columns * rows * 0.97) return null;
  // Whole when it nearly fits the mark. Otherwise a part was meant, or several things that hang together: then only
  // empty paper is taken off.
  const [far, deep] = [(x1 - x0) * 0.3, (y1 - y0) * 0.3];
  const whole =
    outline[0] > x0 - far && outline[1] > y0 - deep && outline[2] < x1 + far && outline[3] < y1 + deep;
  const air = Math.max(columns, rows) * 0.008;
  const [left, top] = [outline[0] - air, outline[1] - air].map((at, i) =>
    Math.max(0, whole ? at : Math.max(at, [x0, y0][i]))
  );
  const [right, bottom] = [outline[2] + air, outline[3] + air].map((at, i) =>
    Math.min([columns, rows][i], whole ? at : Math.min(at, [x1, y1][i]))
  );
  if (right - left < 6 || bottom - top < 6) return null;
  return { x: left / scale, y: top / scale, width: (right - left) / scale, height: (bottom - top) / scale };
}

/**
 * `source` is already cut to the size it has in the layout. 'ink', 'halftone' and 'photocopy' leave the paper
 * transparent, so that whatever lies underneath shows through.
 */
export function print(
  source: HTMLCanvasElement,
  how: Print,
  {
    ink = '#141413',
    paper = '#F4F1EA',
    dot = 7,
    whole = false
  }: {
    ink?: string;
    paper?: string;
    dot?: number;
    /** It fills its panel from edge to edge: nothing in it is there by accident. */
    whole?: boolean;
  }
): HTMLCanvasElement {
  const { width, height } = source;
  const context = source.getContext('2d', { willReadFrequently: true })!;
  const image = context.getImageData(0, 0, width, height);
  const light = tones(image.data);
  const dark = parseColour(ink)?.rgb ?? [20, 20, 19];
  const bright = parseColour(paper)?.rgb ?? [244, 241, 234];
  const { canvas, context: out } = canvasOf(width, height);

  if (how === 'halftone') {
    // Rows of dots at 45 degrees, each as large as its spot is dark.
    const step = Math.max(3, dot);
    const reach = Math.ceil((width + height) / step);
    const [cos, sin] = [Math.SQRT1_2, Math.SQRT1_2];
    out.fillStyle = `rgb(${dark.map(Math.round).join(' ')})`;
    out.beginPath();
    for (let row = -reach; row <= reach; row++)
      for (let column = -reach; column <= reach; column++) {
        const x = (column * cos - row * sin) * step + width / 2;
        const y = (column * sin + row * cos) * step + height / 2;
        if (x < -step || y < -step || x > width + step || y > height + step) continue;
        const px = Math.min(Math.max(Math.round(x), 0), width - 1);
        const py = Math.min(Math.max(Math.round(y), 0), height - 1);
        if (image.data[(py * width + px) * 4 + 3] < 128) continue;
        const radius = Math.sqrt(1 - light[py * width + px]) * step * 0.72;
        if (radius < 0.35) continue;
        out.moveTo(x + radius, y);
        out.arc(x, y, radius, 0, Math.PI * 2);
      }
    out.fill();
    return canvas;
  }

  const random = rng(`${how}${width}${height}`);
  const paperAt = how === 'ink' ? paperOf(light, width, height) : null;
  const result = out.createImageData(width, height);
  const pixels = result.data;
  for (let i = 0; i < light.length; i++) {
    const v = light[i];
    // Where an object was cut out there is nothing to print.
    let alpha = image.data[i * 4 + 3] / 255;
    let [r, g, b] = dark;
    if (how === 'mono') r = g = b = v * 255;
    else if (how === 'duotone') {
      r += (bright[0] - r) * v;
      g += (bright[1] - g) * v;
      b += (bright[2] - b) * v;
    } else if (paperAt) {
      const around = Math.max(0.42, paperAt(i % width, (i / width) | 0));
      // What shines through from the other side of the page is lighter than a fifth.
      alpha *= Math.min(1, Math.max(0, (1 - v / around - 0.19) / 0.46));
    } else {
      const edge = 0.52 + (random.next() - 0.5) * 0.34;
      alpha *= Math.min(Math.max((edge - v) * 5 + 0.5, 0), 1);
    }
    pixels[i * 4] = r;
    pixels[i * 4 + 1] = g;
    pixels[i * 4 + 2] = b;
    pixels[i * 4 + 3] = alpha * 255;
  }
  if (how === 'ink') onlyTheThing(pixels, width, height, whole);
  out.putImageData(result, 0, 0);
  return canvas;
}

/**
 * How much of what is not paper has soft shades, 0 to 1. A photograph is made of them, an engraving of lines: there a
 * middle tone only lies between a line and the paper beside it.
 */
export function softness(source: HTMLCanvasElement): number {
  const scale = Math.min(1, 900 / Math.max(source.width, source.height));
  const { canvas, context } = canvasOf(source.width * scale, source.height * scale);
  const { width, height } = canvas;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  const light = tones(context.getImageData(0, 0, width, height).data);
  let [soft, dark] = [0, 0];
  for (let y = 2; y < height - 2; y += 2)
    for (let x = 2; x < width - 2; x += 2) {
      const i = y * width + x;
      const v = light[i];
      if (v > 0.8) continue;
      dark++;
      if (v < 0.12) continue;
      const step = Math.max(
        Math.abs(light[i - 2] - v),
        Math.abs(light[i + 2] - v),
        Math.abs(light[i - 2 * width] - v),
        Math.abs(light[i + 2 * width] - v)
      );
      if (step < 0.09) soft++;
    }
  return dark ? soft / dark : 0;
}

/** How much of the box around what is printed is solid: line drawings about a fifth, shaded pictures half and more. */
export function coverage(canvas: HTMLCanvasElement): number {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height);
  let [x0, y0, x1, y1, sum] = [width, height, 0, 0, 0];
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha < 60) continue;
      sum += alpha / 255;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  return sum ? (sum * 4) / ((x1 - x0 + 2) * (y1 - y0 + 2)) : 0;
}

/** One thing on plain paper or a plain ground, and not a scene or a page that is full to its edges. */
export function standsFree(source: HTMLCanvasElement): boolean {
  const scale = Math.min(1, 420 / Math.max(source.width, source.height));
  const { canvas, context } = canvasOf(source.width * scale, source.height * scale);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const thing = cutOut(canvas);
  // A framed scene in the middle of a page is cut out as a rectangle.
  return !!thing && coverage(thing) < 0.84;
}

/** The sides at which something in a transparent picture is cut off in a straight line. */
export function cutSides(canvas: HTMLCanvasElement): string[] {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height);
  const deep = Math.max(1, Math.round(Math.max(width, height) * 0.004));
  const inked = (length: number, at: (along: number, depth: number) => number): boolean => {
    let count = 0;
    for (let along = 0; along < length; along++)
      for (let depth = 0; depth < deep; depth++)
        if (data[at(along, depth) * 4 + 3] > 110) {
          count++;
          break;
        }
    return count > length * 0.04;
  };
  return [
    inked(height, (y, d) => y * width + d) && 'left',
    inked(height, (y, d) => y * width + width - 1 - d) && 'right',
    inked(width, (x, d) => d * width + x) && 'top',
    inked(width, (x, d) => (height - 1 - d) * width + x) && 'bottom'
  ].filter((side) => side !== false);
}

/* --------------------------------------------------- surfaces --------------------------------------------------- */

export const SURFACES = ['grain', 'paper', 'crumpled'] as const;
export type Surface = (typeof SURFACES)[number];
const SIZE: Record<Surface, number> = { grain: 180, paper: 320, crumpled: 720 };
const tiles = new Map<Surface, string>();

/** Smooth random hills, 0 to 1, that continue at the opposite edge. */
function hills(size: number, cell: number, random: () => number): (x: number, y: number) => number {
  const n = Math.round(size / cell);
  const at = Float32Array.from({ length: n * n }, random);
  const soft = (t: number): number => t * t * (3 - 2 * t);
  return (x, y) => {
    const [u, v] = [x / cell, y / cell];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [soft(u - i), soft(v - j)];
    const get = (p: number, q: number): number => at[(q % n) * n + (p % n)];
    const top = get(i, j) * (1 - a) + get(i + 1, j) * a;
    const low = get(i, j + 1) * (1 - a) + get(i + 1, j + 1) * a;
    return top * (1 - b) + low * b;
  };
}

/** One tile of a surface. Film grain is transparent in between, the papers are white with grey shadows. */
export function surface(kind: Surface): string {
  const known = tiles.get(kind);
  if (known) return known;
  const size = SIZE[kind];
  const { canvas, context } = canvasOf(size, size);
  const tile = context.createImageData(size, size);
  const source = rng(kind);
  const random = (): number => source.next();
  if (kind === 'grain')
    for (let i = 0; i < size * size; i++) {
      const v = random();
      const tone = v < 0.5 ? 0 : 255;
      tile.data.set([tone, tone, tone, Math.abs(v - 0.5) * 2 * 150], i * 4);
    }
  else {
    const [fine, middle, wide] = [hills(size, 2, random), hills(size, 5, random), hills(size, 80, random)];
    const folds = [180, 90, 45].map((cell) => hills(size, cell, random));
    // Folds are where two hills meet.
    const height = (x: number, y: number): number =>
      folds.reduce((sum, hill, i) => sum + Math.abs(hill(x % size, y % size) * 2 - 1) * [46, 22, 9][i], 0);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let tone = 255 - (fine(x, y) * 13 + middle(x, y) * 9 + wide(x, y) * 7);
        if (kind === 'crumpled') {
          const slope = height(x + 2, y + 2) - height(x, y);
          tone = Math.min(255, tone - 6 - Math.max(-14, Math.min(slope * 9, 64)));
        }
        tile.data.set([tone, tone, tone, 255], (y * size + x) * 4);
      }
  }
  context.putImageData(tile, 0, 0);
  const url = canvas.toDataURL(kind === 'grain' ? 'image/png' : 'image/webp', 0.8);
  tiles.set(kind, url);
  return url;
}
