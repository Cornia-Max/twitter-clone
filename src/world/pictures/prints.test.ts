import { describe, expect, it } from 'vitest';
import { outlineOf } from './prints';

type Paint = (x: number, y: number) => [number, number, number];

const sheet = (width: number, height: number, paint: Paint): Uint8ClampedArray => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set([...paint(x, y), 255], (y * width + x) * 4);
  return data;
};
const count = (mask: Uint8Array): number => mask.reduce((sum, n) => sum + n, 0);

const PAPER: [number, number, number] = [244, 241, 234];
const INK: [number, number, number] = [40, 60, 90];

describe('the outline of an object', () => {
  const disc: Paint = (x, y) => (Math.hypot(x - 60, y - 50) < 30 ? INK : PAPER);

  it('takes the object and leaves the paper', () => {
    const { mask, box, ends } = outlineOf(sheet(120, 100, disc), 120, 100)!;
    expect(box).toEqual({ left: 31, top: 21, right: 89, bottom: 79 });
    expect(ends).toEqual([]);
    expect(count(mask) / (Math.PI * 30 ** 2)).toBeCloseTo(1, 1);
  });

  it('keeps every part of an object that is full of small light spots', () => {
    // Hairs on a dark body look like paper, one spot after the other.
    const speckled: Paint = (x, y) => (disc(x, y) === INK && x % 3 === 0 && y % 3 === 0 ? PAPER : disc(x, y));
    const plain = outlineOf(sheet(120, 100, disc), 120, 100)!;
    const spotted = outlineOf(sheet(120, 100, speckled), 120, 100)!;
    expect(spotted.box).toEqual(plain.box);
    expect(count(spotted.mask)).toBeGreaterThan(count(plain.mask) * 0.97);
  });

  it('says at which sides the picture had cut it off', () => {
    const shifted: Paint = (x, y) => disc(x + 45, y + 35);
    expect(outlineOf(sheet(120, 100, shifted), 120, 100)?.ends.sort()).toEqual(['left', 'top']);
  });

  it('sees paper between the legs of a chair, but shadows in a dark photograph', () => {
    const ring =
      (ground: [number, number, number]): Paint =>
      (x, y) => {
        const away = Math.hypot(x - 60, y - 50);
        return away < 30 && away > 5 ? [150, 120, 90] : ground;
      };
    const middle = 50 * 120 + 60;
    expect(outlineOf(sheet(120, 100, ring(PAPER)), 120, 100)?.mask[middle]).toBe(0);
    expect(outlineOf(sheet(120, 100, ring([3, 3, 3])), 120, 100)?.mask[middle]).toBe(1);
  });

  it('tears nothing out of a scene', () => {
    const scene: Paint = (x, y) => [(x * 37 + y * 11) % 256, (x * 13) % 256, (y * 29) % 256];
    expect(outlineOf(sheet(120, 100, scene), 120, 100)).toBeNull();
    expect(
      outlineOf(
        sheet(120, 100, () => PAPER),
        120,
        100
      )
    ).toBeNull();
  });
});
