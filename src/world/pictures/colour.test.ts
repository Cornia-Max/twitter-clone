import { describe, expect, it } from 'vitest';
import { contrast, hex, paletteOf, parseColour } from './colour';
import type { Rgb } from './colour';

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

/** One pixel after the other, `share` of a thousand each. */
const pixels = (...areas: { colour: Rgb; share: number; alpha?: number }[]): number[] =>
  areas.flatMap(({ colour, share, alpha = 255 }) =>
    Array.from({ length: share }, () => [...colour, alpha]).flat()
  );

describe('colours as browsers write them', () => {
  it('reads every form and gives it back', () => {
    expect(parseColour(' #fa0 ')).toEqual({ rgb: [255, 170, 0], alpha: 1 });
    expect(parseColour('#D97757')).toEqual({ rgb: [217, 119, 87], alpha: 1 });
    expect(parseColour('rgb(1, 2, 3)')).toEqual({ rgb: [1, 2, 3], alpha: 1 });
    expect(parseColour('rgba(1, 2, 3, 0.5)')).toEqual({ rgb: [1, 2, 3], alpha: 0.5 });
    expect(parseColour('rgb(1 2 3 / 0)')).toEqual({ rgb: [1, 2, 3], alpha: 0 });
    expect(parseColour('currentcolor')).toBeNull();
    expect(hex(parseColour('#d97757')!.rgb)).toBe('#D97757');
    expect(hex([300, -4, 127.6])).toBe('#FF0080');
  });

  it('measures contrast like the accessibility rules do', () => {
    expect(contrast(BLACK, WHITE)).toBeCloseTo(21, 5);
    expect(contrast(WHITE, BLACK)).toBeCloseTo(21, 5);
    expect(contrast(WHITE, WHITE)).toBe(1);
    // The grey that just passes on white.
    expect(contrast([118, 118, 118], WHITE)).toBeCloseTo(4.54, 2);
  });
});

describe('the colours a picture is made of', () => {
  const PAPER: Rgb = [240, 238, 230];
  const CLAY: Rgb = [217, 119, 87];

  it('names the areas by size and adds up what looks the same', () => {
    const tones = paletteOf(
      pixels(
        { colour: PAPER, share: 500 },
        { colour: [236, 235, 228], share: 200 },
        { colour: CLAY, share: 300 }
      )
    );
    expect(tones).toHaveLength(2);
    expect(tones[0].share).toBeCloseTo(0.7);
    expect(tones[1]).toEqual({ colour: hex(CLAY), share: 0.3 });
  });

  it('finds the small strong colour, but no speck and no grey', () => {
    const tones = paletteOf(
      pixels(
        { colour: WHITE, share: 600 },
        { colour: [20, 20, 19], share: 200 },
        { colour: [120, 120, 120], share: 90 },
        { colour: [190, 190, 190], share: 80 },
        { colour: [60, 62, 61], share: 18 },
        { colour: CLAY, share: 9 },
        { colour: [0, 0, 255], share: 3 }
      )
    ).map(({ colour }) => colour);
    expect(tones).toContain(hex(CLAY));
    expect(tones).not.toContain('#3C3E3D');
    expect(tones).not.toContain('#0000FF');
  });

  it('does not count what is not there', () => {
    expect(paletteOf(pixels({ colour: BLACK, share: 900, alpha: 0 }, { colour: CLAY, share: 100 }))).toEqual([
      { colour: hex(CLAY), share: 1 }
    ]);
    expect(paletteOf([])).toEqual([]);
  });
});
