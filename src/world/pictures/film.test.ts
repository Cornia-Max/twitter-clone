import { describe, expect, it } from 'vitest';
import { gridOf, mayMove, twinOf, typeOf } from './film';
import { framesOfGif } from './gif-frames';

/** Four frames of a ball that rolls to the right, 20 by 14, written by another program. */
const FILES = {
  plain: {
    file: 'R0lGODlhFAAOAIIAAAAAAP8AAAD/AAAA////AAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAFAAOAAAIPgABCBxIsKDBgwgJDhAQICFChgQGODQYICLDiQQtVpSIEcDCjQI6AoD4USTIiiI1RhT5caVIkiIFboxJ02BAACH5BAEKAAUALAAAAgALAAsAggAAAP8AAAD/AAAA////AAAAAAAAAAAAAAgzAAEIDEBggIAABRIOLHiwoEKCBiEeLCCxYkGGFg1GxIix4caNGT0C+OixwMKPCgWiTBgQACH5BAEKAAUALAAAAgAQAAsAggAAAP8AAAD/AAAA////AAAAAAAAAAAAAAhDAAsIBECQYAACAwQEEMiwoEGEChE2dHgwYUWFBRwCuMgRoUaIHRNqtAgSpMaIJElqDIkyo8OULQdSLDmAocyCKRkGBAAh+QQBCgAFACwFAAIADwALAIIAAAD/AAAA/wAAAP///wAAAAAAAAAAAAAIQQALCARAkGAAAgMEBBA4sCCAgwkhNiwIUSFChQ4fXqx4MOPGjwMyRgQpIKPFkREzcvxYQOTJkxMNgmTY0iFKgQEBADs=',
    // Red, green, blue and opaque pixels of every frame, counted by that program.
    sums: [
      [6885, 6375, 3825, 280],
      [12750, 11475, 6630, 280],
      [12750, 11475, 6630, 280],
      [12240, 10965, 6120, 280]
    ]
  },
  cleared: {
    file: 'R0lGODlhFAAOAIIAAAAAAP8AAAD/AAAA////AAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQJCgAAACwAAAAAFAAOAAAIPgABCBxIsKDBgwgJDhAQICFChgQGODQYICLDiQQtVpSIEcDCjQI6AoD4USTIiiI1RhT5caVIkiIFboxJ02BAACH5BAkKAAAALAAAAgALAAsAggAAAP8AAAD/AAAA////AAAAAAAAAAAAAAgyAAEIDEBggIAAAhMSNLhQYcGDDxEuhMiwYMSLBitqPEixI8GJIAsC2NhwIMaEAjUmDAgAIfkECQoAAAAsBQACAAsACwCCAAAA/wAAAP8AAAD///8AAAAAAAAAAAAACDIAAQgMQGCAgAACExI0uFBhwYMPES6EyLBgxIsGK2o8SLEjwYkgCwLY2HAgxoQCNSYMCAAh+QQJCgAAACwKAAIACgALAIIAAAD/AAAA/wAAAP///wAAAAAAAAAAAAAIMQABCAxAYICAAAIHFjxYUKFBgg8hMnxIYKFEiBQzCpjIMcBFiwQAaITocGJCkSYBBAQAOw==',
    // Red, green, blue and opaque pixels of every frame, counted by that program.
    sums: [
      [6885, 6375, 3825, 54],
      [12750, 11475, 6630, 97],
      [12750, 11475, 6630, 97],
      [12240, 10965, 6120, 92]
    ]
  }
};
const bytes = (file: string): Uint8Array => Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
const sumOf = (pixels: Uint8ClampedArray): number[] =>
  [0, 1, 2, 3].map((channel) =>
    pixels.reduce(
      (sum, value, i) =>
        i % 4 !== channel
          ? sum
          : sum + (channel === 3 ? Number(value > 0) : pixels[i - channel + 3] ? value : 0),
      0
    )
  );

describe('a GIF file', () => {
  it.each(Object.entries(FILES))('gives every frame as it is seen (%s)', (_, { file, sums }) => {
    const gif = framesOfGif(bytes(file));
    expect([gif.width, gif.height, gif.count]).toEqual([20, 14, 4]);
    expect(sums.map((_sum, i) => sumOf(gif.frame(i)))).toEqual(sums);
    // Going back works as well.
    expect(sumOf(gif.frame(1))).toEqual(sums[1]);
  });
  it('refuses what is none, and survives one that was cut off', () => {
    expect(() => framesOfGif(new Uint8Array([1, 2, 3]))).toThrow();
    const whole = bytes(FILES.plain.file);
    for (let end = 13; end < whole.length; end += 7)
      try {
        const gif = framesOfGif(whole.subarray(0, end));
        gif.frame(gif.count - 1);
      } catch (error) {
        expect((error as Error).message).toBe('This GIF is empty.');
      }
  });
});

describe('the sheet', () => {
  it('gives a film as much room as its shape allows', () => {
    expect(gridOf(498, 280, 6)).toEqual({ across: 3, down: 2 });
    expect(gridOf(270, 480, 6)).toEqual({ across: 4, down: 1 });
    expect(gridOf(1000, 300, 40)).toEqual({ across: 2, down: 3 });
    expect(gridOf(498, 280, 2)).toEqual({ across: 2, down: 1 });
  });
  it('knows a film by its first bytes', () => {
    expect(typeOf(bytes(FILES.plain.file))).toBe('image/gif');
    expect(typeOf(new TextEncoder().encode('\0\0\0\x20ftypisom'))).toBe('video/mp4');
    expect(typeOf(new Uint8Array([1, 2]))).toBe('');
  });
  it('finds the same GIF of Tenor as a file', () => {
    const film = { kind: 'gif' as const, url: 'https://media.tenor.com/FQ4eXtIc6WkAAAPo/patrick-star.mp4' };
    expect(twinOf(film)?.url).toBe('https://media.tenor.com/FQ4eXtIc6WkAAAAM/patrick-star.gif');
    expect(twinOf({ kind: 'gif', url: 'https://example.com/a.mp4' })).toBeNull();
    expect(mayMove({ kind: 'image', url: 'vfs:phone:/DCIM/Camera/party.gif' })).toBe(true);
    expect(mayMove({ kind: 'image', url: 'https://example.com/chart.png' })).toBe(false);
  });
});
