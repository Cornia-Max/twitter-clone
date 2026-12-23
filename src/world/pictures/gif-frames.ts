/* Reads the frames of a GIF file. Safari can show one but gives a page no way to its frames, and a GIF somebody sends
   from their phone says what it says in the middle, not in the first frame. */

interface Part {
  left: number;
  top: number;
  width: number;
  height: number;
  colours: Uint8Array;
  /** The colour that lets the frame before shine through; -1 for none. */
  clear: number;
  /** What happens to it before the next one: 2 its area is emptied, 3 it goes back to how it was. */
  after: number;
  interlaced: boolean;
  codeSize: number;
  blocks: Uint8Array[];
}

/** The compressed colour numbers of one frame (LZW). */
function unpack({ blocks, codeSize }: Part, size: number): Uint8Array {
  const out = new Uint8Array(size);
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  const clear = 1 << codeSize;
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let [bits, held, width, next, last, first, at] = [0, 0, codeSize + 1, clear + 2, -1, 0, 0];
  for (const block of blocks)
    for (const byte of block) {
      held |= byte << bits;
      bits += 8;
      while (bits >= width) {
        const code = held & ((1 << width) - 1);
        held >>>= width;
        bits -= width;
        if (code === clear) {
          [width, next, last] = [codeSize + 1, clear + 2, -1];
          continue;
        }
        if (code === clear + 1 || code > next || at >= size) return out;
        let deep = 0;
        let one = code;
        if (last >= 0 && code === next) {
          stack[deep++] = first;
          one = last;
        }
        while (one >= clear) {
          stack[deep++] = suffix[one];
          one = prefix[one];
        }
        first = suffix[one];
        stack[deep++] = first;
        while (deep && at < size) out[at++] = stack[--deep];
        if (last >= 0 && next < 4096) {
          prefix[next] = last;
          suffix[next++] = first;
          if (next === 1 << width && width < 12) width++;
        }
        last = code;
      }
    }
  return out;
}

/** Lines of an interlaced frame come in four passes. */
function* linesOf(height: number, interlaced: boolean): Generator<number> {
  if (!interlaced) for (let y = 0; y < height; y++) yield y;
  else
    for (const [from, step] of [
      [0, 8],
      [4, 8],
      [2, 4],
      [1, 2]
    ])
      for (let y = from; y < height; y += step) yield y;
}

export interface GifFile {
  width: number;
  height: number;
  count: number;
  /** The whole picture at that point, as RGBA. */
  frame(index: number): Uint8ClampedArray<ArrayBuffer>;
}

export function framesOfGif(bytes: Uint8Array): GifFile {
  const word = (at: number): number => bytes[at] | (bytes[at + 1] << 8);
  const [width, height] = [word(6), word(8)];
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GIF8' || !width || !height)
    throw new Error('This is no GIF.');
  if (width * height > 4_000_000) throw new Error('This GIF is too large.');
  let at = 13;
  const colours = (flags: number): Uint8Array => {
    const size = flags & 0x80 ? 3 * (2 << (flags & 7)) : 0;
    at += size;
    return bytes.subarray(at - size, at);
  };
  const shared = colours(bytes[10]);
  const blocks = (): Uint8Array[] => {
    const list: Uint8Array[] = [];
    while (at < bytes.length && bytes[at]) {
      list.push(bytes.subarray(at + 1, at + 1 + bytes[at]));
      at += bytes[at] + 1;
    }
    at++;
    return list;
  };
  const parts: Part[] = [];
  let [clear, after] = [-1, 0];
  while (at < bytes.length) {
    const kind = bytes[at++];
    if (kind === 0x21) {
      const label = bytes[at++];
      const [info] = blocks();
      if (label === 0xf9 && info) {
        clear = info[0] & 1 ? info[3] : -1;
        after = (info[0] >> 2) & 7;
      }
    } else if (kind === 0x2c) {
      const [left, top, wide, high, flags] = [
        word(at),
        word(at + 2),
        word(at + 4),
        word(at + 6),
        bytes[at + 8]
      ];
      at += 9;
      const own = colours(flags);
      const codeSize = bytes[at++];
      const data = blocks();
      if (codeSize > 0 && codeSize < 9 && wide && high)
        parts.push({
          left,
          top,
          width: wide,
          height: high,
          colours: own.length ? own : shared,
          clear,
          after,
          interlaced: !!(flags & 0x40),
          codeSize,
          blocks: data
        });
      [clear, after] = [-1, 0];
    } else break;
  }
  if (!parts.length) throw new Error('This GIF is empty.');

  // Each frame is drawn over the ones before it, so they are gone through in order.
  let canvas = new Uint8ClampedArray(width * height * 4);
  let shown = -1;
  let tidy = (): void => undefined;
  const step = (): void => {
    tidy();
    const part = parts[++shown];
    const before = part.after === 3 ? canvas.slice() : undefined;
    const numbers = unpack(part, part.width * part.height);
    let read = 0;
    for (const y of linesOf(part.height, part.interlaced))
      for (let x = 0; x < part.width; x++) {
        const colour = numbers[read++];
        const [px, py] = [part.left + x, part.top + y];
        if (colour === part.clear || px >= width || py >= height) continue;
        const to = (py * width + px) * 4;
        canvas[to] = part.colours[colour * 3];
        canvas[to + 1] = part.colours[colour * 3 + 1];
        canvas[to + 2] = part.colours[colour * 3 + 2];
        canvas[to + 3] = 255;
      }
    tidy = () => {
      if (before) canvas = before;
      else if (part.after === 2)
        for (let y = part.top; y < Math.min(height, part.top + part.height); y++)
          canvas.fill(
            0,
            (y * width + part.left) * 4,
            (y * width + Math.min(width, part.left + part.width)) * 4
          );
    };
  };
  return {
    width,
    height,
    count: parts.length,
    frame(index) {
      const wanted = Math.min(Math.max(0, index), parts.length - 1);
      if (wanted < shown) {
        canvas = new Uint8ClampedArray(width * height * 4);
        shown = -1;
        tidy = () => undefined;
      }
      while (shown < wanted) step();
      return canvas.slice();
    }
  };
}
