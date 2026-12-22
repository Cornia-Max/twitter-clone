import { describe, expect, it } from 'vitest';
import { onlyTheThing, outlineOf, rulesIn } from './prints';
import { roomAround } from './easel';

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

describe('the line around an old plate', () => {
  const [columns, rows] = [300, 500];
  const sheet = (draw: (put: (x: number, y: number) => void) => void): Float32Array => {
    const ink = new Float32Array(columns * rows);
    draw((x, y) => void (ink[Math.round(y) * columns + Math.round(x)] = 1));
    return ink;
  };

  it('is found although it leans a little and leaves touch it', () => {
    const ink = sheet((put) => {
      for (let y = 0; y < rows; y++) put(240 + (y / rows) * 3, y);
      for (let y = 100; y < 160; y++) for (let x = 180; x < 240; x++) put(x, y);
    });
    const rules = rulesIn(ink, columns, rows)!;
    expect(rules[20 * columns + 240]).toBe(1);
    expect(rules[130 * columns + 200]).toBe(0);
  });

  it('is not the stem of a plant or the edge of a wall', () => {
    const stem = sheet((put) => {
      for (let y = 0; y < rows; y++) for (let x = 0; x < 3; x++) put(150 + x + Math.sin(y / 40) * 9, y);
    });
    const wall = sheet((put) => {
      for (let y = 0; y < rows; y++) for (let x = 100; x < 200; x++) put(x, y);
    });
    expect(rulesIn(stem, columns, rows)).toBeNull();
    expect(rulesIn(wall, columns, rows)).toBeNull();
  });

  it('goes from the print, and the plant stays', () => {
    const alpha = new Uint8ClampedArray(columns * rows * 4);
    for (let y = 0; y < rows; y++) {
      alpha[(y * columns + 260) * 4 + 3] = 255;
      for (let x = 0; x < 40; x++)
        alpha[(y * columns + 120 + Math.round(Math.sin(y / 30) * 20) + x) * 4 + 3] = 255;
    }
    onlyTheThing(alpha, columns, rows);
    expect(alpha[(250 * columns + 260) * 4 + 3]).toBe(0);
    expect(alpha[(0 * columns + 130) * 4 + 3]).toBe(255);
  });
});

describe('the free place on a page', () => {
  const page = { width: 1080, height: 1350 };
  const top = { left: 0, right: 1080, top: 0, bottom: 189 };
  const bottom = { left: 0, right: 1080, top: 1053, bottom: 1350 };
  it('lies between the bands', () => {
    expect(roomAround({ x: 540, y: 600 }, [top, bottom], page)).toEqual({
      left: 0,
      top: 189,
      width: 1080,
      height: 864
    });
  });
  it('goes around a line beside the picture', () => {
    const line = { left: 700, right: 1000, top: 590, bottom: 620 };
    expect(roomAround({ x: 540, y: 600 }, [top, bottom, line], page)).toEqual({
      left: 0,
      top: 189,
      width: 700,
      height: 864
    });
  });
});
