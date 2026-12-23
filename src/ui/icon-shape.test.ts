import { describe, expect, it } from 'vitest';
import { cutOut, groundOf } from './icon-shape';

const SIDE = 16;

/** A square picture, one colour for each point. */
const paint = (at: (x: number, y: number) => number[]): Uint8ClampedArray =>
  Uint8ClampedArray.from(
    Array.from({ length: SIDE * SIDE }, (_, i) => at(i % SIDE, Math.floor(i / SIDE))).flat()
  );
const inside = (x: number, y: number): boolean => x > 5 && x < 10 && y > 5 && y < 10;
const alpha = (p: Uint8ClampedArray, x: number, y: number): number => p[(y * SIDE + x) * 4 + 3];

describe('icons of websites', () => {
  it('finds the colour an icon stands on, also when its corners are round', () => {
    const corner = (x: number, y: number): boolean => (x < 3 || x > 12) && (y < 3 || y > 12);
    const icon = paint((x, y) =>
      corner(x, y) ? [0, 0, 0, 0] : inside(x, y) ? [255, 255, 255, 255] : [255, 98, 0, 255]
    );
    expect(groundOf(icon, SIDE)).toEqual([255, 98, 0]);
  });

  it('has no ground where the edge is clear or many-coloured', () => {
    expect(
      groundOf(
        paint((x, y) => (inside(x, y) ? [9, 9, 9, 255] : [0, 0, 0, 0])),
        SIDE
      )
    ).toBeNull();
    expect(
      groundOf(
        paint((x) => [x * 16, 0, 0, 255]),
        SIDE
      )
    ).toBeNull();
  });

  it('leaves only the mark for the status bar', () => {
    const icon = paint((x, y) => (inside(x, y) ? [255, 255, 255, 255] : [20, 20, 20, 255]));
    expect(cutOut(icon, groundOf(icon, SIDE))).toBe(true);
    expect(alpha(icon, 7, 7)).toBe(255);
    expect(alpha(icon, 1, 1)).toBe(0);
  });

  it('says so when nothing stands out', () => {
    const plain = paint(() => [20, 20, 20, 255]);
    expect(cutOut(plain, groundOf(plain, SIDE))).toBe(false);
  });
});
